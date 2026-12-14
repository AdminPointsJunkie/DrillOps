import ast
import copy
import unittest
from pathlib import Path

from depco_activity_codes import expand_depco_activity_rates
from depco_rates import catalogue, suggest_depco_activity


class LoggerVerticalityTests(unittest.TestCase):
    def test_dr17_specific_suggestion_inherits_approved_logger_rate(self):
        source=copy.deepcopy(catalogue('A'))
        parent=next(r for r in source if r['cost_code']=='DEPCO_A_STANDBY_LOGGER_048')
        parent['charge']=485
        original=copy.deepcopy(source)
        rates=expand_depco_activity_rates(source,'DR17')
        result=suggest_depco_activity({'notes':'standby for logger verticality check',
            'drill_rig':'DR17','date':'09/12/2026','total_time':'0:30'},rates)
        self.assertEqual(result['code'],'DEPCO_DR17_STANDBY_LOGGER_VERTICALITY')
        self.assertEqual(result['line_cost'],242.5)
        self.assertEqual(source,original)
        self.assertEqual(expand_depco_activity_rates(rates,'DR17'),rates)
        self.assertEqual(expand_depco_activity_rates(source,'DR23'),source)
        parent['charge']=500
        child=next(r for r in expand_depco_activity_rates(source,'DR17') if r.get('source_cost_code'))
        self.assertEqual(child['charge'],500)

    def test_mitchells_contract_sync_retains_specific_standby_code(self):
        tree=ast.parse((Path(__file__).parent/'main.py').read_text(encoding='utf-8'))
        names={'ALLIANZ_CONTRACT_HOURLY_RATES','MITCHELLS_CONTRACT_HOURLY_RATE_OVERRIDES'}
        nodes=[n for n in tree.body if (isinstance(n,ast.Assign) and
            any(isinstance(t,ast.Name) and t.id in names for t in n.targets)) or
            (isinstance(n,ast.FunctionDef) and n.name=='contract_hourly_rows')]
        env={}
        exec(compile(ast.Module(body=nodes,type_ignores=[]),'main.py','exec'),env)
        rows=env['contract_hourly_rows']('Mitchells Drilling','2025')
        child=next(r for r in rows if r[2]=='H_Standby_Logger_Verticality')
        parent=next(r for r in rows if r[2]=='H_Standby_Logger')
        self.assertEqual(child[4:],parent[4:])
        self.assertEqual(child[4:],(650,'hour'))
        self.assertFalse(any(r[2]=='H_Standby_Logger_Verticality'
            for r in env['contract_hourly_rows']('Allianz Drilling','2025')))


if __name__=='__main__':
    unittest.main()
