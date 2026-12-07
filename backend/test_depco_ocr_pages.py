from copy import deepcopy
from io import BytesIO
import unittest

from depco_ocr_pages import merge_ocr_pages, validate_reviewed_pdf_pages


def sheet(log='101798', **overrides):
    return {'date': '1/12/2026', 'rig_no': 'DR17', 'shift': 'Day', 'log_number': log,
            'start_time': '0530', 'finish_time': '1730', 'hole_num': 'CD1839C',
            'travel_hours': '1.5', 'activities': [], **overrides}


def activity(start, end, duration, **overrides):
    return {'comments': 'Recorded work', 'time_from': start, 'time_to': end,
            'total_time': duration, 'metres_from': None, 'metres_to': None,
            'total_metres': None, **overrides}


class DepcoOcrPagesTests(unittest.TestCase):
    def test_reversed_continuation_is_one_chronological_report_with_original_page_refs(self):
        continuation = sheet('101799', activities=[activity('15:45', '16:00', '0:15'), activity('16:00', '16:30', '0:30'), activity('16:30', '17:30', '0:15')], report_comments='Hydraulic steering ram leaked.')
        first = sheet(activities=[activity('05:30', '06:45', '1:15'), activity('06:45', '07:30', '0:30'), activity('07:30', '12:00', '4:30', total_metres=32.8), activity('12:00', '15:45', '3:45', total_metres=49.35)], consumables_notes='6 x PVC PN12 casing used')
        original = deepcopy([continuation, first])
        merged = merge_ocr_pages([continuation, first])
        self.assertEqual([r['source_page'] for r in merged['activities']], [2] * 4 + [1] * 3)
        self.assertEqual([r['source_log_number'] for r in merged['activities']], ['101798'] * 4 + ['101799'] * 3)
        self.assertEqual(merged['log_number'], '101798')
        self.assertEqual(merged['date'], '01/12/2026')
        self.assertEqual(sum(r['total_metres'] or 0 for r in merged['activities']), 82.15)
        self.assertEqual(merged['travel_hours'], '1.5', 'header hours are not summed across sheets')
        self.assertEqual(merged['activities'][1]['total_time'], '0:30')
        self.assertEqual(merged['activities'][-1]['total_time'], '0:15')
        self.assertEqual(len(merged['page_warnings']), 3)
        self.assertEqual([w['source_page'] for w in merged['page_warnings']], [2, 1, 2])
        self.assertIn('no material rows', merged['page_warnings'][-1]['issue'])
        self.assertEqual(merged['source_pages'][0]['report_comments'], 'Hydraulic steering ram leaked.')
        self.assertEqual(merged['source_pages'][1]['consumables_notes'], '6 x PVC PN12 casing used')
        self.assertEqual(merged['report_comments'], 'Hydraulic steering ram leaked.')
        self.assertEqual(merged['consumables_notes'], '6 x PVC PN12 casing used')
        self.assertNotIn('line_cost', merged['activities'][0])
        self.assertEqual([continuation, first], original, 'source objects are not mutated')

    def test_matches_normalized_identity_without_program_mapping(self):
        merged = merge_ocr_pages([sheet(), sheet(date='2026-12-01', rig_no='Rig 017', shift='day shift')])
        self.assertEqual(merged['date'], '01/12/2026')
        self.assertEqual(len(merged['source_pages']), 2)

    def test_actual_two_digit_year_matches_four_digit_and_iso_headers(self):
        merged = merge_ocr_pages([sheet(date='1/12/26'), sheet(date='01/12/2026'), sheet(date='2026-12-01')])
        self.assertEqual(merged['date'], '01/12/2026')
        self.assertEqual([page['date'] for page in merged['source_pages']], ['1/12/26', '01/12/2026', '2026-12-01'])
        self.assertEqual(merge_ocr_pages([sheet(date='1/12/26')])['date'], '01/12/2026')

    def test_two_digit_year_century_rule_is_explicit(self):
        for short, expanded in [('00', '2000'), ('26', '2026'), ('68', '2068'), ('69', '1969'), ('99', '1999')]:
            with self.subTest(short=short):
                merged = merge_ocr_pages([sheet(date='1/12/' + short), sheet(date='01/12/' + expanded)])
                self.assertEqual(merged['date'], '01/12/' + expanded)

    def test_invalid_two_digit_year_date_rejects_merge_without_rewriting(self):
        for invalid in ('31/11/26', '29/2/25', '1/13/26', '1/12/6'):
            with self.subTest(invalid=invalid), self.assertRaisesRegex(ValueError, 'date is missing or unreadable'):
                merge_ocr_pages([sheet(date=invalid), sheet()])
            self.assertEqual(merge_ocr_pages([sheet(date=invalid)])['date'], invalid)

    def test_conflicting_raw_rigs_are_not_hidden_by_exploration_mapping(self):
        with self.assertRaisesRegex(ValueError, 'Page 2: rig number differs'):
            merge_ocr_pages([sheet(program='Exploration'), sheet(rig_no='DR28', program='Exploration')])

    def test_different_dates_and_shifts_do_not_merge(self):
        for overrides, message in [({'date': '2/12/2026'}, 'date differs'), ({'shift': 'Night'}, 'day/night shift differs')]:
            with self.subTest(overrides=overrides), self.assertRaisesRegex(ValueError, message):
                merge_ocr_pages([sheet(), sheet(**overrides)])

    def test_conflicting_date_preview_preserves_all_rows_and_original_headers(self):
        pages = [sheet('101799', date='1/12/2026', activities=[activity('15:45', '16:00', '0:15')]),
                 sheet('101798', date='1/2/2026', activities=[activity('05:30', '06:00', '0:30')])]
        original = deepcopy(pages)
        merged = merge_ocr_pages(pages, allow_identity_review=True)
        self.assertTrue(merged['identity_review_required'])
        self.assertIsNone(merged['date'], 'a conflicting date cannot default to the first sheet')
        self.assertEqual(merged['rig_no'], 'DR17')
        self.assertEqual(merged['shift'], 'Day')
        self.assertEqual([row['source_page'] for row in merged['activities']], [1, 2])
        self.assertEqual([page['date'] for page in merged['source_pages']], ['1/12/2026', '1/2/2026'])
        self.assertEqual(merged['identity_issues'][0]['source_page'], 2)
        self.assertEqual(merged['identity_issues'][0]['field'], 'date')
        self.assertEqual(merged['identity_issues'][0]['value'], '1/2/2026')
        self.assertEqual(merged['identity_issues'][0]['page_1_value'], '1/12/2026')
        self.assertTrue(any(w.get('identity_review') for w in merged['page_warnings']))
        self.assertEqual(pages, original)
        with self.assertRaisesRegex(ValueError, 'date differs'):
            merge_ocr_pages(pages)

    def test_review_blanks_only_unresolved_identity_fields_on_any_sheet(self):
        for page_index in (0, 1):
            for field, value in [('date', None), ('date', '31/11/2026'), ('rig_no', ''),
                                 ('rig_no', 'Rig 28'), ('shift', 'unreadable'), ('shift', 'Night')]:
                pages = [sheet(), sheet()]
                pages[page_index][field] = value
                with self.subTest(page_index=page_index, field=field, value=value):
                    merged = merge_ocr_pages(pages, allow_identity_review=True)
                    self.assertTrue(merged['identity_review_required'])
                    self.assertIsNone(merged[field])
                    self.assertTrue(any(issue['field'] == field for issue in merged['identity_issues']))
                    for other in {'date', 'rig_no', 'shift'} - {field}:
                        self.assertIsNotNone(merged[other])

    def test_successful_header_reread_keeps_first_read_evidence(self):
        first_read = {'date': '1/2/2026', 'rig_no': '17', 'shift': 'Day'}
        reread = {'date': '1/12/26', 'rig_no': 'Rig 17', 'shift': 'Day'}
        page = sheet(date='1/12/26', identity_original=first_read, identity_reread=reread)
        merged = merge_ocr_pages([page, sheet()], allow_identity_review=True)
        self.assertFalse(merged['identity_review_required'])
        self.assertEqual(merged['identity_issues'], [])
        self.assertEqual(merged['source_pages'][0]['date'], '1/12/26')
        self.assertEqual(merged['source_pages'][0]['identity_original'], first_read)
        self.assertEqual(merged['source_pages'][0]['identity_reread'], reread)
        reread_warnings = [w for w in merged['page_warnings'] if w.get('identity_reread')]
        self.assertEqual(len(reread_warnings), 1, 'equivalent rig formats are not reported as identity changes')
        self.assertIn('from 1/2/2026 to 1/12/26', reread_warnings[0]['issue'])
        self.assertEqual(reread_warnings[0]['source_page'], 1)
        merged['source_pages'][0]['identity_original']['date'] = 'changed'
        self.assertEqual(first_read['date'], '1/2/2026', 'audit evidence is copied')
        merged['source_pages'][0]['identity_reread']['date'] = 'changed'
        self.assertEqual(reread['date'], '1/12/26')

    def test_failed_header_reread_retains_evidence_and_all_activities(self):
        original = {'date': None, 'rig_no': '17', 'shift': 'Day'}
        page = sheet(date=None, identity_original=original, identity_reread_error='The header read timed out.',
                     activities=[activity('15:45', '16:00', '0:15')])
        merged = merge_ocr_pages([page, sheet(activities=[activity('05:30', '06:00', '0:30')])], allow_identity_review=True)
        self.assertTrue(merged['identity_review_required'])
        self.assertIsNone(merged['date'])
        self.assertEqual(len(merged['activities']), 2)
        self.assertEqual(merged['source_pages'][0]['identity_original'], original)
        self.assertEqual(merged['source_pages'][0]['identity_reread_error'], 'The header read timed out.')
        self.assertTrue(any('could not be reread' in w['issue'] for w in merged['page_warnings']))

    def test_every_page_needs_readable_identity_including_first(self):
        for index in (0, 1):
            for field in ('date', 'rig_no', 'shift'):
                for value in (None, '', 'unreadable'):
                    pages = [sheet(), sheet()]
                    pages[index][field] = value
                    with self.subTest(index=index, field=field, value=value), self.assertRaisesRegex(ValueError, 'missing or unreadable'):
                        merge_ocr_pages(pages)

    def test_single_page_keeps_unreadable_fields_for_review(self):
        page = {'date': None, 'rig_no': None, 'shift': None, 'activities': [activity('07:00', '08:00', '1:00')]}
        merged = merge_ocr_pages([page])
        for field in ('date', 'rig_no', 'shift'):
            self.assertIsNone(merged[field])
        self.assertEqual(merged['activities'][0]['source_page'], 1)
        self.assertEqual(merged['page_warnings'], [])

    def test_preserves_page_local_holes_and_explicit_unknowns(self):
        first = sheet(hole_num='CD1838C', activities=[activity('06:00', '07:00', '1:00', completion_note='Hole completed')])
        second = sheet(hole_num='CD1839C', activities=[activity('07:00', '08:00', '1:00'), activity('08:00', '09:00', '1:00', hole_num=None)])
        merged = merge_ocr_pages([first, second])
        self.assertEqual([r['hole_num'] for r in merged['activities']], ['CD1838C', 'CD1839C', None])
        self.assertEqual(merged['activities'][0]['completion_note'], 'Hole completed')
        self.assertNotIn('completion_note', merged['activities'][1])
        self.assertEqual(merged['hole_num'], 'CD1838C, CD1839C')

    def test_ambiguous_header_does_not_assign_all_holes_to_a_row(self):
        merged = merge_ocr_pages([sheet(hole_num='CD1838C, CD1839C', activities=[activity('06:00', '07:00', '1:00')])])
        self.assertIsNone(merged['activities'][0]['hole_num'])

    def test_exact_repeats_and_overlaps_are_retained_with_warnings(self):
        row = activity('06:00', '07:00', '1:00', total_metres=10)
        merged = merge_ocr_pages([sheet(activities=[row]), sheet(activities=[deepcopy(row), activity('06:30', '07:30', '1:00')])])
        self.assertEqual(len(merged['activities']), 3)
        issues = [w['issue'] for w in merged['page_warnings']]
        self.assertTrue(any('same activity values' in issue for issue in issues))
        self.assertEqual(sum('overlaps' in issue for issue in issues), 2)
        self.assertEqual(sum(r['total_metres'] or 0 for r in merged['activities']), 20)

    def test_overnight_shift_orders_relative_to_explicit_start(self):
        later = sheet(shift='Night', start_time='1800', finish_time='0600', activities=[activity('00:30', '02:00', '1:30')])
        earlier = sheet(shift='Night', start_time='18:00', finish_time='06:00', activities=[activity('18:00', '22:00', '4'), activity('22:00', '00:30', '2:30')])
        merged = merge_ocr_pages([later, earlier])
        self.assertEqual([r['time_from'] for r in merged['activities']], ['18:00', '22:00', '00:30'])
        self.assertEqual(merged['page_warnings'], [])

    def test_uncertain_timeline_keeps_source_order(self):
        pages = [sheet(start_time=None, activities=[activity('15:00', '16:00', '1:00')]), sheet(start_time=None, activities=[activity(None, '07:00', '1:00')])]
        merged = merge_ocr_pages(pages)
        self.assertEqual([r['source_page'] for r in merged['activities']], [1, 2])
        self.assertTrue(any('source page order is retained' in w['issue'] for w in merged['page_warnings']))

    def test_night_without_confirmed_start_does_not_guess_day_boundary(self):
        pages = [sheet(shift='Night', start_time=None, activities=[activity('01:00', '02:00', '1:00')]), sheet(shift='Night', start_time=None, activities=[activity('20:00', '21:00', '1:00')])]
        merged = merge_ocr_pages(pages)
        self.assertEqual([r['source_page'] for r in merged['activities']], [1, 2])
        self.assertTrue(merged['page_warnings'])

    def test_fractional_durations_are_checked_without_rewriting(self):
        for value in ('1/2', .5, '0.5', '0:30'):
            with self.subTest(value=value):
                merged = merge_ocr_pages([sheet(activities=[activity('06:00', '06:30', value)])])
                self.assertEqual(merged['activities'][0]['total_time'], value)
                self.assertEqual(merged['page_warnings'], [])

    def test_written_zero_duration_is_preserved_and_flagged(self):
        merged = merge_ocr_pages([sheet(activities=[activity('06:00', '06:30', 0)])])
        self.assertEqual(merged['activities'][0]['total_time'], 0)
        self.assertEqual(len(merged['page_warnings']), 1)
        self.assertIn('written duration 0 differs', merged['page_warnings'][0]['issue'])

    def test_distinct_footer_notes_are_retained_and_repeated_notes_not_summed(self):
        merged = merge_ocr_pages([sheet(report_comments='First note', consumables_notes='6 x casing'), sheet(report_comments='Second note', consumables_notes='6 x casing')])
        self.assertEqual(merged['report_comments'], 'First note\n\nSecond note')
        self.assertEqual(merged['consumables_notes'], '6 x casing')
        self.assertEqual([p['consumables_notes'] for p in merged['source_pages']], ['6 x casing', '6 x casing'])

    def test_rejects_unreadable_or_failed_pages_not_partial_success(self):
        for pages in ([], None, [None], [sheet(), None], [sheet(), {'activities': None}], [sheet(activities=['bad row'])]):
            with self.subTest(pages=pages), self.assertRaises(ValueError):
                merge_ocr_pages(pages)


class ReviewedPdfPageCoverageTests(unittest.TestCase):
    @staticmethod
    def merged():
        return merge_ocr_pages([sheet(), sheet()])

    @staticmethod
    def pdf(count):
        from pypdf import PdfWriter
        writer = PdfWriter()
        for _ in range(count):
            writer.add_blank_page(width=595, height=842)
        buffer = BytesIO()
        writer.write(buffer)
        return buffer.getvalue()

    def test_old_first_page_preview_is_rejected_for_two_sheet_pdf(self):
        with self.assertRaisesRegex(ValueError, 'This PDF has 2 sheets'):
            validate_reviewed_pdf_pages(self.pdf(2), sheet())

    def test_each_pdf_page_must_be_listed_exactly_once(self):
        for numbers in ([1], [1, 1], [1, 2, 3], [0, 1], [1, '2'], [True, 2], [None, 2]):
            with self.subTest(numbers=numbers), self.assertRaisesRegex(ValueError, 'This PDF has 2 sheets'):
                validate_reviewed_pdf_pages(self.pdf(2), {'source_pages': [{'page': n} for n in numbers], 'activities': []})

    def test_all_pages_reviewed_can_have_removed_rows_and_manual_rows(self):
        data = self.merged()
        data['source_pages'].reverse()
        data['activities'] = [{'source_page': 2}, {'comments': 'Manually added'}]
        validate_reviewed_pdf_pages(self.pdf(2), data)
        data['activities'] = []
        validate_reviewed_pdf_pages(self.pdf(2), data)

    def test_matching_original_headers_accept_normalized_report_identity(self):
        data = merge_ocr_pages([sheet(date='1/12/26', rig_no='17', shift='d'),
                                sheet(date='2026-12-01', rig_no='Rig 017', shift='Day shift')])
        data.update(date='01/12/2026', rig_no='DR17', shift='Day')
        validate_reviewed_pdf_pages(self.pdf(2), data)

    def test_unresolved_preview_cannot_be_imported(self):
        data = merge_ocr_pages([sheet(), sheet(date='1/2/2026')], allow_identity_review=True)
        with self.assertRaisesRegex(ValueError, 'valid report date'):
            validate_reviewed_pdf_pages(self.pdf(2), data)
        data['date'] = '01/12/2026'
        with self.assertRaisesRegex(ValueError, 'confirm the reviewed date'):
            validate_reviewed_pdf_pages(self.pdf(2), data)

    def test_each_source_sheet_must_confirm_matching_reviewed_identity(self):
        data = merge_ocr_pages([sheet(), sheet(date='1/2/2026')], allow_identity_review=True)
        data['date'] = '01/12/2026'
        final = {'date': '1/12/26', 'rig_no': '17', 'shift': 'day shift'}
        for page in data['source_pages']:
            page.update(identity_confirmed=True, reviewed_identity=deepcopy(final))
        original_pages = deepcopy(data['source_pages'])
        validate_reviewed_pdf_pages(self.pdf(2), data)
        self.assertEqual(data['source_pages'], original_pages, 'review does not replace original OCR evidence')
        self.assertEqual(data['source_pages'][1]['date'], '1/2/2026')
        for index in (0, 1):
            for confirmation in (None, False, 'true', 1):
                changed = deepcopy(data)
                changed['source_pages'][index]['identity_confirmed'] = confirmation
                with self.subTest(index=index, confirmation=confirmation), self.assertRaisesRegex(ValueError, 'confirm the reviewed date'):
                    validate_reviewed_pdf_pages(self.pdf(2), changed)
            for reviewed in (None, {}, {'date': '1/12/2026'},
                             {**final, 'date': '2/12/2026'}, {**final, 'date': '31/11/2026'},
                             {**final, 'rig_no': 'DR28'}, {**final, 'shift': 'Night'}):
                changed = deepcopy(data)
                changed['source_pages'][index]['reviewed_identity'] = reviewed
                with self.subTest(index=index, reviewed=reviewed), self.assertRaisesRegex(ValueError, 'reviewed date, rig and shift must match'):
                    validate_reviewed_pdf_pages(self.pdf(2), changed)

    def test_editing_common_report_header_requires_every_sheet_review(self):
        data = self.merged()
        data['date'] = '02/12/2026'
        with self.assertRaisesRegex(ValueError, 'confirm the reviewed date'):
            validate_reviewed_pdf_pages(self.pdf(2), data)

    def test_incomplete_source_identity_cannot_bypass_confirmation(self):
        data = self.merged()
        for page in data['source_pages']:
            del page['date']
        with self.assertRaisesRegex(ValueError, 'confirm the reviewed date'):
            validate_reviewed_pdf_pages(self.pdf(2), data)

    def test_invalid_activity_page_references_are_rejected(self):
        for number in (0, 3, None, '1', True, 1.0):
            with self.subTest(number=number), self.assertRaisesRegex(ValueError, 'source page must be between 1 and 2'):
                validate_reviewed_pdf_pages(self.pdf(2), {'source_pages': [{'page': 1}, {'page': 2}], 'activities': [{'source_page': number}]})

    def test_one_page_legacy_review_does_not_require_page_metadata(self):
        validate_reviewed_pdf_pages(self.pdf(1), sheet())

    def test_malformed_real_pdf_is_rejected(self):
        with self.assertRaisesRegex(ValueError, 'PDF could not be read'):
            validate_reviewed_pdf_pages(b'%PDF-1.7\ninvalid document', sheet())

    def test_non_pdf_legacy_fixture_is_unchanged(self):
        validate_reviewed_pdf_pages(b'fixture', sheet())


if __name__ == '__main__':
    unittest.main()
