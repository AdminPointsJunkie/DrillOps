"""Record completeness and follow-up trackers, with inspectable populations."""
from collections import defaultdict, Counter
from datetime import datetime
from zoneinfo import ZoneInfo
import math
from qaqc_dashboard import day, flag, CAT

TRACKER_FIELDS = {
    'Basemap updated':'Added to BH Basemap',
    'Borehole tail added':'Borehole Tail Added',
    'CAD coordinates updated':'Coordinates Updated in TM and AutoCAD',
    'Rehab drawing updated':'Added to Rehab Drawing',
    'PTE closed out':'PTE Closed Out',
    'Borehole folder':'Link to Borehole Folder',
}
STATUS_FIELDS = set(TRACKER_FIELDS)-{'Borehole folder'}
NA = {'n/a','na','not applicable','do not rehab'}


def identity(value): return str(value or '').strip().upper()


def tracker_value(value):
    raw=str(value if value is not None else '').strip()
    if raw.casefold() in NA: return 'Not applicable'
    parsed=flag(value)
    return 'Yes' if parsed is True else 'No' if parsed is False else raw or None


def numeric(value):
    if isinstance(value,bool) or value in (None,''): return None
    try:
        n=float(value)
        return n if math.isfinite(n) else None
    except (TypeError,ValueError): return None


def metric(mid,page,title,checks,unit='distinct boreholes'):
    holes=[dict(hole=h,state=s) for h,s in checks if s!='not_applicable']
    counts=Counter(h['state'] for h in holes)
    total=len(holes)
    return dict(id=mid,page=page,title=title,unit=unit,total=total,
        counts={s:counts[s] for s in ('complete','incomplete','unknown','earlier')},
        percent=round(100*counts['complete']/total,1) if total else None,
        undated=0,note='',holes=holes,labels={'complete':'Recorded','incomplete':'Not recorded','unknown':'Check value'})


def build_trackers(headers,records,registers,collar_cells=(),today=None):
    """Inputs have already been filtered by site, drilling dates and historical rules."""
    today=today or datetime.now(ZoneInfo('Australia/Brisbane')).date()
    groups=defaultdict(list)
    for h in headers: groups[identity(h['borehole'])].append(h['fields'])
    masters=defaultdict(list)
    for r in registers:
        if r['kind']=='boreholes' and identity(r.get('hole_id')) in groups:
            masters[identity(r['hole_id'])].append(r.get('fields') or {})
    edits=defaultdict(dict)
    for e in collar_cells: edits[identity(e['borehole'])][e['column_name']]=e['value']
    metrics=[]
    def quality(name,predicate,required):
        checks=[]
        for hole,versions in groups.items():
            if any(predicate(f) for f in versions): state='complete'
            elif any(all(f.get(k) not in (None,'') for k in required) for f in versions): state='unknown'
            else: state='incomplete'
            checks.append((hole,state))
        metrics.append(metric('quality-'+name[0],2,name[1],checks))
    quality(('location','Collar coordinates recorded'),lambda f:all(numeric(f.get(k)) is not None for k in ('Easting','Northing','Elevation')),('Easting','Northing','Elevation'))
    quality(('reference','Coordinate reference recorded'),lambda f:bool(f.get('GeodeticDatum') and f.get('HeightDatum')) and numeric(f.get('UtmZone')) is not None and 1<=numeric(f['UtmZone'])<=60 and numeric(f['UtmZone']).is_integer(),('GeodeticDatum','HeightDatum','UtmZone'))
    quality(('dates','Drilling dates in order'),lambda f:bool(day(f.get('StartDate')) and day(f.get('CompleteDate'))) and day(f['StartDate'])<=day(f['CompleteDate'])<=today,('StartDate','CompleteDate'))
    quality(('purpose','Hole type and purpose recorded'),lambda f:bool(str(f.get('BoreholeType') or '').strip()) and any(str(f.get('BoreholePurpose'+str(i)) or '').strip() for i in range(1,5)),('BoreholeType','BoreholePurpose1'))
    for column,source_field in TRACKER_FIELDS.items():
        checks=[]
        for hole in groups:
            if not masters[hole] and column not in edits[hole]: continue
            values=[edits[hole][column]] if column in edits[hole] else [f.get(source_field) for f in masters[hole]]
            raw=[str(v).strip() for v in values if v not in (None,'')]
            # Explicit N/A removes the requirement, unless another source records completion.
            positives=[v for v in values if flag(v) is True]
            if column=='Borehole folder': positives=[v for v in raw if v.casefold() not in NA|{'no','-','none'}]
            state='complete' if positives else 'not_applicable' if raw and all(v.casefold() in NA for v in raw) else 'unknown' if any(flag(v) is None and v.casefold() not in NA|{'-'} for v in raw) else 'incomplete'
            checks.append((hole,state))
        if checks:
            title='Borehole folder referenced' if column=='Borehole folder' else column
            metrics.append(metric('closeout-'+column.lower().replace(' ','-'),1,title,checks,'linked register holes'))
    # A hole/sample identifier describes the same physical sample across library versions.
    logged,dispatched=set(),set()
    for r in records:
        sample=identity(r.get('fields',{}).get('SampleNo'))
        hole=identity(r.get('borehole'))
        if not sample or hole not in groups: continue
        if r['sheet']=='Lithology': logged.add((hole,sample))
        elif r['sheet']=='Sample Dispatch': dispatched.add((hole,sample))
    reconciliation=[dict(label=label,count=len(items),items=[dict(hole=h,sample=s) for h,s in sorted(items)]) for label,items in
        [('Logged and dispatched',logged&dispatched),('Logged without dispatch',logged-dispatched),('Dispatch without logged sample',dispatched-logged)]]
    # Duplicate imported copies of a register row do not create another batch.
    batches={}
    for r in registers:
        hole=identity(r.get('hole_id'))
        if r['kind']!='samples' or hole not in groups: continue
        for b in (r.get('metrics') or {}).get('batches',[]):
            category=b.get('category')
            key=(hole,category,r.get('sheet',''),r.get('source_key') or r.get('source_row') or r.get('identifier') or hole)
            previous=batches.get(key)
            ranks={'Collected':0,'Dispatched':1,'Partial results':2,'Results received':3}
            if previous is None or ranks.get(b.get('status'),-1)>ranks.get(previous['status'],-1):
                batches[key]=dict(b,hole=hole,status=b.get('status') if b.get('status') in ranks else 'Check status')
    stages=('Collected','Dispatched','Partial results','Results received','Check status')
    workflow=[]
    for category,title in CAT.items():
        rows=[b for b in batches.values() if b.get('category')==category]
        if rows: workflow.append(dict(category=title,total=len(rows),stages=[dict(label=s,count=sum(b.get('status')==s for b in rows),items=[dict(hole=b['hole'],category=title,sent_on=b.get('sent_on')) for b in rows if b.get('status')==s]) for s in stages]))
    ages={k:[] for k in ('0–30 days','31–60 days','61–90 days','91+ days','Dispatch date missing','Check dispatch date')}
    for b in batches.values():
        if b.get('status') not in ('Dispatched','Partial results'): continue
        sent=day(b.get('sent_on'))
        days=(today-sent).days if sent else None
        bucket='Dispatch date missing' if not sent else 'Check dispatch date' if days<0 else '0–30 days' if days<=30 else '31–60 days' if days<=60 else '61–90 days' if days<=90 else '91+ days'
        ages[bucket].append(dict(hole=b['hole'],category=CAT.get(b.get('category'),b.get('category')),days=days,sent_on=b.get('sent_on')))
    return dict(metrics=metrics,workflow=workflow,ages=[dict(label=k,count=len(v),items=sorted(v,key=lambda r:-(r['days'] or 0))) for k,v in ages.items()],reconciliation=reconciliation)
