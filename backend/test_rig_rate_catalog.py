"""The catalogue is workspace-wide, independently of campaign contract copies."""
import unittest
from unittest.mock import MagicMock
from test_depco_rig_pricing import route


class RigRateCatalogTests(unittest.TestCase):
    def test_catalog_reads_scoped_schedules_without_campaign_contracts(self):
        cur = MagicMock()
        rows = [{'id': 2, 'rig_no': 'DR17', 'rig_model': 'UDR650',
                 'status': 'Active', 'pricing_available': True}]
        cur.fetchall.return_value = rows
        connection = MagicMock()
        connection.cursor.return_value.__enter__.return_value = cur
        get_conn = MagicMock()
        get_conn.return_value.__enter__.return_value = connection
        self.assertEqual(route('get_rig_rate_schedules', {'get_conn': get_conn})(), rows)
        sql = cur.execute.call_args.args[0]
        self.assertIn("current_setting('app.workspace_id'", sql)
        self.assertIn("contractor='DEPCO Drilling'", sql)
        self.assertNotIn('cost_contracts', sql)
        self.assertNotIn('JOIN projects', sql)
        connection.commit.assert_not_called()


if __name__ == '__main__':
    unittest.main()
