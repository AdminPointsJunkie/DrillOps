"""Exercise real pricing routes with rig-specific schedules and no database writes."""
import ast
from copy import deepcopy
from pathlib import Path
import re
import unittest
from unittest.mock import MagicMock

from depco_rates import contract_rates, normalise_depco_rig, price_depco_activity


def route(name, env):
    tree = ast.parse(Path(__file__).with_name('main.py').read_text(encoding='utf-8'))
    node = deepcopy(next(node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == name))
    node.decorator_list = []
    exec(compile(ast.Module(body=[node], type_ignores=[]), 'main.py', 'exec'), env)
    return env[name]


class DepcoRigPricingRoutesTests(unittest.TestCase):
    def test_legacy_adapter_cannot_supply_project_or_contractor_rates_for_depco(self):
        cur = MagicMock()
        adapter = route('effective_rate_rows', {})
        self.assertEqual(adapter(cur, 'DEPCO Drilling', 'Ironbark'), ([], [], [], None))
        cur.execute.assert_not_called()

    def test_individual_pricing_passes_actual_rig_even_in_another_program(self):
        resolver = MagicMock(return_value=[])
        price = route('price_activity', {'depco_contract_rates': resolver,
                                         'price_depco_activity': price_depco_activity})
        row = {'project':'Carborough Downs', 'program':'Gas Riser', 'drill_rig':'DR17',
               'code':'H_Active', 'total_time':'1:00'}
        cur = MagicMock()
        result = price(cur, row, 'DEPCO Drilling')
        resolver.assert_called_once_with(cur, 'DEPCO Drilling', 'Carborough Downs', 'Gas Riser', 'DR17')
        self.assertIsNone(result['line_cost'])

    def test_bulk_reprice_separates_rigs_and_does_not_guess_material_schedule(self):
        rows = [
            {'id':1, 'project':'Carborough Downs', 'program':'Exploration', 'drill_rig':'17',
             'date':'01/12/2026', 'code':'ACTIVE', 'total_time':'1:00'},
            {'id':2, 'project':'Carborough Downs', 'program':'Exploration', 'drill_rig':'28',
             'date':'01/12/2026', 'code':'ACTIVE', 'total_time':'1:00'},
            {'id':3, 'project':'Ironbark', 'program':'Gas Riser', 'drill_rig':'DR17',
             'date':'01/12/2026', 'code':'ACTIVE', 'total_time':'2:00'},
        ]
        rate = {'cost_code':'ACTIVE', 'section':'Time Activities', 'name':'Active Rig Rate',
                'unit':'hour', 'status':'Active', 'charge':630}
        schedule = {'id':2, 'workspace_id':'workspace', 'contractor':'DEPCO Drilling',
                    'name':'DR17 UDR650', 'rig_no':'DR17', 'rig_model':'UDR650',
                    'status':'Active', 'start_date':None, 'end_date':None, 'rates':[rate]}
        cur = MagicMock()
        def execute(sql, params=()):
            if 'FROM shared_rate_schedules' in sql:
                cur.fetchall.return_value = [schedule] if params[-1] == 'DR17' else []
            elif sql.startswith('SELECT * FROM activities'):
                cur.fetchall.return_value = deepcopy(rows)
            elif sql.startswith('SELECT * FROM consumables'):
                cur.fetchall.return_value = [{'id':10,'consumable':'Cement','quantity':3,'unit_price':None,'line_cost':None}]
            elif sql.startswith('SELECT * FROM consumable_rates'):
                cur.fetchall.return_value = [{'product':'Cement','unit_price':999}]
            else:
                cur.fetchall.return_value = []
        cur.execute.side_effect = execute
        conn = MagicMock(); conn.cursor.return_value.__enter__.return_value = cur
        get_conn = MagicMock(); get_conn.return_value.__enter__.return_value = conn
        env = {'Query':lambda *a,**k:None, 're':re, 'get_conn':get_conn,
               'depco_contract_rates':contract_rates, 'normalise_depco_rig':normalise_depco_rig,
               'price_depco_activity':price_depco_activity,
               'locked_activity_sheet_keys':lambda *a:set(), 'row_is_in_locked_sheet':lambda *a:False,
               'normalise_drilling_bit_key':lambda value:value, 'build_rate_context':lambda *a:{},
               'minimum_shift_group_totals':lambda *a:{}, 'minimum_shift_rule':lambda *a:False,
               'update_restored_coreplan_activity_line_costs':lambda cur,rows:(rows,0),
               'adjust_imported_minimum_shift_rows':lambda rows,*a:rows,
               'is_imported_minimum_shift_row':lambda row:False, 'sync_allianz_minimum_shift_topups':lambda *a:0}
        route('effective_rate_rows', env)
        result = route('reprice_activities', env)('DEPCO Drilling')
        self.assertEqual(result['priced'], 2)
        self.assertEqual(result['consumables_priced'], 0)
        self.assertEqual(result['consumables_total'], 1)
        saved = {}
        for call in cur.execute.call_args_list:
            sql, params = call.args
            if sql.startswith('UPDATE activities SET'):
                fields = [field.strip().split('=')[0] for field in sql.split(' SET ')[1].split(' WHERE ')[0].split(',')]
                saved[params[-1]] = dict(zip(fields, params[:-1]))
            self.assertFalse(sql.startswith('UPDATE consumables'), 'generic material rates must not cross rig boundaries')
        self.assertEqual(saved[1]['line_cost'],630)
        self.assertIsNone(saved[2]['line_cost'])
        self.assertEqual(saved[3]['line_cost'],1260)
        conn.commit.assert_called_once()


if __name__ == '__main__':
    unittest.main()
