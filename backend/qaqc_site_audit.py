"""Site-wide audit of current DrillOps records, including saved library edits."""
from collections import defaultdict
import re
from qaqc_dashboard import Report, day, flag, evidence, key, library_report, campaign_report, cored_hole, CORE_METRICS, CORE_POPULATION
from project_sites import normalise_site_id, is_ironbark_site_id, source_site
from qaqc_trackers import build_trackers
from borehole_categories import hole_category
from cad_audit import cad_metrics, select_latest_cad_records


def hole_key(value):
    return str(value or '').strip().upper()


def borehole_correction_status(value):
    """1Point workflow progress; custom statuses need an explicit mapping."""
    raw = str(value or '').strip()
    defaults = {'R': ('Raw (R)', False), 'A': ('Adjusted (A)', True), 'F': ('Final (F)', True)}
    for code, (label, corrected) in defaults.items():
        if raw.upper() in (code, label.upper(), label.split(' (')[0].upper()):
            return corrected, label
    return None, (raw + ' (custom / unmapped)' if raw else 'Not recorded')


def historical_hole(value):
    if hole_key(value).startswith(('EF', 'BC')): return True
    match = re.fullmatch(r'(IB|CD)[\s-]*(\d+)(?:[A-Z][A-Z0-9-]*)?', hole_key(value))
    return bool(match and int(match[2]) < {'IB':458, 'CD':1700}[match[1]])


def excluded_from_review(hole, category):
    return historical_hole(hole) or category == "SIS" or hole_key(hole) in {"CD1737CA", "IB544CA"}


def rehab_evidence(value, when=None):
    raw=str(value or '').strip().lower()
    if raw in ('not applicable','n/a','na','do not rehab'): return 'excluded'
    if raw.startswith('complete') or raw in ('yes','true'): return (True,day(when))
    if raw in ('ready','waiting','not rehabilitated','no','false') or any(word in raw for word in ('outstanding','casing only','sumps','sump empty')):
        return (False,None)
    if day(when): return (True,day(when))
    return (None,None)


def site_report(headers, records, registers, source, mode='latest', start='', end='', exclude_historical=False, site='', collar_cells=(), category=''):
    # Dates select the borehole population, not which of its known flags to erase.
    check = Report('period' if mode == 'period' else 'latest', start, end)
    headers, records, registers = list(headers), list(records), list(registers)
    registers=[r for r in registers if r.get('kind')!='cad_audit']+select_latest_cad_records(registers)
    removed={hole_key(e['borehole']) for e in collar_cells if e['column_name']=='__removed__' and e['value'] is True}
    headers=[h for h in headers if hole_key(h['borehole']) not in removed]
    def token(value):
        if source_site(site)=='Ironbark No.1' and is_ironbark_site_id(value,site):
            return normalise_site_id(value,site)
        return hole_key(value)
    # Survey site IDs resolve only through an explicit, unique master site link.
    master_sites = defaultdict(set)
    for r in registers:
        if r['kind']=='boreholes' and r.get('site_id') and r.get('hole_id'):
            if not (source_site(site)=='Ironbark No.1' and is_ironbark_site_id(r['hole_id'],site)):
                master_sites[normalise_site_id(r['site_id'],site)].add(hole_key(r['hole_id']))
    if source_site(site)=='Ironbark No.1':
        for h in headers:
            pad=normalise_site_id(h['fields'].get('SiteId'),site)
            if is_ironbark_site_id(pad,site) and not is_ironbark_site_id(h['borehole'],site):
                master_sites[pad].add(hole_key(h['borehole']))
    by_id = defaultdict(list)
    for r in registers:
        hole=token(r.get('hole_id'))
        if source_site(site)=='Ironbark No.1' and is_ironbark_site_id(hole,site):
            matches=master_sites.get(normalise_site_id(hole,site),set())
            if len(matches)==1: hole=next(iter(matches))
        elif r['kind']=='survey' and not hole:
            matches=master_sites.get(normalise_site_id(r.get('site_id'),site),set())
            if len(matches)==1: hole=next(iter(matches))
        by_id[hole].append(r)
    # Calculations use resolved identities; uploaded records remain unchanged.
    registers=[{**r,'hole_id':hole} for hole,group in by_id.items() for r in group]
    if category or exclude_historical:
        categories=defaultdict(list)
        for h in headers:
            f=h['fields']
            categories[token(h['borehole'])].append({'fields':{'Type':f.get('BoreholeType'),
                'Purpose':' '.join(str(f.get('BoreholePurpose'+str(i)) or '') for i in range(1,5))}})
        for r in registers:
            if r['kind']=='boreholes':
                f=r.get('fields') or {}
                categories[token(r['hole_id'])].append({'fields':{'Type':f.get('Hole Type'),'Purpose':f.get('Purpose')}})
        resolved={hole:hole_category(hole,items) for hole,items in categories.items()}
        resolved.update({token(e['borehole']):e['value'] for e in collar_cells if e['column_name']=='Hole category'})
        if category: headers=[h for h in headers if (resolved[token(h['borehole'])]!='SIS' if category=='without-sis' else resolved[token(h['borehole'])]==category)]
    total = len(headers)
    historical_removed = sum(historical_hole(h['borehole']) for h in headers) if exclude_historical else 0
    if exclude_historical:
        headers = [h for h in headers if not excluded_from_review(h['borehole'], resolved[token(h['borehole'])])]
    historical_note = (f'Historical holes excluded: all EF holes and all BC holes; IB below 458; CD below 1700. {historical_removed:,} borehole versions removed.'
                       if exclude_historical else 'Historical holes included.')
    undated = 0
    if mode == 'period':
        selected = []
        for h in headers:
            f = h['fields']
            d = day(f.get('CompleteDate')) or day(f.get('StartDate'))
            if not d:
                d = next((day(r.get('fields',{}).get('Hitch/Spud')) for r in by_id[token(h['borehole'])]
                          if day(r.get('fields',{}).get('Hitch/Spud'))), None)
            if not d: undated += 1
            elif check.start <= d <= check.end: selected.append(h)
        headers = selected
    identities = {key(h) for h in headers}
    ids = {token(h['borehole']) for h in headers}
    records = [r for r in records if key(r) in identities]
    registers = [r for r in registers if token(r.get('hole_id')) in ids]
    # Existing calculations provide distinct sample IDs and dispatch coverage.
    data = library_report(headers, records, source)
    out = Report()
    sheets = defaultdict(lambda: defaultdict(list))
    for r in records: sheets[key(r)][r['sheet']].append(r['fields'])

    def observed(value=None, when=None):
        if value in (None, '') and when in (None, ''): return (False, None)
        return evidence(value, when)

    def combined(observations):
        obs = list(observations)
        positives = [(v,d) for v,d in obs if v is True]
        if positives:
            dates = [d for v,d in positives if d]
            return (True, min(dates) if dates else None)
        if any(v is None for v,d in obs): return (None,None)
        return (False,None)

    values = defaultdict(list)
    details = []
    correction_holes = []
    for h in headers:
        f, rows = h['fields'], sheets[key(h)]
        is_cored = cored_hole(f, rows)
        masters = [r.get('fields') or {} for r in by_id[token(h['borehole'])] if r['kind']=='boreholes']
        obs = {}
        for metric, fields in [('pegged',('Pegged','Site Pegged')),('prepped',('Prepped','Site Prepped','Site Prepared'))]:
            obs[metric] = combined(observed(m.get(k)) for m in [f]+masters for k in fields)
        # A drilled site necessarily had access/preparation sufficient for drilling.
        drilled = observed(when=f.get('CompleteDate'))
        obs['drilled'] = combined([drilled]+[observed(m.get('Borehole Status')) for m in masters])
        if day(f.get('StartDate')) or obs['drilled'][0] is True: obs['prepped']=(True,None)
        cement = [observed(True, r.get('CementingDate')) for r in rows['Cementing']]
        for m in masters:
            raw = str(m.get('Cement Status') or m.get('Cemented') or '').strip().lower()
            cement.append((True,None) if raw in ('cemented','grout came to surface','borehole cemented to surface') else observed(raw))
        obs['cemented']=combined(cement)
        rehab=[rehab_evidence(f.get('RehabStatus'),f.get('RehabDate'))]+[rehab_evidence(m.get('Rehab'),m.get('Rehab Date')) for m in masters]
        rehab=[r for r in rehab if r!='excluded'] if rehab[0]!='excluded' else []
        known=[r for r in rehab if r[0] is not None]
        obs['rehabbed']=combined(known) if known else (None,None)
        obs['corrected']=combined(observed(m.get('Geophys Corrected')) for m in masters)
        corrected, status_label = borehole_correction_status(f.get('DataStatus'))
        obs['borehole-corrected'] = (corrected, None)
        correction_holes.append(dict(hole=h['borehole'], version=h['version'],
            state=out.state(obs['borehole-corrected']),
            detail=f"1Point: {status_label} · " +
                   ('Corrected' if corrected is True else 'Uncorrected' if corrected is False else 'Unknown') +
                   f" · Version {h['version']}"))
        logs=[flag(m.get(k)) for m in masters for k in ('Density','Sonic','Res','Vert','Scan')]
        obs['logged']=(bool(any(v is True for v in logs) or obs['corrected'][0] is True or any(f.get('GeophysLog'+str(i)) for i in range(1,13))),None)
        obs['approved']=(bool(str(f.get('DataStatus') or '').strip()),None)
        obs['geotech']=(bool(rows['RMU & Defects']) or flag(f.get('GeotechLog')) is True,None)
        obs['photos']=(flag(f.get('CorePhotos')) is True or any(r.get('RunPhoto') for r in rows['Drilling']),None)
        surveys=[r.get('metrics') or {} for r in by_id[token(h['borehole'])] if r['kind']=='survey']
        obs['pegged']=combined([obs['pegged']]+[observed(when=m.get('survey_date')) for m in surveys if m.get('survey_type')=='pegged'])
        obs['survey']=combined([observed(when=f.get('SurveyDate'))]+[observed(when=m.get('survey_date')) for m in surveys if m.get('survey_type')=='final'])
        obs['pointload']=(bool(rows['Point Loads']),None)
        excluded = (CORE_METRICS if not is_cored else set()) | ({'rehabbed'} if not rehab else set())
        for metric,value in obs.items():
            if metric not in excluded: values[metric].append(value)
        details.append(dict(hole=h['borehole'],version=h['version'],date=f.get('CompleteDate') or f.get('StartDate'),
                            statuses={k:'not_applicable' if k in excluded else out.state(v) for k,v in obs.items()}))
    definitions = {
        'pegged':'Explicit pegging record. Missing means not recorded in DrillOps.',
        'prepped':'Explicit preparation status, or drilling has commenced/completed (preparation inferred).',
        'cemented':'Cementing worksheet entry or positive master-register cement status.',
        'rehabbed':'Complete includes completed sites retained for monitoring. Ready, Waiting, Not rehabilitated and partial works are outstanding. Not applicable / Do not rehab are excluded. Missing status is separate.',
        'drilled':'CompleteDate or completed master borehole status.',
        'logged':'Geophysics log codes, positive master log types, or confirmed correction status.',
        'corrected':'The master borehole register Geophys Corrected field; no inference from DataStatus codes.',
        'approved':'DataStatus contains a code. This checks recorded status, not approval semantics.',
        'geotech':'GeotechLog flag or RMU & Defects records; detailed records establish coverage even when the summary flag is false.',
        'photos':'CorePhotos flag or a drilling RunPhoto reference.',
        'survey':'Valid SurveyDate or dated final pickup from the survey register, linked by exact hole ID or a unique master site ID.', 'pointload':'Point Loads test records.'}
    for m in data['metrics'][:12]:
        title='Data status recorded' if m['id']=='approved' else m['title']
        core_only = m['id'] in CORE_METRICS
        out.add(m['id'],m['page'],title,values[m['id']],'cored borehole versions' if core_only else 'borehole versions',
                (CORE_POPULATION+' ' if core_only else '')+definitions[m['id']])
        if m['id']=='rehabbed': out.metrics[-1]['labels']={'complete':'Complete','incomplete':'Outstanding','unknown':'Not recorded'}
        if m['id']=='corrected':
            out.add('borehole-corrected', 2, 'Borehole corrected', values['borehole-corrected'], 'borehole versions',
                    '1Point DataStatus: Raw (R) is uncorrected; Adjusted (A) and Final (F) are corrected. '
                    'Missing and custom statuses remain unknown. This is workflow status, not geophysical correction certification.')
            out.metrics[-1].update(center='corrected', holes=correction_holes,
                labels={'complete':'Corrected (A / F)', 'incomplete':'Raw (R)', 'unknown':'Unknown'})
    # Linked site records are included regardless of their campaign or year label.
    # No second copy from Labs is added to the master-register batches.
    linked=[{**r,'year':'all'} for r in registers]
    sample_data=campaign_report([],linked,{'year':'all'},source)
    # Dispatch rings can be audited directly from sample IDs without guessing
    # what an undocumented purpose code means. Keep the source code visible.
    coverage=sorted(data['coverage'], key=lambda r: -r['samples'])
    has_batches=any(m['total'] for m in sample_data['metrics'] if m['page']==3)
    for row in ([] if has_batches else coverage[:9]):
        obs=[(True,None)]*row['counts']['complete']+[(False,None)]*(row['samples']-row['counts']['complete'])
        out.add('dispatch-'+row['purpose'],3,row['purpose']+' · dispatch recorded',obs,'distinct samples',
                'Sample ID matches a Sample Dispatch record for the same hole/version. Purpose code is shown as stored.','Sample dispatch')
    if len(coverage)>9 and not has_batches:
        extra=coverage[9:];n=sum(r['samples'] for r in extra);yes=sum(r['counts']['complete'] for r in extra)
        out.add('dispatch-other',3,'Other codes · dispatch recorded',[(True,None)]*yes+[(False,None)]*(n-yes),'distinct samples',group='Sample dispatch')
    results=[m for m in sample_data['metrics'] if m['page']==3 and m['total'] and m['title']!='Reviewed / accepted']
    # At most sixteen rings; the print grid is sized for six compact rows.
    for m in results:
        if m['id'] in ('CQ-1','FI-1','Spon Comb-1'):
            sample_category=m['id'].rsplit('-',1)[0]
            batches=[b for r in registers if r['kind']=='samples' for b in (r.get('metrics') or {}).get('batches',[]) if b.get('category')==sample_category]
            partial=sum(b.get('status')=='Partial results' and bool(b.get('report_notes')) for b in batches)
            m['counts']['complete']+=partial
            m['counts']['incomplete']-=partial
            m['title']='Results recorded'
            m['note']=f'Includes {partial} draft/partial reports; record presence does not imply final acceptance.'
        m['title']=m['group']+' · '+m['title'].lower()
    out.metrics += results
    gas_rows={ (token(r.get('hole_id')),str(r.get('identifier','')).strip().upper()):r for r in registers if r['kind']=='gas_results'}
    if gas_rows:
        out.add('gas-master-results',3,'Gas · master results recorded',[(r.get('metrics',{}).get('gas_content_sample_ash') is not None,None) for r in gas_rows.values()], 'GeoGAS samples', 'Measured gas content at sample ash is recorded. Distinct hole / GeoGAS sample IDs; this does not assert compliance or acceptance.')
    if not results: out.notes.append('No linked laboratory-result records are available for the selected boreholes.')
    for m in out.metrics:
        if m['page']==3:
            # The audit distinguishes missing records from malformed evidence.
            if m['title']=='Reviewed / accepted':
                m['unavailable']='Review status is not recorded in the available sample data.'
            if not m['total']: m['unavailable']='No linked records for this sample category.'
            m['counts']['incomplete'] += m['counts']['unknown']
            m['counts']['unknown']=0
            m['percent']=round(100*m['counts']['complete']/m['total'],1) if m['total'] else None
        m['undated']=0  # Status remains known even when its completion date is absent.
    out.coverage=data['coverage']
    for row in out.coverage:
        row['counts']['incomplete'] += row['counts']['unknown']
        row['counts']['unknown']=0
    out.notes += [f'{len(headers):,} borehole versions selected from {total:,}. Saved library edits and linked DrillOps master records are included.',
               historical_note + (' SIS/SV, CD1737CA and IB544CA also excluded.' if exclude_historical else ''),
               'Dates select holes by CompleteDate, falling back to StartDate or the master spud date. All available status evidence for those holes is retained.',
               f'{undated:,} borehole versions without a drilling date excluded from the selected date range.' if mode=='period' else 'All drilling dates included.',
               'Not recorded means absent from the available DrillOps records; it does not assert that field work was not done.',
               'Prepared includes sites where drilling has started. Data status recorded checks presence of the code, not approval.',
               'Point loads, geotechnical logging and core photos use cored holes only. Sample rings use recorded samples or batches; other holes are not counted as missing samples.',
               'Campaign labels do not partition the underlying borehole evidence.']
    result=out.finish(source)
    trackers=build_trackers(headers,records,registers,collar_cells)
    result['metrics']+=trackers.pop('metrics')
    result['metrics']+=cad_metrics(registers)
    result['trackers']=trackers
    result['category']=category
    result.update(mode=mode,start=start or None,end=end or None,audit=True,holes=details,
                  exclude_historical=exclude_historical,historical_removed=historical_removed,historical_note=historical_note,
                  labels={'complete':'Recorded','incomplete':'Not recorded','unknown':'Check value','earlier':'Earlier'})
    return result
