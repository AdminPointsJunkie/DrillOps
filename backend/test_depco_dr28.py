"""Regression coverage using the approved DR28 source schedule."""
import json
import unittest
from pathlib import Path
from depco_rates import price_depco_activity, suggest_depco_activity

SCHEDULE = json.loads((Path(__file__).parent / 'data/depco_dr28_package_a.json').read_text(encoding='utf-8'))


class Dr28PackageATests(unittest.TestCase):
    def setUp(self):
        self.rates = [{**r, '_rig_no':'DR28', '_start_date':'2026-09-01'} for r in SCHEDULE['rates']]

    def suggest(self, text, **values):
        return suggest_depco_activity({'notes':text, 'drill_rig':'DR28', 'date':'09/12/2026', 'total_time':'0:30', **values}, self.rates)

    def test_schedule_contains_only_shared_and_udr1200_source_rates(self):
        self.assertEqual(len(self.rates), 62)
        self.assertEqual({r['rig_type'] for r in self.rates}, {'All','UDR1200'})
        self.assertNotIn('ARGO_SOR_A_046', {r['cost_code'] for r in self.rates})
        self.assertEqual(SCHEDULE['start_date'], '2026-09-01')

    def test_clear_operational_work_uses_approved_udr1200_active_rate(self):
        for text in ['Site move','Setup Rig','trip in','flush hole']:
            result=self.suggest(text)
            self.assertEqual(result.get('code'), 'ARGO_SOR_A_048', text)
            self.assertEqual(result['unit_rate'], 873, text)
            self.assertEqual(result['line_cost'], 436.5, text)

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
