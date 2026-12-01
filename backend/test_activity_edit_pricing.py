import ast
import asyncio
import unittest
from datetime import datetime
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock
from fastapi import HTTPException
from depco_rates import price_depco_activity

RATES = [dict(cost_code=c, name=c, section='Time Activities', unit='hour', charge=r, status='Active') for c,r in [('ACTIVE',600),('STANDBY',300)]]
class ActivityEditPricingTests(unittest.TestCase):
 def setUp(self):
  self.row=dict(id=7,contractor='DEPCO Drilling',code='ACTIVE',total_time='02:00',time_from='06:00',time_to='08:00',date='2026-12-01',quantity=2,unit_rate=500,line_cost=1000,rate_basis='DEPCO Exploration claim XLSX: original')
  self.cur=MagicMock();self.conn=MagicMock();self.conn.cursor.return_value.__enter__.return_value=self.cur
  connect=MagicMock();connect.return_value.__enter__.return_value=self.conn
  self.cur.fetchone.side_effect=lambda:dict(self.row)
  def execute(sql,params):
   if sql.strip().startswith('UPDATE activities'):self.row.update({k:v for k,v in params.items() if k not in ('id','row_id')})
  self.cur.execute.side_effect=execute
  self.env=dict(Request=object,HTTPException=HTTPException,datetime=datetime,get_conn=connect,activity_sheet_is_locked=MagicMock(return_value=False),depco_contract_rates=lambda *args:RATES,price_depco_activity=price_depco_activity)
  nodes=[n for n in ast.parse(Path('main.py').read_text(encoding='utf-8')).body if isinstance(n,(ast.FunctionDef,ast.AsyncFunctionDef)) and n.name in {'update_activity','price_activity','apply_activity_contract_code'}]
  for n in nodes:n.decorator_list=[]
  exec(compile(ast.Module(body=nodes,type_ignores=[]),'routes','exec'),self.env)
 def edit(self,payload,route='update_activity'):
  req=MagicMock();req.json=AsyncMock(return_value=payload)
  return asyncio.run(self.env[route](7,req))
 def test_code_change_updates_rate_and_charge_atomically(self):
  r=self.edit({'code':'STANDBY'});self.assertEqual((r['unit_rate'],r['quantity'],r['line_cost']),(300,2,600))
  self.assertEqual(sum(c.args[0].strip().startswith('UPDATE') for c in self.cur.execute.call_args_list),1)
  self.conn.commit.assert_called_once()
 def test_duration_and_zero_duration(self):
  self.assertEqual(self.edit({'total_time':'03:30'})['line_cost'],2100)
  self.assertEqual(self.edit({'total_time':'00:00'})['line_cost'],0)
 def test_overnight_clock_edit(self):
  r=self.edit({'time_from':'23:00','time_to':'01:30'})
  self.assertEqual((r['total_time'],r['line_cost']),('02:30',1500))
 def test_dropdown_supersedes_imported_price(self):
  self.assertEqual(self.edit({'code':'STANDBY'},'apply_activity_contract_code')['line_cost'],600)
 def test_notes_and_bulk_pricing_preserve_untouched_claim(self):
  self.assertEqual(self.edit({'notes':'Reviewed'})['line_cost'],1000)
  self.assertEqual(price_depco_activity(self.row,RATES)['line_cost'],1000)
 def test_unknown_code_removes_stale_charge(self):
  r=self.edit({'code':'UNKNOWN'});self.assertIsNone(r['line_cost']);self.assertIn('review required',r['rate_basis'])
 def test_locked_report_has_no_write(self):
  self.env['activity_sheet_is_locked'].return_value=True
  with self.assertRaises(HTTPException) as e:self.edit({'total_time':'04:00'})
  self.assertEqual(e.exception.status_code,409);self.conn.commit.assert_not_called();self.assertEqual(self.row['line_cost'],1000)
if __name__=='__main__':unittest.main()
