"""One collar per workspace/site/hole, assembled from the existing source records.

Campaigns and import versions are attributes, never part of collar identity.
Source rows remain intact for editing, audit and the original 1Point export.
"""
from collections import defaultdict
from datetime import date
import io
import re

from fastapi import APIRouter, HTTPException, Query, Request, Response
from business_platform import current_business_scope
from borehole_export import write_workbook, download
from project_sites import source_site, normalise_site_id, is_ironbark_site_id
from project_register_parser import number, day
from qaqc_eos_audit import eos_day, expectations
from qaqc_site_audit import historical_hole

COLUMNS = ['Borehole', 'Site', 'Campaign', 'Status', 'Easting', 'Northing',
           'Elevation (m)', 'Datum', 'Zone', 'Height datum', 'Depth (m)',
           'Planned depth (m)', 'Start date', 'Completion date', 'Site ID',
           'Type', 'Purpose', '1Point versions', 'Sources', 'Checks']
NUMERIC = {'Easting', 'Northing', 'Elevation (m)', 'Depth (m)', 'Planned depth (m)', 'Zone'}
DATES = {'Start date', 'Completion date'}
HEADER_FIELDS = {'Easting':'Easting', 'Northing':'Northing', 'Elevation (m)':'Elevation',
                 'Datum':'GeodeticDatum', 'Zone':'UtmZone', 'Height datum':'HeightDatum',
                 'Depth (m)':'TotalDepth', 'Start date':'StartDate', 'Completion date':'CompleteDate',
                 'Site ID':'SiteId', 'Type':'BoreholeType', 'Purpose':'BoreholePurpose1'}


def identity(value):
    # Suffixes, punctuation and leading zeroes are significant. No fuzzy joins.
    return str(value or '').strip().upper()


def present(value):
    return value is not None and str(value).strip() != ''


def clean(column, value):
    if not present(value): return None
    if column in NUMERIC: return number(value)
    if column in DATES or 'date' in column.lower(): return day(value)
    return str(value).strip()


def first(fields, *keys):
    return next((fields[k] for k in keys if present(fields.get(k))), None)


def same_value(column, left, right):
    if column in {'Easting','Northing','Elevation (m)'}:
        return abs(left-right) <= 0.01 + 1e-8
    if isinstance(left,str) and isinstance(right,str): return left.casefold()==right.casefold()
    return left==right


def assemble_collars(headers, plans, registers, activities):
    """Pure reconciliation, independent of the selected logistical campaign."""
    sources = []
    campaign_sites = defaultdict(set)

    def add(kind, row, hole, site, fields, rank, reference):
        # Raw identifiers stay in provenance and the original export records.
        reference = {**reference, 'borehole':str(hole or '').strip(), 'site_id':fields.get('Site ID')}
        hole = identity(hole)
        if hole in ('', '-', 'N/A', 'NA', 'NONE', 'NULL'): return
        site = source_site(site) or ''
        cid = str(row.get('campaign_id') or '')
        if site and cid: campaign_sites[cid].add(site)
        sources.append(dict(kind=kind, hole=hole, site=site, campaign_id=cid,
                            campaign=row.get('campaign_name') or '', fields=fields,
                            rank=rank, reference=reference))

    for h in headers:
        f = h['fields']
        values = {c:clean(c, f.get(k)) for c,k in HEADER_FIELDS.items()}
        # Preserve every additional collar attribute in the same row, with the
        # original field name when no friendlier DrillOps label is defined.
        mapped=set(HEADER_FIELDS.values())|{'Project','Borehole','Borehole Version',
            'BoreholePurpose2','BoreholePurpose3','BoreholePurpose4'}
        values.update({c:v for c,v in f.items() if c not in mapped})
        values['Purpose'] = ' / '.join(dict.fromkeys(str(f[k]) for k in
            ('BoreholePurpose1','BoreholePurpose2','BoreholePurpose3','BoreholePurpose4') if present(f.get(k))))
        values['Status'] = 'Completed' if values['Completion date'] else 'Started' if values['Start date'] else None
        add('1Point', h, h['borehole'], h['site_name'], values, 10,
            dict(import_id=str(h['import_id']), source_row=h['source_row'],
                 source_project=h['source_project'], borehole=h['borehole'], version=h['version'], filename=h.get('filename',''),
                 corrected_columns=h.get('corrected_columns', []), fields=f))
    for b in plans:
        add('Plan', b, b['hole_id'], b.get('site_name') or source_site(b.get('project')),
            {'Easting':number(b.get('easting')), 'Northing':number(b.get('northing')),
             'Elevation (m)':number(b.get('rl')), 'Planned depth (m)':number(b.get('eoh_depth')),
             'Site ID':b.get('site_id'), 'Type':b.get('bh_type'), 'Purpose':b.get('purpose'),
             'Status':b.get('status')}, 40, dict(id=b['id'], contractor=b.get('contractor','')))
    for r in registers:
        f = r.get('fields') or {}
        values = {'Easting':first(f,'Easting'), 'Northing':first(f,'Northing'),
                  'Elevation (m)':first(f,'Surface RL','RL'),
                  'Depth (m)':first(f,'Total Depth','TD'), 'Start date':first(f,'Hitch/Spud'),
                  'Completion date':first(f,'Completion'), 'Site ID':r.get('site_id'),
                  'Type':first(f,'Hole Type'), 'Purpose':first(f,'Purpose'),
                  'Status':first(f,'Borehole Status')}
        # Register campaign_id is the workbook's upload destination. It does not
        # assign every historical hole in that workbook to the current campaign.
        add('Master register', {**r,'campaign_id':'','campaign_name':''}, r.get('hole_id'), source_site(r.get('project')), values, 20,
            dict(id=r['id'], sheet=r.get('sheet'), source_row=r.get('source_row'), filename=r.get('filename',''),
                 import_campaign=r.get('campaign_name','')))
    # Activity rows are aggregated below; no per-shift copies in the collar table.
    for a in activities:
        drilling, complete, _ = expectations(a)
        dt = eos_day(a.get('date'))
        add('EOS', a, a.get('hole_num'), source_site(a.get('project')) or source_site(a.get('site_name')),
            {'Start date':dt if drilling else None, 'Completion date':dt if complete else None,
             'Depth (m)':number(a.get('metres_to')) if drilling else None,
             'Status':'Completed' if complete else 'Started' if drilling else None}, 30,
            dict(id=a['id'], date=dt, filename=a.get('source_file',''), contractor=a.get('contractor','')))

    # Resolve only unique, explicit site evidence; a campaign never defines identity.
    known = defaultdict(set)
    for s in sources:
        if not s['site'] and len(campaign_sites[s['campaign_id']]) == 1:
            s['site'] = next(iter(campaign_sites[s['campaign_id']]))
        if s['site']: known[s['hole']].add(s['site'])
    for s in sources:
        if not s['site'] and len(known[s['hole']]) == 1: s['site'] = next(iter(known[s['hole']]))
    # Ironbark sheets sometimes put the drill-pad ID in the borehole column.
    # Normalize the agreed short form only after the mine is resolved, then use
    # a unique explicit pad -> borehole link. Real holes sharing a pad stay distinct.
    pad_holes = defaultdict(set)
    for s in sources:
        if s['site'] != 'Ironbark No.1': continue
        if present(s['fields'].get('Site ID')):
            s['fields']['Site ID'] = normalise_site_id(s['fields']['Site ID'],s['site'])
        if is_ironbark_site_id(s['hole'],s['site']):
            s['hole'] = normalise_site_id(s['hole'],s['site'])
            if not present(s['fields'].get('Site ID')): s['fields']['Site ID'] = s['hole']
        elif is_ironbark_site_id(s['fields'].get('Site ID'),s['site']):
            pad_holes[(s['site'],s['fields']['Site ID'])].add(s['hole'])
    for s in sources:
        if s['site'] != 'Ironbark No.1' or not is_ironbark_site_id(s['hole'],s['site']): continue
        matches = pad_holes[(s['site'],s['hole'])]
        if len(matches)==1:
            s['reference']['matched_by_site_id'] = s['hole']
            s['hole'] = next(iter(matches))
        elif len(matches)>1:
            s['ambiguous_site_id'] = True
    grouped = defaultdict(list)
    for s in sources: grouped[(s['site'],s['hole'])].append(s)
    output = []
    for (site,hole), items in sorted(grouped.items()):
        items.sort(key=lambda s:(s['rank'],str(s['reference'])))
        observations = defaultdict(list)
        for s in items:
            for column, raw in s['fields'].items():
                value = clean(column, raw)
                if value is None or value == '': continue
                # Corrected imported cells precede other representations.
                corrected = HEADER_FIELDS.get(column,column) in s['reference'].get('corrected_columns', [])
                observations[column].append(dict(value=value, source=s['kind'],
                    rank=0 if corrected else s['rank'], reference=s['reference']))
        fields = {'Borehole':hole, 'Site':site or 'Unassigned'}
        conflicts = {}
        chosen_sources = {}
        for column, values in observations.items():
            if column == 'Status': continue
            eos = [v for v in values if v['source']=='EOS']
            if eos:
                # Intermediate depths and shifts are progress, not contradictions.
                select = min if column=='Start date' else max
                best = select(eos, key=lambda v:v['value'])
                values = [v for v in values if v['source']!='EOS'] + [best]
            values.sort(key=lambda v:(v['rank'],str(v['reference'])))
            selected = values[0]
            fields[column] = selected['value']
            chosen_sources[column] = selected['source']
            different = []
            for v in values:
                # Less-deep EOS progress doesn't contradict a final collar depth.
                if column=='Depth (m)' and v['source']=='EOS' and v['value'] <= selected['value']: continue
                if not any(same_value(column,v['value'],d['value']) for d in different): different.append(v)
            if len(different)>1: conflicts[column] = [dict(value=v['value'],source=v['source']) for v in different]
        statuses = [str(v['value']).lower() for v in observations['Status']]
        fields['Status'] = ('Completed' if fields.get('Completion date') or any(v in ('completed','complete','drilled') for v in statuses)
            else 'Started' if fields.get('Start date') or any(v in ('started','in progress','drilling') for v in statuses)
            else next((v['value'] for v in observations['Status']), 'Recorded'))
        # A stale plan/cancellation label cannot erase actual drilling evidence.
        header_required = fields['Status'].strip().casefold() not in {'planned','cancelled','canceled'}
        campaigns = sorted({(s['campaign_id'],s['campaign']) for s in items if s['campaign_id']})
        fields['Campaign'] = '; '.join(name or cid for cid,name in campaigns) or 'Unassigned'
        versions = sorted({str(s['reference']['version']) for s in items if s['kind']=='1Point'})
        fields['1Point versions'] = ', '.join(versions)
        kinds = sorted({s['kind'] for s in items})
        fields['Sources'] = ' · '.join(kinds)
        checks = []
        if conflicts: checks.append(f'{len(conflicts)} field differences')
        if not site: checks.append('Site needs assignment')
        if len(campaigns)>1: checks.append('Multiple campaign labels')
        if '1Point' not in kinds and header_required: checks.append('No 1Point header imported')
        if any(s.get('ambiguous_site_id') for s in items): checks.append('Site ID links to multiple boreholes')
        if len(versions)>1: checks.append('Multiple 1Point versions')
        fields['Checks'] = '; '.join(checks)
        # Keep the detail response compact: EOS evidence is summarized by file.
        references = [dict(source=s['kind'],campaign=s['campaign'],**s['reference']) for s in items if s['kind']!='EOS']
        eos_files = defaultdict(list)
        for s in items:
            if s['kind']=='EOS': eos_files[(s['reference']['filename'],s['campaign'])].append(s['reference'])
        references += [dict(source='EOS',filename=name,campaign=campaign,activities=len(refs),
                            first_date=min((r['date'] for r in refs if r['date']),default=None),
                            last_date=max((r['date'] for r in refs if r['date']),default=None))
                       for (name,campaign),refs in sorted(eos_files.items())]
        has_header=any(s['kind']=='1Point' and s['reference']['source_row']>0 for s in items)
        if '1Point' in kinds and not has_header and header_required:
            checks.append('No populated 1Point header imported')
            fields['Checks']='; '.join(checks)
        output.append(dict(fields=fields, conflicts=conflicts, provenance=chosen_sources,
            sources=references, campaign_ids=[cid for cid,_ in campaigns], historical=historical_hole(hole),
            campaigns=[dict(id=cid,name=name or cid) for cid,name in campaigns],
            has_header=has_header,header_required=header_required,source_count=len(items)))
    return output


def read_collars(cur, workspace_id):
    # Remove selector filters only. The scoped role, workspace and read grants remain.
    cur.execute("SELECT set_config('app.business_project_id','',true), set_config('app.campaign_id','',true)")
    cur.execute("""SELECT h.*,i.site_name,i.filename FROM borehole_library_headers h
        JOIN borehole_library_imports i ON i.id=h.import_id AND i.workspace_id=h.workspace_id
        WHERE h.workspace_id=%s AND i.active AND i.status='published'""", (workspace_id,))
    headers = cur.fetchall()
    cur.execute("""SELECT c.* FROM borehole_library_cells c JOIN borehole_library_imports i ON i.id=c.import_id
        WHERE c.workspace_id=%s AND i.workspace_id=%s AND i.active AND i.status='published' AND c.sheet='Borehole Header'""", (workspace_id,workspace_id))
    edits = defaultdict(dict)
    for e in cur.fetchall(): edits[(str(e['import_id']),e['source_row'])][e['column_name']]=e['value']
    corrected = []
    for h in headers:
        changes=edits[(str(h['import_id']),h['source_row'])]
        corrected.append({**h,'fields':{**h['fields'],**changes},'corrected_columns':list(changes)})
    cur.execute("""SELECT b.*,c.name campaign_name FROM boreholes b LEFT JOIN business_campaigns c
        ON c.id=b.campaign_id AND c.workspace_id=b.workspace_id WHERE b.workspace_id=%s""", (workspace_id,))
    plans = cur.fetchall()
    cur.execute("""SELECT r.*,p.name project,c.name campaign_name,i.filename FROM project_register_records r
        JOIN projects p ON p.id=r.project_id AND p.workspace_id=r.workspace_id
        JOIN project_register_imports i ON i.id=r.import_id AND i.workspace_id=r.workspace_id
        LEFT JOIN business_campaigns c ON c.id=r.campaign_id AND c.workspace_id=r.workspace_id
        WHERE r.workspace_id=%s AND r.active AND r.kind='boreholes'""", (workspace_id,))
    registers = cur.fetchall()
    cur.execute("""SELECT a.id,a.hole_num,a.project,a.site_name,a.campaign_id,c.name campaign_name,
        a.date,a.code,a.notes,a.total_metres,a.metres_to,a.total_time,a.contractor,a.source_file
        FROM activities a LEFT JOIN business_campaigns c ON c.id=a.campaign_id AND c.workspace_id=a.workspace_id
        WHERE a.workspace_id=%s AND nullif(trim(a.hole_num),'') IS NOT NULL""", (workspace_id,))
    return assemble_collars(corrected,plans,registers,cur.fetchall())


def select_collars(rows, site='', campaign='', search='', exclude_historical=False, start='', end='', differences=False):
    if start or end:
        try:
            if start: date.fromisoformat(start)
            if end: date.fromisoformat(end)
            if start and end and start>end: raise ValueError()
        except ValueError: raise HTTPException(400,'Enter a valid drilling date range.')
    selected=[]
    for row in rows:
        f=row['fields']
        if site and f['Site'] != ('Unassigned' if site=='unassigned' else site): continue
        if campaign and not (not row['campaign_ids'] if campaign=='unassigned' else campaign in row['campaign_ids']): continue
        if exclude_historical and row['historical']: continue
        if differences and not f['Checks']: continue
        dt=f.get('Completion date') or f.get('Start date')
        if (start or end) and (not dt or start and dt<start or end and dt>end): continue
        if search and search.casefold() not in ' '.join(str(v) for v in f.values()).casefold(): continue
        selected.append(row)
    return selected


def create_borehole_collars_router(get_conn):
    router=APIRouter(prefix='/borehole-library',tags=['Master borehole collars'])

    @router.get('/collars')
    def collars(request:Request,response:Response,site:str='',campaign:str='',search:str=Query('',max_length=200),
                exclude_historical:bool=False,start:str='',end:str='',differences:bool=False,
                sort:str='Borehole',direction:str='asc',offset:int=Query(0,ge=0),limit:int=Query(100,ge=1,le=200),export:bool=False):
        scope=current_business_scope.get()
        if scope is None: raise HTTPException(403,'Workspace access required.')
        if direction not in ('asc','desc'): raise HTTPException(400,'Invalid collar sort.')
        response.headers['Cache-Control']='no-store'
        with get_conn() as conn:
            with conn.cursor() as cur: all_rows=read_collars(cur,scope.workspace_id)
        columns=COLUMNS+sorted({c for r in all_rows for c in r['fields'] if c not in COLUMNS})
        if sort not in columns: raise HTTPException(400,'Invalid collar sort.')
        rows=select_collars(all_rows,site,campaign,search,exclude_historical,start,end,differences)
        def order(row):
            value=row['fields'].get(sort)
            return (value if sort in NUMERIC else str(value or '').casefold(),row['fields']['Site'],row['fields']['Borehole'])
        nonempty=[r for r in rows if present(r['fields'].get(sort))]
        rows=sorted(nonempty,key=order,reverse=direction=='desc')+[r for r in rows if not present(r['fields'].get(sort))]
        if export:
            output=io.BytesIO()
            write_workbook(output,{'Collars':columns},[dict(sheet='Collars',fields=r['fields']) for r in rows],['Collars'])
            return download(output,'DrillOps - Borehole collars.xlsx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',len(rows))
        campaigns={c['id']:c['name'] for r in all_rows for c in r['campaigns']}
        return dict(columns=columns,default_columns=COLUMNS, rows=rows[offset:offset+limit], total=len(rows),
            summary=dict(holes=len(all_rows),source_rows=sum(r['source_count'] for r in all_rows),
                         historical=sum(r['historical'] for r in all_rows),
                         differences=sum(bool(r['conflicts']) for r in rows),
                         without_header=sum(r['header_required'] and not r['has_header'] for r in rows)),
            campaigns=[dict(id=k,name=v) for k,v in sorted(campaigns.items(),key=lambda p:p[1])])
    return router
