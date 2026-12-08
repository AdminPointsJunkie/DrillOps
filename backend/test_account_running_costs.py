import unittest
from decimal import Decimal
from account_running_costs import build_running_costs, project_totals, invoice_period, day

def eos(day,amount,**kw):
    return dict(contractor='DEPCO Drilling',project='Ironbark',program='Exploration',date=day,
                month=day[:7],eos_total=amount,line_count=1,unpriced=amount is None,**kw)

def invoice(amount,start='2026-09-15',end='2026-11-10',**kw):
    return dict(contractor='DEPCO',project='Ironbark',program='Exploration',subtotal=amount,
                service_start=start,service_end=end,invoice_date='2026-12-02',billing_month='2026-12',
                invoice_number='INV-1',status='Approved',**kw)

def accrual(amount,period='2026-11-01',project='Ironbark'):
    return dict(supplier='DEPCO',project=project,program='Exploration',amount=amount,period=period,status='Open')

class RunningCosts(unittest.TestCase):
    def build(self,e,inv=(),ac=()):
        return build_running_costs(e,list(inv),list(ac))['groups']

    def test_december_invoice_only_offsets_its_september_to_november_work(self):
        rows=self.build([eos('2026-09-10',50),eos('2026-09-15',100),eos('2026-11-10',100),eos('2026-11-19',75)], [invoice(500)])
        self.assertEqual(rows[0]['invoiced'],500)
        self.assertEqual(rows[0]['unbilled_eos'],125)
        self.assertEqual(rows[0]['combined'],625)  # no annual blanket offset

    def test_overlapping_invoice_periods_consume_eos_once(self):
        row=self.build([eos('2026-10-10',200)],[invoice(100),invoice(50,'2026-10-01','2026-10-31')])[0]
        self.assertEqual(row['unbilled_eos'],50)
        self.assertEqual(row['combined'],200)

    def test_disjoint_periods_cannot_offset_each_other(self):
        row=self.build([eos('2026-09-20',50),eos('2026-11-20',200)],
                       [invoice(500,'2026-09-01','2026-09-30'),invoice(100,'2026-11-01','2026-11-30')])[0]
        self.assertEqual(row['combined'],700)

    def test_accrual_only_adds_above_same_month_eos_balance(self):
        row=self.build([eos('2026-10-10',100),eos('2026-11-10',100)],[invoice(100)],
                       [accrual(80),accrual(30,'2026-10-01'),accrual(20,'2026-12-01')])[0]
        self.assertEqual(row['unbilled_eos'],100)
        self.assertEqual(row['additional_accruals'],50)
        self.assertEqual(row['combined'],250)

    def test_other_projects_years_and_aliases(self):
        other={**invoice(900),'project':'Carborough'}
        rows=self.build([eos('2026-09-15',100),eos('2025-09-15',20)],[other])
        result=dict(groups=rows,quality={},coverage_notes=[])
        cost=project_totals(result,dict(id=1,name='Ironbark',program='Exploration',year='2026'))
        self.assertEqual(cost['combined'],100)

    def test_missing_rates_missing_amounts_and_credits(self):
        row=self.build([eos('2026-09-15',None)],[invoice(None)])[0]
        self.assertEqual((row['unpriced'],row['missing_amounts']),(1,1))
        row=self.build([],[invoice(200),invoice(-20)])[0]
        self.assertEqual(row['combined'],180)

    def test_fallback_priority_and_invalid_dates(self):
        self.assertEqual(day('01/Oct/2026'),'2026-10-01')
        self.assertEqual(day('2026-10-01 00:00:00'),'2026-10-01')
        r=invoice(50,'','')
        self.assertEqual(invoice_period(r),('2026-12-01','2026-12-31','Billing month fallback'))
        r['billing_month']='';r['invoice_date']='8 Nov 2026'
        self.assertEqual(invoice_period(r),('2026-11-01','2026-11-30','Invoice month fallback'))
        self.assertEqual(self.build([],[r])[0]['period_fallbacks'],1)
        r['invoice_date']='31/02/2026'
        self.assertEqual(build_running_costs([], [r], [])['quality']['undated_invoices'],1)

    def test_service_year_wins_over_late_invoice_year(self):
        r=invoice(100,'2025-10-01','2025-10-31')
        self.assertEqual(self.build([],[r])[0]['year'],'2025')

    def test_cross_year_requires_allocation_not_invented_split(self):
        rows=self.build([],[invoice(100,'2025-12-20','2026-01-10')])
        self.assertEqual([r['year'] for r in rows],['2025','2026'])
        self.assertTrue(all(r['blocked'] for r in rows))

    def test_unapproved_and_quotes_do_not_enter_costs(self):
        rows=[{**invoice(100),'status':s} for s in ['Draft','Unapproved','Pending Approval','Rejected','Voided']]
        rows += [{**invoice(100),'invoice_number':'Quote 50837'}]
        self.assertEqual(self.build([],rows),[])

    def test_cents_are_preserved_when_offset_crosses_months(self):
        row=self.build([eos('2026-09-15','0.11'),eos('2026-10-01','0.22')],[invoice('0.10')])[0]
        self.assertEqual(row['unbilled_eos'],Decimal('0.23'))

if __name__=='__main__':unittest.main()
