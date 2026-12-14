"""Regression coverage using the approved DR28 source schedule."""
import json
import copy
import ast
import unittest
from pathlib import Path
from depco_rates import price_depco_activity, suggest_depco_activity, contract_rates
from depco_activity_codes import expand_depco_activity_rates
from unittest.mock import MagicMock

SCHEDULE = json.loads((Path(__file__).parent / 'data/depco_dr28_package_a.json').read_text(encoding='utf-8'))


class Dr28PackageATests(unittest.TestCase):
    def setUp(self):
        self.rates = [{**r, '_rig_no':'DR28', '_start_date':'2026-09-01'} for r in expand_depco_activity_rates(SCHEDULE['rates'],'DR28')]

    def suggest(self, text, **values):
        return suggest_depco_activity({'notes':text, 'drill_rig':'DR28', 'date':'09/12/2026', 'total_time':'0:30', **values}, self.rates)

    def test_schedule_contains_only_shared_and_udr1200_source_rates(self):
        self.assertEqual(len(SCHEDULE['rates']), 62)
        self.assertEqual(len(self.rates), 102)
        self.assertEqual({r['rig_type'] for r in self.rates}, {'All','UDR1200'})
        self.assertNotIn('ARGO_SOR_A_046', {r['cost_code'] for r in self.rates})
        self.assertEqual(SCHEDULE['start_date'], '2026-09-01')

    def test_clear_operational_work_uses_approved_udr1200_active_rate(self):
        for text,suffix in [('Site move','SITE_MOVE'),('Setup Rig','SETUP_PACKUP'),('trip in','TRIPPING_RODS'),('flush hole','FLUSHING')]:
            result=self.suggest(text)
            self.assertEqual(result.get('code'), 'DEPCO_DR28_A_'+suffix, text)
            self.assertEqual(result['unit_rate'], 873, text)
            self.assertEqual(result['line_cost'], 436.5, text)

    def test_current_generic_preview_refines_to_activity_without_changing_charge(self):
        result=self.suggest('Site move',code='ARGO_SOR_A_048')
        self.assertEqual(result['code'],'DEPCO_DR28_A_SITE_MOVE')
        self.assertEqual(result['line_cost'],436.5)
        explicit=self.suggest('Setup Rig',code='DEPCO_DR28_A_TRIPPING_RODS')
        self.assertEqual(explicit['code'],'DEPCO_DR28_A_TRIPPING_RODS','specific reviewed selections are retained')

    def test_activity_detail_tracks_source_rate_changes_and_preserves_source(self):
        source=copy.deepcopy(SCHEDULE['rates']);before=copy.deepcopy(source)
        expanded=expand_depco_activity_rates(source,'DR28')
        self.assertEqual(source,before)
        self.assertEqual(expand_depco_activity_rates(expanded,'DR28'),expanded,'projection is idempotent')
        parent=next(r for r in source if r['cost_code']=='ARGO_SOR_A_048')
        parent['charge']=900;parent['status']='Review'
        derived=[r for r in expand_depco_activity_rates(source,'DR28') if r.get('source_cost_code')=='ARGO_SOR_A_048']
        self.assertEqual(len(derived),22)
        self.assertTrue(all(r['charge']==900 and r['status']=='Review' for r in derived))
        self.assertTrue(all(r['reference_name']==parent['reference_name'] and parent['conditions'] in r['conditions'] for r in derived))
        self.assertEqual(expand_depco_activity_rates(source,'DR17'),source,'other rigs are unchanged')

    def test_live_rig_resolver_and_rate_library_share_the_activity_catalogue(self):
        cur=MagicMock();cur.fetchall.return_value=[{**SCHEDULE,'id':6}]
        lines=contract_rates(cur,'DEPCO Drilling','Ironbark','Exploration','28')
        library=expand_depco_activity_rates(SCHEDULE['rates'],'DR28')
        self.assertEqual([r['cost_code'] for r in lines],[r['cost_code'] for r in library])
        self.assertTrue(all(r['_rig_no']=='DR28' and r['_start_date']=='2026-09-01' for r in lines))

    def test_rate_library_endpoint_returns_activity_codes_and_correct_counts(self):
        tree=ast.parse((Path(__file__).parent/'main.py').read_text(encoding='utf-8'))
        route=next(n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name=='get_rig_rate_schedules')
        route.decorator_list=[]
        connection=MagicMock();cur=connection.cursor.return_value.__enter__.return_value
        cur.fetchall.return_value=[{**SCHEDULE,'rate_count':62},{'rig_no':'DR17','rates':[{'name':'Existing rate','cost_code':'DR17'}],'rate_count':1}]
        get_conn=MagicMock();get_conn.return_value.__enter__.return_value=connection
        env={'get_conn':get_conn,'expand_depco_activity_rates':expand_depco_activity_rates}
        exec(compile(ast.Module(body=[route],type_ignores=[]),'main.py','exec'),env)
        output=env['get_rig_rate_schedules']()
        self.assertEqual(output[0]['rate_count'],102)
        self.assertIn('DEPCO_DR28_A_FLUSHING',{r['cost_code'] for r in output[0]['rates']})
        self.assertEqual(output[1]['rates'],[{'name':'Existing rate','cost_code':'DR17'}])

    def test_standby_and_travel_details_use_their_own_source_rates(self):
        result=self.suggest('waiting for logger')
        self.assertEqual(result['code'],'DEPCO_DR28_A_STANDBY_LOGGER')
        self.assertEqual(result['line_cost'],315.25)
        result=self.suggest('travel to camp',code='ARGO_SOR_A_051')
        self.assertEqual(result['code'],'DEPCO_DR28_A_CREW_TRAVEL_OFF')
        self.assertEqual(result['line_cost'],175)

    def test_logger_verticality_standby_uses_specific_code_and_standby_rate(self):
        for text in ['Standby — Logger Verticality Check',
                     'standby for logger verticality check',
                     'waiting on logging crew for verticality checks',
                     'logger verticality check - stand by']:
            with self.subTest(text=text):
                result=self.suggest(text)
                self.assertEqual(result['code'],'DEPCO_DR28_A_STANDBY_LOGGER_VERTICALITY')
                self.assertEqual(result['unit_rate'],630.50)
                self.assertEqual(result['line_cost'],315.25)
        result=self.suggest('standby for logger verticality check',code='ARGO_SOR_A_049')
        self.assertEqual(result['code'],'DEPCO_DR28_A_STANDBY_LOGGER_VERTICALITY')
        without_specific=[r for r in self.rates if r['cost_code']!='DEPCO_DR28_A_STANDBY_LOGGER_VERTICALITY']
        fallback=suggest_depco_activity({'notes':'standby for logger verticality check',
            'drill_rig':'DR28','date':'09/12/2026','total_time':'0:30'},without_specific)
        self.assertEqual(fallback['code'],'DEPCO_DR28_A_STANDBY_LOGGER')
        for text in ['no standby for logger verticality check',
                     'standby for logger verticality check and flushing hole']:
            self.assertIsNone(self.suggest(text)['line_cost'])

    def test_source_pcd_metadata_matches_actual_report_inches(self):
        result=self.suggest('pre collar 3 5/8 PCD', bit_type='PCD', diameter='3 5/8', metres_from=0, metres_to=23.8, total_metres=23.8)
        self.assertEqual(result['code'], 'ARGO_SOR_A_004')
        self.assertEqual(result['unit_rate'], 34.92)
        self.assertEqual(result['line_cost'], 831.10)

    def test_source_depth_bands_are_combined_without_double_discount(self):
        result=self.suggest('Drill PCD', bit_type='PCD', diameter='99mm', metres_from=90, metres_to=110, total_metres=20)
        self.assertEqual(result['line_cost'], 717.8)

    def test_camp_travel_prices_but_morning_allowance_needs_review(self):
        self.assertEqual(self.suggest('travel to camp',total_time='0:15')['line_cost'],87.5)
        result=self.suggest('travel to site')
        self.assertIsNone(result['line_cost'])
        self.assertIn('first 30 minutes',result['rate_basis'])

    def test_uncertain_activity_is_not_forced_to_active_rig(self):
        for text in ['Rat tie off','Site inspection','breakdown','unknown work']:
            self.assertIsNone(self.suggest(text)['line_cost'],text)

    def test_wrong_rig_and_precontract_date_cannot_price(self):
        for values in [{'drill_rig':'DR17'},{'date':'31/08/2026'}]:
            result=self.suggest('Site move',**values)
            self.assertIsNone(result['line_cost'])

    def test_missing_and_at_cost_rates_remain_unpriced(self):
        for rate in self.rates:
            if rate['charge'] is None:
                result=price_depco_activity({'code':rate['cost_code'],'drill_rig':'DR28','date':'09/12/2026','quantity':1,'total_metres':1},self.rates)
                self.assertIsNone(result['line_cost'])


if __name__ == '__main__':
    unittest.main()
