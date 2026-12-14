import unittest
from datetime import date
from report_holes import ironbark_ocr_rules


class IronbarkImportRules(unittest.TestCase):
    def check(self, day='22/11/2026', hole='IB671C', bit='HQ3', filename='DEPCO DR17 DAR 20261122.pdf'):
        data = {'date': day, 'client': 'misread', 'activities': [{'hole_num': hole, 'bit_type': bit}]}
        return data, ironbark_ocr_rules(data, 'Ironbark', filename, date(2026, 11, 23))

    def test_recent_report_and_client(self):
        data, warnings = self.check()
        self.assertEqual(warnings, [])
        self.assertEqual(data['client'], 'Argo')

    def test_bad_year_future_and_filename_conflict(self):
        for day in ['22/11/2018', '24/11/2026', '01/11/2026', '']:
            self.assertTrue(self.check(day=day)[1])
        self.assertTrue(self.check(day='21/11/2026')[1])
        self.assertFalse(self.check(day='09/11/2026', filename='scan.pdf')[1])

    def test_hole_rules_do_not_invent_identity(self):
        for hole in ['1B671C', 'CR671C', 'IB671']:
            data, warnings = self.check(hole=hole)
            self.assertTrue(warnings)
            self.assertEqual(data['activities'][0]['hole_num'], hole)
        self.assertFalse(self.check(hole='IB671', bit='PCD')[1])

    def test_date_window_is_advisory(self):
        for day in ['22/11/2018', '24/11/2026', '01/11/2026']:
            data, warnings = self.check(day=day, filename='scan.pdf')
            self.assertTrue(warnings)
            self.assertTrue(all(w['blocking'] is False for w in warnings))
            self.assertEqual(data['date'], day)
        self.assertTrue(self.check(day='', filename='scan.pdf')[1][0]['blocking'])

    def test_pcd_comments_with_core_bit_explain_conflict_without_renaming_hole(self):
        data = {'date': '12/12/2026', 'activities': [{'hole_num': 'IB679', 'bit_type': 'PQ', 'comments': 'drill 39m PCD'}]}
        warnings = ironbark_ocr_rules(data, 'Ironbark', today=date(2026, 12, 14))
        self.assertEqual(len(warnings), 1)
        self.assertTrue(warnings[0]['blocking'])
        self.assertIn('Bit / core is PQ, but the comments mention PCD', warnings[0]['issue'])
        self.assertNotIn('must end with C', warnings[0]['issue'])
        self.assertEqual(data['activities'][0]['hole_num'], 'IB679')
        self.assertEqual(data['activities'][0]['bit_type'], 'PQ')
        data['activities'][0]['bit_type'] = 'PCD'
        self.assertEqual(ironbark_ocr_rules(data, 'Ironbark', today=date(2026, 12, 14)), [])

    def test_other_projects_unchanged(self):
        data = {'date': '22/11/2018', 'client': 'Other'}
        self.assertEqual(ironbark_ocr_rules(data, 'Other'), [])
        self.assertEqual(data['client'], 'Other')


if __name__ == '__main__':
    unittest.main()
