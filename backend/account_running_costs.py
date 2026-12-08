"""Read-only running costs: recorded invoices plus the remaining EOS estimate.

Offsets follow invoice service dates, per supplier/project/program, because a later
invoice can cover several EOS months. This is an estimate, not line reconciliation. No ledger
or accrual records are created. All reads use the caller's scoped connection.
"""
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from calendar import monthrange
import re

from day_rate_costs import WORKED_DAYS_CTE
from eos_reconciliation import EOS_MONTH

METHOD = ('Invoices offset EOS only within their service start/end dates, for the same '
          'contractor, project and program. Overlapping invoice periods share one EOS balance. '
          'Missing service dates use the billing month, then invoice month, and are flagged. '
          'Any remaining EOS balance is allocated across its work dates in proportion to recorded cost; '
          'monthly manual accruals only add the amount above that balance. This is an estimate, '
          'not line-by-line invoice reconciliation. Figures exclude GST; the approved budget is unchanged.')
ALIASES = {
    'mitchells': 'Mitchells Drilling', 'mitchellsdrilling': 'Mitchells Drilling',
    'depco': 'DEPCO Drilling', 'depcodrilling': 'DEPCO Drilling',
    'weatherford': 'Weatherford / Precision', 'weatherfords': 'Weatherford / Precision',
    'precision': 'Weatherford / Precision', 'precisiondrilling': 'Weatherford / Precision',
    'weatherfordprecision': 'Weatherford / Precision', 'fortem': 'Fortem',
}
EXCLUDED_STATUSES = {'draft', 'pending', 'pendingapproval', 'unapproved', 'notapproved',
                     'rejected', 'void', 'voided', 'cancelled', 'canceled'}
MONEY_FIELDS = ('eos_total', 'invoiced', 'accruals', 'unbilled_eos', 'additional_accruals', 'combined')

def norm(value):
    return re.sub('[^a-z0-9]', '', str(value or '').lower())

def money(value):
    try:
        number = Decimal(str(value))
        return number.quantize(Decimal('.01')) if number.is_finite() else None
    except (ValueError, TypeError, InvalidOperation):
        return None

def month(value):
    value = str(value or '').strip()
    for fmt in ('%Y-%m', '%m/%Y', '%Y-%m-%d', '%d/%m/%Y', '%d %b %Y', '%d %B %Y', '%d/%b/%Y', '%d/%B/%Y'):
        try:
            return datetime.strptime(value[:10] if re.match(r'^\d{4}-\d{2}-\d{2}[T ]',value) else value, fmt).strftime('%Y-%m')
        except ValueError:
            pass
    return ''

def day(value):
    value = str(value or '').strip()
    for fmt in ('%Y-%m-%d', '%d/%m/%Y', '%d %b %Y', '%d %B %Y', '%d/%b/%Y', '%d/%B/%Y'):
        try:
            return datetime.strptime(value[:10] if re.match(r'^\d{4}-\d{2}-\d{2}[T ]',value) else value, fmt).date().isoformat()
        except ValueError:
            pass
    return ''

def invoice_period(row):
    start, end = day(row.get('service_start')), day(row.get('service_end'))
    if start and end and start <= end:
        return start, end, 'Service dates'
    period = month(row.get('billing_month'))
    basis = 'Billing month fallback'
    if not period:
        period, basis = month(row.get('invoice_date')), 'Invoice month fallback'
    if not period:
        return '', '', 'Missing period'
    return period+'-01', period+f'-{monthrange(int(period[:4]), int(period[5:]))[1]:02}', basis

def invoice_eligible(row):
    reference = str(row.get('invoice_number') or '').strip()
    return (bool(reference) and norm(row.get('status')) not in EXCLUDED_STATUSES
            and not re.match(r'^(quote|quotation|claim)(?:\b|\d)', reference, re.I))

def build_running_costs(eos, invoices, accruals):
    groups = {}
    periods = []
    quality = {'undated_eos': 0, 'undated_invoices': 0, 'excluded_invoices': 0}

    def group(row, period, supplier=None):
        supplier = supplier or row.get('contractor') or 'Unassigned contractor'
        name = ALIASES.get(norm(supplier), supplier)
        key = (norm(name), norm(row.get('project')), norm(row.get('program')), period[:4])
        if key not in groups:
            groups[key] = dict(contractor=name, project=row.get('project') or '',
                               program=row.get('program') or '', year=period[:4],
                               **{field: Decimal(0) for field in MONEY_FIELDS},
                               unpriced=0, missing_amounts=0, invoice_count=0, eos_lines=0,
                               period_fallbacks=0, blocked=False, daily={}, intervals=[], monthly_accruals={})
        return groups[key]

    for row in eos:
        work_date = day(row.get('date'))
        period = work_date[:7]
        if not period:
            quality['undated_eos'] += int(row.get('line_count') or 1)
            continue
        g = group(row, period)
        g['eos_total'] += money(row.get('eos_total')) or Decimal(0)
        g['unpriced'] += int(row.get('unpriced') or 0)
        g['eos_lines'] += int(row.get('line_count') or 0)
        g['daily'][work_date] = g['daily'].get(work_date, Decimal(0)) + (money(row.get('eos_total')) or Decimal(0))
    for row in invoices:
        if not invoice_eligible(row):
            quality['excluded_invoices'] += 1
            continue
        start, end, basis = invoice_period(row)
        if not start:
            quality['undated_invoices'] += 1
            continue
        periods.append(dict(contractor=row.get('contractor'),project=row.get('project'),program=row.get('program'),
                            invoice_number=row.get('invoice_number'),start=start,end=end,basis=basis,subtotal=money(row.get('subtotal'))))
        if start[:4] != end[:4]:
            # No invented split of a cross-year invoice: both annual budgets need review.
            for year in range(int(start[:4]),int(end[:4])+1):
                group(row,str(year))['blocked'] = True
            continue
        g = group(row, end)
        amount = money(row.get('subtotal'))
        g['invoice_count'] += 1
        g['missing_amounts'] += amount is None
        g['invoiced'] += amount or Decimal(0)
        g['period_fallbacks'] += basis != 'Service dates'
        g['intervals'].append(dict(start=start,end=end,amount=amount or Decimal(0)))
    for row in accruals:
        if row.get('status') != 'Open':
            continue
        period = month(row.get('period'))
        if period:
            g = group(row, period, row.get('supplier'))
            amount = money(row.get('amount')) or Decimal(0)
            g['accruals'] += amount
            g['monthly_accruals'][period] = g['monthly_accruals'].get(period,Decimal(0)) + amount
    for g in groups.values():
        clusters = []
        for period in sorted(g.pop('intervals'), key=lambda p:p['start']):
            if clusters and period['start'] <= clusters[-1]['end']:
                clusters[-1]['end'] = max(clusters[-1]['end'],period['end'])
                clusters[-1]['amount'] += period['amount']
            else:
                clusters.append(dict(period))
        remaining = g.pop('daily')
        for period in clusters:
            days = sorted(d for d in remaining if period['start'] <= d <= period['end'])
            total = sum((remaining[d] for d in days),Decimal(0))
            if total > 0:
                balance = max(Decimal(0),total-period['amount'])
                allocated = Decimal(0)
                for index,d in enumerate(days):
                    value = balance-allocated if index==len(days)-1 else money(balance*remaining[d]/total)
                    remaining[d] = value
                    allocated += value
        g['unbilled_eos'] = sum(remaining.values(),Decimal(0))
        g['additional_accruals'] = sum((max(Decimal(0), amount-sum((cost for d,cost in remaining.items() if d.startswith(period)),Decimal(0)))
                                       for period,amount in g.pop('monthly_accruals').items()),Decimal(0))
        g['combined'] = g['invoiced'] + g['unbilled_eos'] + g['additional_accruals']
    return {'groups': sorted(groups.values(), key=lambda g: (g['year'], g['project'], g['contractor'])),
            'eos': eos, 'periods': periods, 'quality': quality, 'method': METHOD}

def eos_sql(mcc_filter):
    # MCC weekly sheets supersede daily source costs. Materials resolve to a single
    # report scope, never one copy per rig. Worked day rates exclude planned days.
    return f"""WITH {WORKED_DAYS_CTE}, a AS (
      SELECT a.contractor,COALESCE(a.project,'') project,COALESCE(a.program,'') program,
             a.date,a.source_file,a.hole_num,a.line_cost
      FROM activities a
      WHERE (a.contractor<>'MCC Group' OR ({mcc_filter}))
        AND NOT (a.line_cost IS NULL AND EXISTS (
          SELECT 1 FROM worked_days d WHERE lower(trim(d.contractor))=lower(trim(a.contractor)) AND d.date=a.date))
    ), materials AS (
      SELECT c.contractor,COALESCE(m.project,'') project,COALESCE(m.program,'') program,c.date,c.source_file,c.line_cost
      FROM consumables c LEFT JOIN LATERAL (
        SELECT CASE WHEN count(DISTINCT(project,program))=1 THEN min(project) END project,
               CASE WHEN count(DISTINCT(project,program))=1 THEN min(program) END program
        FROM a WHERE a.contractor=c.contractor AND a.source_file=c.source_file AND a.date=c.date
          AND (COALESCE(c.hole_num,'')='' OR a.hole_num=c.hole_num)
      ) m ON TRUE
    ), charges AS (
      SELECT contractor,project,program,date,line_cost FROM a
      UNION ALL SELECT contractor,project,program,date,line_cost FROM materials
      UNION ALL SELECT contractor,project,program,date,line_cost FROM worked_days
    ) SELECT contractor,project,program,date,{EOS_MONTH} AS month,sum(line_cost)::numeric eos_total,
        count(*) FILTER(WHERE line_cost IS NULL) unpriced,count(*) line_count
      FROM charges GROUP BY 1,2,3,4,5 ORDER BY 4,2,1"""

def read_running_costs(cur, mcc_filter):
    cur.execute(eos_sql(mcc_filter))
    eos = [dict(r) for r in cur.fetchall()]
    cur.execute('SELECT contractor,project,program,invoice_number,invoice_date,billing_month,service_start,service_end,subtotal,status FROM invoices')
    invoices = [dict(r) for r in cur.fetchall()]
    cur.execute("SELECT a.*,p.name project,p.program FROM account_accruals a JOIN projects p ON p.id=a.project_id WHERE a.status='Open'")
    accruals = [dict(r) for r in cur.fetchall()]
    # LMP's current schedule explicitly has an unconfirmed GST basis. Keep its
    # committed work visible as unresolved; do not guess net amounts or campaign.
    cur.execute("""SELECT p.document->>'date' AS date,left(p.document->>'date',7) AS month,count(*) line_count
      FROM eos_lmp_pages p CROSS JOIN LATERAL jsonb_array_elements(COALESCE(p.document->'rows','[]'::jsonb)) r
      WHERE p.state='ready' AND r->>'imported'='true' AND COALESCE(r->>'removed','false')<>'true'
      GROUP BY 1,2""")
    lmp = [dict(r) for r in cur.fetchall()]
    for row in lmp:
        eos.append(dict(row,contractor='LMP',project='',program='',eos_total=None,unpriced=row['line_count']))
    result = build_running_costs(eos, invoices, accruals)
    for row in result['eos']:
        row['month'] = month(row.get('date')) or 'Unknown month'
    result['coverage_notes'] = ['LMP imported work is unresolved until its GST basis and campaign allocation are confirmed; no LMP estimate has been added.'] if lmp else []
    result['as_of'] = date.today().isoformat()
    return result

def project_totals(result, project):
    rows = [g for g in result['groups'] if norm(g['project']) == norm(project['name'])
            and norm(g['program']) == norm(project['program']) and g['year'] == str(project['year'])]
    return dict(id=project['id'], **{key: sum((g[key] for g in rows), Decimal(0)) for key in MONEY_FIELDS},
                missing_amounts=sum(g['missing_amounts'] for g in rows), unpriced=sum(g['unpriced'] for g in rows),
                period_fallbacks=sum(g['period_fallbacks'] for g in rows), blocked=any(g['blocked'] for g in rows),
                quality=result['quality'], coverage_notes=result['coverage_notes'], method=METHOD, year=project['year'])
