import ast
from contextlib import contextmanager
from decimal import Decimal
from io import BytesIO
import json
from pathlib import Path
import re
from types import SimpleNamespace
from typing import Optional
import unittest
from unittest.mock import AsyncMock, patch

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.testclient import TestClient
from depco_ocr_resources import ocr_resource_rows

from drilling_import_checks import (
    VERSION, configuration, diameter, guard_import, interval_conflicts, report_identity,
)


def row(start=0, end=100, **changes):
    return dict(id=1, date='2026-11-01', hole_num='IB676C', project='Ironbark',
                contractor='DEPCO Drilling', drill_rig='DR17', bit_type='PCD',
                diameter='99 mm', metres_from=start, metres_to=end,
                total_metres=end-start, code='Drill_Chip_or_Open_hole', notes='',
                source_file='first.pdf', line_cost=100, **changes)


class IntervalTests(unittest.TestCase):
    def test_user_example_is_blocked_across_rigs_contractors_and_dates(self):
        original = row()
        incoming = row(90, 200)
        incoming.update(date='2026-11-02', contractor='Mitchells Drilling', drill_rig='5623')
        conflicts = interval_conflicts([incoming], [original])
        self.assertEqual(conflicts[0]['overlap'], Decimal(10))
        self.assertEqual(original['metres_to'], 100)

    def test_adjacent_reversed_order_and_small_rounding_are_not_overlap(self):
        for start in (100, 99.9999999):
            self.assertFalse(interval_conflicts([row(start, 200)], [row()]))
        self.assertFalse(interval_conflicts([row()], [row(100, 200)]))

    def test_larger_reamer_and_different_core_size_are_allowed(self):
        ream = row(0, 50)
        ream.update(diameter='114 mm', notes='Reamed existing interval')
        self.assertFalse(interval_conflicts([ream], [row()]))
        a, b = row(), row()
        a.update(bit_type='HQ_HQ3', diameter='')
        b.update(bit_type='PQ_PQ3', diameter='')
        self.assertFalse(interval_conflicts([a], [b]))
        b.update(bit_type='HQ3')
        self.assertTrue(interval_conflicts([a], [b]))

    def test_missing_bit_or_reaming_word_alone_cannot_evade(self):
        for fields in ({'bit_type': '', 'diameter': ''}, {'notes': 'Reaming'},
                       {'bit_type': 'PDC'}):
            incoming = row()
            incoming.update(fields)
            self.assertTrue(interval_conflicts([incoming], [row()]))

    def test_detects_overlap_inside_one_file(self):
        found = interval_conflicts([row(), row(90, 200)], [])
        self.assertEqual(found[0]['existing_row'], 1)
        self.assertEqual(found[0]['row'], 2)

    def test_exact_hole_suffix_and_site_and_workspace_identity(self):
        original = row()
        for fields in ({'hole_num': 'IB676'}, {'project': 'Carborough Downs'},
                       {'workspace_id': 'other'}):
            incoming = row()
            original['workspace_id'] = 'ours'
            incoming.update(fields)
            self.assertFalse(interval_conflicts([incoming], [original]))
        incoming = row()
        incoming.update(hole_num='ib-676 c', project='Ironbark No.1 - Round 2')
        self.assertTrue(interval_conflicts([incoming], [original]))

    def test_non_drilling_work_is_not_new_drilling(self):
        for code in ('CASING', 'CEMENT', 'GROUT', 'LOGGING', 'STANDBY'):
            incoming = row()
            incoming.update(code=code)
            self.assertFalse(interval_conflicts([incoming], [row()]))
        logging = row()
        logging.update(contractor='Weatherfords')
        self.assertFalse(interval_conflicts([logging], [row()]))

    def test_malformed_drilling_fails_before_saving(self):
        for fields in ({'metres_from': None}, {'metres_to': 0}, {'metres_from': -1},
                       {'metres_from': 'NaN'}, {'hole_num': ''}, {'hole_num': 'A / B'}):
            incoming = row()
            incoming.update(fields)
            with self.subTest(fields=fields), self.assertRaises(HTTPException):
                interval_conflicts([incoming], [])

    def test_bit_band_does_not_create_a_false_size_change(self):
        incoming = row()
        incoming.update(bit_type='PCD or Blade 99-125mm', diameter='', notes='Chip; 99mm PCD')
        self.assertEqual(configuration(incoming), ({'PCD'}, ('mm', Decimal(99), Decimal(99))))
        self.assertTrue(interval_conflicts([incoming], [row()]))
        incoming['notes'] = ''
        self.assertTrue(interval_conflicts([incoming], [row()]))
        incoming.update(bit_type='', code='DEPCO_A_PCD_90_125_006')
        self.assertEqual(configuration(incoming)[1], ('mm', Decimal(90), Decimal(125)))

    def test_inches_and_rounded_mm_are_the_same_size(self):
        a, b = row(), row()
        a['diameter'] = '5 5/8 inch'
        b['diameter'] = '142.9 mm'
        self.assertTrue(interval_conflicts([a], [b]))
        self.assertEqual(diameter('14 3/4 in')[1], Decimal('374.65'))


class Cursor:
    def __init__(self, history=(), duplicate=None, audits=(), legacy=()):
        self.history, self.duplicate = history, duplicate
        self.audits, self.legacy = audits, legacy
        self.calls, self.result, self.writes = [], [], []
        self.scope = {'workspace': 'workspace-argo', 'project': 'selected-project', 'campaign': 'selected-campaign'}

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False

    def execute(self, query, params=None):
        self.calls.append((query, params))
        self.result = []
        if "current_setting('app.workspace_id'" in query:
            self.result = [self.scope]
        elif 'FROM source_files s' in query:
            self.result = [self.duplicate] if self.duplicate else []
        elif 'FROM import_batches b' in query:
            self.result = self.audits
        elif 'SELECT DISTINCT source_file,drill_rig,notes' in query:
            self.result = self.legacy
        elif 'FROM activities WHERE workspace_id' in query:
            self.result = self.history
        elif query.lstrip().startswith(('INSERT', 'DELETE', 'UPDATE')):
            self.writes.append(query)

    def fetchone(self):
        return self.result[0] if self.result else None

    def fetchall(self):
        return self.result


class DatabaseGuardTests(unittest.TestCase):
    def test_identical_source_is_blocked_even_with_new_date_and_filename(self):
        cur = Cursor(duplicate={'filename': '22-Nov.pdf', 'contractor': 'DEPCO Drilling', 'date': '2026-11-22'})
        with self.assertRaises(HTTPException) as error:
            guard_import(cur, [], '21-Nov.pdf', b'same source', 'Mitchells Drilling')
        self.assertEqual(error.exception.status_code, 409)
        self.assertIn('22-Nov.pdf', error.exception.detail)
        self.assertFalse(cur.writes)

    def test_printed_dar_blocks_a_rescan_with_wrong_date(self):
        cur = Cursor(audits=[{'filename': 'old.pdf', 'details': {'dar_identity': [{'rig': '17', 'dar': '101789'}]}}])
        with self.assertRaises(HTTPException) as error:
            guard_import(cur, [], 'new-scan.pdf', b'new bytes', 'DEPCO Drilling',
                         {'rig_no': 'DR017', 'log_number': '101789', 'date': '2026-11-21'})
        self.assertIn('DAR 101789', error.exception.detail)
        self.assertIn('old.pdf', error.exception.detail)

    def test_older_claim_notes_and_continuation_pages_are_checked(self):
        previous = {'source_file': 'claim.xlsx', 'drill_rig': 'DR17', 'notes': 'Claim 2; DAR 101789'}
        for kwargs in ({'legacy': [previous]}, {'audits': [{'filename': 'sheets.pdf', 'details': {
                'source_pages': [{'rig_no': '17', 'log_number': '101789'}]}}]}):
            with self.subTest(kwargs=kwargs), self.assertRaises(HTTPException):
                guard_import(Cursor(**kwargs), [], 'new.pdf', contractor='DEPCO Drilling',
                             header={'rig_no': '17', 'source_pages': [{'log_number': '101788'}, {'log_number': '101789'}]})

    def test_same_number_on_another_rig_is_not_a_duplicate(self):
        cur = Cursor(audits=[{'filename': 'old.pdf', 'details': {'dar_identity': [{'rig': '16', 'dar': '101789'}]}}])
        result = guard_import(cur, [], 'new.pdf', contractor='DEPCO Drilling', header={'rig_no': '17', 'log_number': '101789'})
        self.assertEqual(result['drilling_import_checks'], VERSION)

    def test_coreplan_plod_identity_and_genuine_numbers_only(self):
        self.assertEqual(report_identity({'drill_rig': '5623', 'plod': '5623-260824D'}),
                         [{'rig': '5623', 'dar': '5623260824D'}])
        self.assertFalse(report_identity(rows=[{'drill_rig': '17', 'notes': 'DAR source attached'}]))

    def test_rig_punctuation_and_leading_zeros_do_not_hide_duplicate_numbers(self):
        for rig in ('DR-017', 'Rig No. 17', '17', 'DR17'):
            self.assertEqual(report_identity({'rig_no': rig, 'log_number': '099839'}),
                             [{'rig': '17', 'dar': '99839'}])
        self.assertEqual(report_identity(rows=[{'drill_rig': 'DR17', 'notes': 'DAR No. 099839'}]),
                         [{'rig': '17', 'dar': '99839'}])

    def test_workspace_lock_precedes_history_read_and_selection_restored_on_error(self):
        cur = Cursor(history=[row()])
        with self.assertRaises(HTTPException):
            guard_import(cur, [row(90, 200)], 'new.pdf')
        lock = next(i for i, (sql, _) in enumerate(cur.calls) if 'advisory_xact_lock' in sql)
        history = next(i for i, (sql, _) in enumerate(cur.calls) if 'FROM activities WHERE workspace_id' in sql)
        self.assertLess(lock, history)
        self.assertEqual(cur.calls[-1][1], ('selected-project', 'selected-campaign'))
        all_sql = '\n'.join(sql for sql, _ in cur.calls)
        self.assertNotIn('SET ROLE', all_sql)
        self.assertNotIn('set_config(\'app.read_', all_sql)
        self.assertNotIn('set_config(\'app.workspace_admin', all_sql)


class ImportEndpointTests(unittest.TestCase):
    """Exercise actual route bodies over HTTP; only parser/DB boundaries are faked."""
    def setUp(self):
        self.cur = Cursor(history=[row()])
        self.commits = 0
        self.rollbacks = 0
        test = self

        class Connection:
            def cursor(self): return test.cur
            def commit(self): test.commits += 1

        @contextmanager
        def connection():
            try:
                yield Connection()
            except Exception:
                test.rollbacks += 1
                raise

        def parsed(*_args):
            return {}, [row(90, 200)], [], [], 'source text'

        class Pdf:
            pages = [SimpleNamespace(extract_text=lambda: 'test PDF')]
            def __enter__(self): return self
            def __exit__(self, *_args): return False

        import psycopg2
        import psycopg2.extras
        self.batch = patch.object(psycopg2.extras, 'execute_batch', side_effect=lambda *_: test.cur.writes.append('INSERT batch'))
        self.batch.start()
        self.addCleanup(self.batch.stop)
        self.app = FastAPI()
        self.ocr = AsyncMock(return_value={'date': '2026-11-02', 'rig_no': 'DR17', 'hole_num': 'IB676C',
                                           'location': 'Ironbark', 'activities': [row(90, 200)]})
        ns = dict(app=self.app, UploadFile=UploadFile, File=File, Form=Form, HTTPException=HTTPException,
                  Optional=Optional, json=json, re=re, BytesIO=BytesIO, psycopg2=psycopg2,
                  get_conn=connection, guard_import=guard_import,
                  import_destination=lambda _, p, s, c: (p, s, c),
                  import_marker_blocks_reimport=lambda *_: False,
                  apply_import_activity_scope=lambda rows, *_: rows,
                  parse_coreplan_plod_csv=parsed, parse_depco_exploration_xlsx=parsed,
                  parse_mcc_weekly_xlsx=parsed, looks_like_site_log_csv=lambda *_: False,
                  restore_coreplan_activity_line_costs=lambda rows: rows,
                  adjust_imported_minimum_shift_rows=lambda rows, *_: rows,
                  apply_allianz_minimum_shift_topups_to_rows=lambda rows: rows,
                  pdfplumber=SimpleNamespace(open=lambda *_: Pdf()),
                  is_weatherford_gdb=lambda *_: False, is_mcc_site_services_report=lambda *_: False,
                  parse_header=lambda *_: {}, detect_pdf_format=lambda *_: 'adr001',
                  infer_report_contractor=lambda c, *_: c,
                  parse_activities_adr001=lambda *_: [row(90, 200)],
                  parse_consumables=lambda *_: [], parse_crew=lambda *_: [],
                  suggest_depco_rows=lambda cur, rows, *args: rows,
                  effective_rate_rows=lambda *_: ([], [], [], None), build_rate_context=lambda *_: {},
                  is_depco_report=lambda *_: False, format_gas_riser_ocr_holes=lambda *_: None,
                  ironbark_ocr_rules=lambda *_: [], normalise_ocr_date=lambda value: value,
                  canonical_site_name=lambda value: value, activity_integrity_qa=lambda *_: [],
                  ocr_hole_warnings=lambda *_: [], ocr_activity_notes=lambda a: a.get('notes', ''),
                  ocr_activity_hole=lambda a, d: a.get('hole_num') or d.get('hole_num'),
                  ocr_resource_rows=ocr_resource_rows,
                  ocr_with_openai=self.ocr, preview_depco_ocr=lambda cur, data, *args: (data, []),
                  record_import_batch=lambda *_args, **_kwargs: None)
        tree = ast.parse(Path(__file__).with_name('main.py').read_text(encoding='utf-8'))
        routes = [n for n in tree.body if isinstance(n, ast.AsyncFunctionDef) and n.name in ('import_pdf', 'import_ocr_pdf', 'preview_ocr_pdf')]
        exec(compile(ast.Module(body=routes, type_ignores=[]), 'main.py', 'exec'), ns)
        self.client = TestClient(self.app)

    def request(self, extension, contractor, ocr=False):
        data = {'contractor': contractor, 'program': 'Exploration', 'project': 'Ironbark', 'client': 'ARGO NR'}
        if ocr:
            data['ocr_data'] = json.dumps({'date': '2026-11-02', 'rig_no': 'DR17', 'hole_num': 'IB676C',
                                           'location': 'Ironbark', 'activities': [row(90, 200)]})
        with patch('depco_ocr_pages.validate_reviewed_pdf_pages'):
            return self.client.post('/import/ocr' if ocr else '/import', data=data,
                                    files={'file': ('new.'+extension, b'new bytes', 'application/octet-stream')})

    def test_each_drilling_import_route_blocks_before_any_insert(self):
        for extension, contractor, ocr in [('csv', 'Mitchells Drilling', False),
                                         ('xlsx', 'DEPCO Drilling', False),
                                         ('pdf', 'DEPCO Drilling', False),
                                         ('pdf', 'DEPCO Drilling', True)]:
            with self.subTest(extension=extension, contractor=contractor, ocr=ocr):
                response = self.request(extension, contractor, ocr)
                self.assertEqual(response.status_code, 409, response.text)
                self.assertIn('overlapping drilling intervals', response.json()['detail'])
                self.assertIn('first.pdf', response.json()['detail'])
                self.assertFalse(self.cur.writes)
        self.assertEqual(self.rollbacks, 4)

    def test_mitchells_valid_import_saves_and_records_checks(self):
        self.cur.history = [row(0, 90)]
        response = self.request('csv', 'Mitchells Drilling')
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()['status'], 'imported')
        self.assertTrue(self.cur.writes)

    def test_renamed_duplicate_is_rejected_through_http(self):
        self.cur.duplicate = {'filename': '22-Nov.pdf', 'contractor': 'DEPCO Drilling', 'date': '2026-11-22'}
        response = self.request('pdf', 'DEPCO Drilling', True)
        self.assertEqual(response.status_code, 409, response.text)
        self.assertIn('22-Nov.pdf', response.json()['detail'])
        self.assertFalse(self.cur.writes)

    def test_duplicate_preview_is_blocked_before_ocr(self):
        self.cur.duplicate = {'filename': '22-Nov.pdf', 'contractor': 'DEPCO Drilling', 'date': '2026-11-22'}
        response = self.client.post('/import/ocr/preview', files={'file': ('21-Nov.pdf', b'copied source')})
        self.assertEqual(response.status_code, 409, response.text)
        self.ocr.assert_not_awaited()
        self.assertFalse(self.cur.writes)

    def test_interval_preview_retains_rows_for_correction_and_shows_blocking_warning(self):
        response = self.client.post('/import/ocr/preview', data={'project': 'Ironbark'},
                                    files={'file': ('next.pdf', b'new source')})
        self.assertEqual(response.status_code, 200, response.text)
        data = response.json()
        self.assertEqual(data['ocr_data']['activities'][0]['metres_from'], 90)
        self.assertTrue(data['integrity_check']['warnings'][0]['blocking'])
        self.assertFalse(self.cur.writes)


if __name__ == '__main__':
    unittest.main()
