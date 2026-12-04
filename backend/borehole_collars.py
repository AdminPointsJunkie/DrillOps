"""One collar per workspace/site/hole, assembled from the existing source records.

Campaigns and import versions are attributes, never part of collar identity.
Source rows remain intact for editing, audit and the original 1Point export.
"""
from collections import defaultdict
from datetime import date
from hashlib import sha256
import io
import json
import re

from fastapi import APIRouter, HTTPException, Query, Request, Response
from business_platform import current_business_scope
from borehole_export import write_workbook, download
from project_sites import source_site, normalise_site_id, is_ironbark_site_id
from project_register_parser import number, day
from qaqc_eos_audit import eos_day, expectations
from qaqc_site_audit import historical_hole
from pydantic import BaseModel, Field
from psycopg2.extras import Json
from borehole_grid import CellEdit, save_cell, converted
from audit import record_audit_event
from qaqc_trackers import TRACKER_FIELDS, STATUS_FIELDS, tracker_value

COLUMNS = ['Borehole', 'Hole category', 'Site', 'Campaign', 'Status', 'Easting', 'Northing',
           'Elevation (m)', 'Datum', 'Zone', 'Height datum', 'Depth (m)',
           'Planned depth (m)', 'Start date', 'Completion date', 'Site ID',
           'Type', 'Purpose', *TRACKER_FIELDS, '1Point versions', 'Sources', 'Checks']
NUMERIC = {'Easting', 'Northing', 'Elevation (m)', 'Depth (m)', 'Planned depth (m)', 'Zone'}
DATES = {'Start date', 'Completion date'}
HEADER_FIELDS = {'Easting':'Easting', 'Northing':'Northing', 'Elevation (m)':'Elevation',
                 'Datum':'GeodeticDatum', 'Zone':'UtmZone', 'Height datum':'HeightDatum',
                 'Depth (m)':'TotalDepth', 'Start date':'StartDate', 'Completion date':'CompleteDate',
                 'Site ID':'SiteId', 'Type':'BoreholeType', 'Purpose':'BoreholePurpose1'}
READONLY = {'Borehole','Site','Campaign','Status','1Point versions','Sources','Checks','Project','Borehole Version','__removed__'}
CATEGORIES = ('Exploration','Gas Riser','SIS','Service Hole','Other')


class CollarEdit(BaseModel):
    site: str = Field(min_length=1,max_length=100)
    borehole: str = Field(min_length=1,max_length=200)
    column: str = Field(min_length=1,max_length=100)
    value: str | int | float | bool | None
    expected_token: str = Field(min_length=64,max_length=64)


class CollarRemoval(BaseModel):
    site: str = Field(min_length=1,max_length=100)
    borehole: str = Field(min_length=1,max_length=200)
    removed: bool
    expected_token: str = Field(min_length=64,max_length=64)


def identity(value):
    # Suffixes, punctuation and leading zeroes are significant. No fuzzy joins.
    return str(value or '').strip().upper()


def present(value):
    return value is not None and str(value).strip() != ''


def clean(column, value):
    if not present(value): return None
    if column in STATUS_FIELDS: return tracker_value(value)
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


def hole_category(hole, items):
    text=' '.join(str(s['fields'].get(c) or '') for s in items for c in ('Type','Purpose'))
    if re.search(r'\bSIS(?:\d|\b)|surface[ -]*to[ -]*in[ -]*seam',hole+' '+text,re.I): return 'SIS'
    if re.match(r'^(?:(?:IB|CD)[ -]?)?GR[ -]?\d',hole) or re.search(r'\briser\b',text,re.I): return 'Gas Riser'
    if re.match(r'^(?:IB|CD)?-?SV\d',hole) or re.search(r'tube bundle|compressed air|emulsion|rocsil|inertisation|raw water|fibre optic|consolidation|high voltage',text,re.I):
        return 'Service Hole'
    if re.match(r'^(IB|CD|EF)[ -]?\d',hole) or re.search(r'\b(core|cored|chip|PC|FC|OC|exploration)\b',text,re.I): return 'Exploration'
    return 'Other'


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
                            project_id=str(row.get('business_project_id') or ''),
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
                 corrected_columns=h.get('corrected_columns', []), revisions=h.get('revisions',{}), fields=f))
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
        values.update({column:f.get(source_field) for column,source_field in TRACKER_FIELDS.items()})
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
        fields = {'Borehole':hole, 'Site':site or 'Unassigned', 'Hole category':hole_category(hole,items)}
        conflicts, source_values = {}, {}
        chosen_sources = {}
        chosen_sources['Hole category']='Hole name, type and purpose'
        for column, values in observations.items():
            if column == 'Status': continue
            eos = [v for v in values if v['source']=='EOS']
            if eos:
                # Intermediate depths and shifts are progress, not contradictions.
                select = min if column=='Start date' else max
                best = select(eos, key=lambda v:v['value'])
                values = [v for v in values if v['source']!='EOS'] + [best]
            values.sort(key=lambda v:(v['rank'],str(v['reference'])))
            source_values[column]=[dict(value=v['value'],source=v['source']) for v in values]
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
            _values=source_values, _project_ids=sorted({s['project_id'] for s in items if s['project_id']}),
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
    edits, revisions = defaultdict(dict), defaultdict(dict)
    for e in cur.fetchall():
        edits[(str(e['import_id']),e['source_row'])][e['column_name']]=e['value']
        revisions[(str(e['import_id']),e['source_row'])][e['column_name']]=e['revision']
    corrected = []
    for h in headers:
        changes=edits[(str(h['import_id']),h['source_row'])]
        corrected.append({**h,'fields':{**h['fields'],**changes},'corrected_columns':list(changes),
                          'revisions':revisions[(str(h['import_id']),h['source_row'])]})
    cur.execute("""SELECT b.*,c.name campaign_name FROM boreholes b LEFT JOIN business_campaigns c
        ON c.id=b.campaign_id AND c.workspace_id=b.workspace_id WHERE b.workspace_id=%s""", (workspace_id,))
    plans = cur.fetchall()
    cur.execute("""SELECT r.*,p.name project,c.name campaign_name,i.filename FROM project_register_records r
        JOIN projects p ON p.id=r.project_id AND p.workspace_id=r.workspace_id
        JOIN project_register_imports i ON i.id=r.import_id AND i.workspace_id=r.workspace_id
        LEFT JOIN business_campaigns c ON c.id=r.campaign_id AND c.workspace_id=r.workspace_id
        WHERE r.workspace_id=%s AND r.active AND r.kind='boreholes'""", (workspace_id,))
    registers = cur.fetchall()
    cur.execute("""SELECT a.id,a.hole_num,a.project,a.site_name,a.business_project_id,a.campaign_id,c.name campaign_name,
        a.date,a.code,a.notes,a.total_metres,a.metres_to,a.total_time,a.contractor,a.source_file
        FROM activities a LEFT JOIN business_campaigns c ON c.id=a.campaign_id AND c.workspace_id=a.workspace_id
        WHERE a.workspace_id=%s AND nullif(trim(a.hole_num),'') IS NOT NULL""", (workspace_id,))
    rows=assemble_collars(corrected,plans,registers,cur.fetchall())
    cur.execute('SELECT * FROM borehole_collar_cells WHERE workspace_id=%s',(workspace_id,))
    return apply_collar_cells(rows,cur.fetchall())


def apply_collar_cells(rows, cells):
    saved=defaultdict(dict)
    for cell in cells: saved[(cell['site_name'],cell['borehole'])][cell['column_name']]=cell
    scope=current_business_scope.get()
    for row in rows:
        f=row['fields']; changes=saved[(f['Site'],f['Borehole'])]
        row['saved_columns']={}
        for column,cell in changes.items():
            if column in READONLY: continue
            value=cell['value']
            f[column]=value;row['provenance'][column]='DrillOps edit'
            row['saved_columns'][column]=dict(value=value,revision=cell['revision'],updated_at=cell.get('updated_at'))
            # An edit resolves only the values the editor reviewed. A new source
            # disagreement is surfaced again, including a later dataset edit.
            unseen=[v for v in row['_values'].get(column,[]) if
                    not (value is not None and same_value(column,v['value'],value)) and
                    not any(v['source']==old['source'] and same_value(column,v['value'],old['value']) for old in cell['basis'])]
            if unseen: row['conflicts'][column]=[dict(value=value,source='DrillOps edit')]+unseen
            else: row['conflicts'].pop(column,None)
        if f.get('Completion date'): f['Status']='Completed'
        elif f.get('Start date') and f['Status'] not in ('Completed','Complete'): f['Status']='Started'
        row['header_required']=f['Status'].strip().casefold() not in {'planned','cancelled','canceled'}
        checks=[c for c in f['Checks'].split('; ') if c and not re.fullmatch(r'\d+ field differences',c)
                and c not in ('No 1Point header imported','No populated 1Point header imported')]
        if row['conflicts']: checks.insert(0,f"{len(row['conflicts'])} field differences")
        if row['header_required'] and not row['has_header']:
            checks.append('No populated 1Point header imported' if any(s['source']=='1Point' for s in row['sources']) else 'No 1Point header imported')
        f['Checks']='; '.join(checks)
        projects=row['_project_ids']
        writable=bool(projects and scope and (getattr(scope,'admin',False) or all(p in getattr(scope,'write_projects',()) for p in projects)))
        row['writable']=writable
        removed=changes.get('__removed__',{})
        row['removed']=removed.get('value') is True
        row['row_token']=sha256(json.dumps([f['Site'],f['Borehole'],projects,removed.get('revision',0)]).encode()).hexdigest()
        candidates=(set(HEADER_FIELDS)|set(TRACKER_FIELDS)|{'Planned depth (m)'}|set(f))-READONLY
        row['editable_columns']=sorted(candidates) if writable else []
        row['cell_tokens']={}
        for column in candidates:
            basis=sorted({json.dumps(v,sort_keys=True,default=str) for v in row['_values'].get(column,[])})
            state=[basis,f.get(column),row['saved_columns'].get(column),projects]
            row['cell_tokens'][column]=sha256(json.dumps(state,sort_keys=True,default=str).encode()).hexdigest()
    return rows


def public_collar(row):
    return {k:v for k,v in row.items() if not k.startswith('_')}


def save_collar(cur, request, body, workspace_id):
    if body.column in READONLY: raise HTTPException(400,'Identity, campaign links and calculated columns are read-only.')
    cur.execute('SELECT pg_advisory_xact_lock(hashtext(%s))',(str(workspace_id)+body.site+identity(body.borehole),))
    row=next((r for r in read_collars(cur,workspace_id) if r['fields']['Site']==body.site and r['fields']['Borehole']==identity(body.borehole)),None)
    if not row: raise HTTPException(404,'Borehole unavailable in this workspace.')
    if row['removed']: raise HTTPException(409,'Restore this row before editing its collar values.')
    if body.column not in row['editable_columns']: raise HTTPException(403,'You do not have permission to edit this collar field.')
    if row['cell_tokens'].get(body.column)!=body.expected_token: raise HTTPException(409,'This cell or its source values changed. Refresh and review them before saving again.')
    raw_column=HEADER_FIELDS.get(body.column,body.column)
    if body.column=='Hole category' and body.value not in CATEGORIES: raise HTTPException(400,'Choose a listed hole category.')
    if body.column in STATUS_FIELDS and body.value not in (None,'','Yes','No','Not applicable'):
        raise HTTPException(400,'Choose Yes, No, Not applicable, or leave the cell blank.')
    value=converted(body.value,None,'') if body.column in TRACKER_FIELDS else converted(body.value,row['fields'].get(body.column),raw_column)
    if body.column in NUMERIC and value is not None:
        value=converted(value,0,'TotalDepth')
        if body.column in ('Depth (m)','Planned depth (m)') and value<0: raise HTTPException(400,'Depth cannot be negative.')
        if body.column=='Zone' and (int(value)!=value or not 1<=value<=60): raise HTTPException(400,'Zone must be a whole number from 1 to 60.')
    value=clean(body.column,value)
    if body.column=='Site ID' and value: value=normalise_site_id(value,body.site)
    if body.column=='Purpose' and value and len(value.split('/'))>4: raise HTTPException(400,'Enter up to four purpose codes separated by /.')
    # Keep existing 1Point grid, QA/QC and exports in step in this transaction.
    targets=sorted((s for s in row['sources'] if s['source']=='1Point' and s['source_row']>0),key=lambda s:(s['import_id'],s['source_row']))
    for target in targets:
        patch={raw_column:value}
        if body.column=='Purpose':
            codes=[v.strip() for v in str(value or '').split('/') if v.strip()]
            patch={'BoreholePurpose'+str(i+1):codes[i] if i<len(codes) else None for i in range(4)}
        for column,cell_value in patch.items():
            if column not in target['fields']: continue
            save_cell(cur,request,CellEdit(import_id=target['import_id'],sheet='Borehole Header',source_row=target['source_row'],
                      column=column,value=cell_value,expected_revision=target['revisions'].get(column,0)))
    revision=row['saved_columns'].get(body.column,{}).get('revision',0)+1
    basis=row['_values'].get(body.column,[])
    cur.execute('''INSERT INTO borehole_collar_cells(workspace_id,business_project_id,site_name,borehole,column_name,value,basis,revision)
        VALUES(%s,%s,%s,%s,%s,%s,%s,%s) ON CONFLICT(workspace_id,site_name,borehole,column_name)
        DO UPDATE SET value=excluded.value,basis=excluded.basis,revision=excluded.revision,updated_at=now()''',
        (workspace_id,row['_project_ids'][0],body.site,identity(body.borehole),body.column,Json(value),Json(basis),revision))
    record_audit_event(cur,action='update',entity_type='borehole_collar_cell',entity_key=body.site+'/'+identity(body.borehole),
                       details=dict(column=body.column,before=row['fields'].get(body.column),after=value,reviewed=basis,revision=revision))
    return dict(value=value,revision=revision)


def select_collars(rows, site='', campaign='', search='', exclude_historical=False, start='', end='', differences=False, removed=False, category=''):
    if category and category not in (*CATEGORIES,'without-sis'): raise HTTPException(400,'Choose a listed hole category.')
    if start or end:
        try:
            if start: date.fromisoformat(start)
            if end: date.fromisoformat(end)
            if start and end and start>end: raise ValueError()
        except ValueError: raise HTTPException(400,'Enter a valid drilling date range.')
    selected=[]
    for row in rows:
        f=row['fields']
        if bool(row.get('removed'))!=removed: continue
        if category=='without-sis' and f['Hole category']=='SIS': continue
        if category and category!='without-sis' and f['Hole category']!=category: continue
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

    @router.patch('/collars/row')
    def remove_collar(request:Request,body:CollarRemoval):
        scope=current_business_scope.get()
        if scope is None: raise HTTPException(403,'Workspace access required.')
        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute('SELECT pg_advisory_xact_lock(hashtext(%s))',(str(scope.workspace_id)+body.site+identity(body.borehole),))
                row=next((r for r in read_collars(cur,scope.workspace_id) if r['fields']['Site']==body.site and r['fields']['Borehole']==identity(body.borehole)),None)
                if not row: raise HTTPException(404,'Borehole unavailable in this workspace.')
                if not row['writable']: raise HTTPException(403,'You do not have permission to remove or restore this row.')
                if row['row_token']!=body.expected_token: raise HTTPException(409,'This row changed. Refresh before removing or restoring it.')
                cur.execute('''INSERT INTO borehole_collar_cells(workspace_id,business_project_id,site_name,borehole,column_name,value,basis,revision)
                    VALUES(%s,%s,%s,%s,'__removed__',%s,'[]',1) ON CONFLICT(workspace_id,site_name,borehole,column_name)
                    DO UPDATE SET value=excluded.value,revision=borehole_collar_cells.revision+1,updated_at=now() RETURNING revision''',
                    (scope.workspace_id,row['_project_ids'][0],body.site,identity(body.borehole),Json(body.removed)))
                revision=cur.fetchone()['revision']
                record_audit_event(cur,action='update',entity_type='borehole_collar_row',entity_key=body.site+'/'+identity(body.borehole),
                                   details=dict(removed=body.removed,revision=revision))
                token=sha256(json.dumps([body.site,identity(body.borehole),row['_project_ids'],revision]).encode()).hexdigest()
                return dict(removed=body.removed,row_token=token)

    @router.patch('/collars/cell')
    def edit_collar(request:Request,body:CollarEdit):
        scope=current_business_scope.get()
        if scope is None: raise HTTPException(403,'Workspace access required.')
        with get_conn() as conn:
            with conn.cursor() as cur: return save_collar(cur,request,body,scope.workspace_id)

    @router.get('/collars')
    def collars(request:Request,response:Response,site:str='',campaign:str='',search:str=Query('',max_length=200),
                exclude_historical:bool=False,start:str='',end:str='',differences:bool=False,
                sort:str='Borehole',direction:str='asc',offset:int=Query(0,ge=0),limit:int=Query(100,ge=1,le=200),export:bool=False,removed:bool=False,category:str=''):
        scope=current_business_scope.get()
        if scope is None: raise HTTPException(403,'Workspace access required.')
        if direction not in ('asc','desc'): raise HTTPException(400,'Invalid collar sort.')
        response.headers['Cache-Control']='no-store'
        with get_conn() as conn:
            with conn.cursor() as cur: all_rows=read_collars(cur,scope.workspace_id)
        columns=COLUMNS+sorted({c for r in all_rows for c in r['fields'] if c not in COLUMNS})
        if sort not in columns: raise HTTPException(400,'Invalid collar sort.')
        rows=select_collars(all_rows,site,campaign,search,exclude_historical,start,end,differences,removed,category)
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
        return dict(columns=columns,default_columns=COLUMNS,categories=CATEGORIES,field_options={c:['','Yes','No','Not applicable'] for c in STATUS_FIELDS}, rows=[public_collar(r) for r in rows[offset:offset+limit]], total=len(rows),
            summary=dict(holes=sum(not r.get('removed') for r in all_rows),removed=sum(bool(r.get('removed')) for r in all_rows),source_rows=sum(r['source_count'] for r in all_rows),
                         historical=sum(r['historical'] for r in all_rows),
                         differences=sum(bool(r['conflicts']) for r in rows),
                         without_header=sum(r['header_required'] and not r['has_header'] for r in rows)),
            campaigns=[dict(id=k,name=v) for k,v in sorted(campaigns.items(),key=lambda p:p[1])])
    return router
