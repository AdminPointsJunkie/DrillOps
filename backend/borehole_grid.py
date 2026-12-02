"""Paged worksheet grid and audited cell corrections over immutable imports."""
import json
import math
from uuid import UUID
from typing import Any
from fastapi import APIRouter,HTTPException,Query,Request
from pydantic import BaseModel, Field
from psycopg2.extras import Json
from borehole_library import library_scope
from borehole_library_parser import SHEETS
from audit import record_audit_event
from borehole_dates import normalise_date

IDENTITY={'Project','Borehole','Borehole Version'}
NUMERIC={'FromDepth','ToDepth','SampFromDepth','SampToDepth','Easting','Northing','Elevation','TotalDepth','UtmZone','Inclination','Azimuth','HoleSize','CoreSize','RecovLength','DrillRunLen','RunNo','LithoPerc','SwLevel','TestMidDepth','DefectDepth'}

class CellEdit(BaseModel):
    import_id:UUID
    sheet:str
    source_row:int
    column:str
    value:Any=Field(default=None,description='Date columns are stored as dd/mm/yyyy; ISO inputs are converted.')
    expected_revision:int=0

class RangeEdit(BaseModel):
    cells:list[CellEdit]=Field(min_length=1,max_length=2000)

def converted(value,original,column):
    if value is None or value=='':return None
    if isinstance(value,(dict,list)):raise HTTPException(400,'Enter a single cell value.')
    if len(str(value))>10000:raise HTTPException(400,'Cell text is too long.')
    if 'date' in column.lower():
        try:return normalise_date(value)
        except (ValueError,TypeError):raise HTTPException(400,'Enter a valid date as dd/mm/yyyy (for example 02/12/2026).')
    if isinstance(original,bool):
        if str(value).lower() not in ('true','false'):raise HTTPException(400,'Enter true or false.')
        return str(value).lower()=='true'
    if column in NUMERIC or isinstance(original,(int,float)) and not isinstance(original,bool):
        try:n=float(value)
        except (TypeError,ValueError):raise HTTPException(400,'Enter a number or leave the cell empty.')
        if isinstance(value,bool) or not math.isfinite(n):raise HTTPException(400,'Enter a finite number.')
        return int(n) if n.is_integer() else n
    return str(value)

def load_edits(cur,import_id):
    cur.execute('SELECT sheet,source_row,column_name,value,revision FROM borehole_library_cells WHERE import_id=%s ORDER BY sheet,source_row,column_name',(str(import_id),))
    return cur.fetchall()

def overlay_edits(records,edits,sheet=None):
    patches={}
    for e in edits:patches.setdefault((e['sheet'],e['source_row']),{})[e['column_name']]=e['value']
    for r in records:
        yield {**r,'fields':{**r['fields'],**patches.get((sheet or r['sheet'],r['source_row']),{})}}

def grid_query(imports,sheet,columns,filters,search,sort,direction):
    if sheet not in SHEETS:raise HTTPException(400,'Unknown worksheet.')
    if direction not in ('asc','desc'):raise HTTPException(400,'Unknown sort direction.')
    if sort and sort not in columns:raise HTTPException(400,'Unknown sort column.')
    if not isinstance(filters,dict) or len(filters)>200:raise HTTPException(400,'Invalid column filters.')
    args=[sheet,imports,imports]
    table='borehole_library_headers' if sheet=='Borehole Header' else 'borehole_library_records'
    sheet_where=' AND r.source_row>0' if sheet=='Borehole Header' else ' AND r.sheet=%s'
    if sheet!='Borehole Header':args.append(sheet)
    sql=f"""WITH edits AS (SELECT import_id,source_row,jsonb_object_agg(column_name,value) patch,
        jsonb_object_agg(column_name,revision) revisions FROM borehole_library_cells
        WHERE sheet=%s AND import_id=ANY(%s::uuid[]) GROUP BY import_id,source_row), grid AS (
        SELECT r.import_id,r.source_row,r.source_project,r.borehole,r.version,
        r.fields||coalesce(e.patch,'{{}}'::jsonb) fields,coalesce(e.revisions,'{{}}'::jsonb) revisions
        FROM {table} r LEFT JOIN edits e ON e.import_id=r.import_id AND e.source_row=r.source_row
        WHERE r.import_id=ANY(%s::uuid[]){sheet_where}) """
    clauses=[]
    def pattern(v):return '%'+v.replace('!','!!').replace('%','!%').replace('_','!_')+'%'
    if search:
        clauses.append("EXISTS(SELECT 1 FROM jsonb_each_text(fields) v WHERE v.value ILIKE %s ESCAPE '!')");args.append(pattern(search))
    for column,value in filters.items():
        if isinstance(value,dict):
            if column not in columns or set(value)!={'equals'} or not isinstance(value['equals'],str) or len(value['equals'])>10000:raise HTTPException(400,'Invalid exact-value filter.')
            clauses.append("coalesce(fields->>%s,'')=%s");args.extend((column,value['equals']));continue
        if column not in columns or not isinstance(value,str) or len(value)>200:raise HTTPException(400,'Invalid column filter.')
        if not value:continue
        if value in ('[empty]','[not empty]'):
            clauses.append("nullif(fields->>%s,'') IS "+('NOT ' if value=='[not empty]' else '')+'NULL');args.append(column)
        else:
            clauses.append("fields->>%s ILIKE %s ESCAPE '!'");args.extend((column,pattern(value)))
    where=' WHERE '+' AND '.join(clauses) if clauses else ''
    # Values and JSON keys are parameters; only allowlisted direction enters SQL.
    order='source_project,borehole,version,source_row,import_id'
    order_args=[]
    if sort:
        order=f"CASE WHEN fields->>%s ~ '^-?[0-9]+([.][0-9]+)?$' THEN (fields->>%s)::numeric END {direction} NULLS LAST, lower(nullif(fields->>%s,'')) {direction} NULLS LAST,"+order
        order_args=[sort,sort,sort]
        if 'date' in sort.lower():
            order=f"CASE WHEN fields->>%s ~ '^[0-9]{{1,2}}/[0-9]{{1,2}}/[0-9]{{4}}$' THEN split_part(fields->>%s,'/',3)||'-'||lpad(split_part(fields->>%s,'/',2),2,'0')||'-'||lpad(split_part(fields->>%s,'/',1),2,'0') ELSE lower(nullif(fields->>%s,'')) END {direction} NULLS LAST,source_project,borehole,version,source_row,import_id"
            order_args=[sort]*5
    return sql,where,args,order,order_args

def create_borehole_grid_router(get_conn):
    router=APIRouter(prefix='/borehole-library',tags=['Borehole spreadsheet'])

    @router.get('/values')
    def values(request:Request,column:str,site:str='',sheet:str='Borehole Header',search:str=Query('',max_length=200)):
        with get_conn() as conn:
            with conn.cursor() as cur:
                library_scope(cur,request)
                cur.execute("SELECT id,summary FROM borehole_library_imports WHERE active AND status='published' AND (%s='' OR site_name=%s)",(site,site))
                jobs=cur.fetchall()
                columns=list(dict.fromkeys(c for j in jobs for c in j['summary'].get('columns',{}).get(sheet,[])))
                if column not in columns:raise HTTPException(400,'Unknown worksheet column.')
                sql,_,args,_,_=grid_query([str(j['id']) for j in jobs],sheet,columns,{},'','','asc')
                sql+=", choices AS (SELECT coalesce(fields->>%s,'') value,count(*) occurrences FROM grid GROUP BY 1) SELECT value,occurrences,count(*) OVER() total FROM choices WHERE value ILIKE %s ESCAPE '!' ORDER BY (lower(value)=lower(%s)) DESC,value LIMIT 200"
                pattern='%'+search.replace('!','!!').replace('%','!%').replace('_','!_')+'%'
                cur.execute(sql,(*args,column,pattern,search));found=cur.fetchall()
                return dict(values=[dict(value=r['value'],count=r['occurrences']) for r in found],total=found[0]['total'] if found else 0,source='existing_library_values')

    @router.get('/grid')
    def grid(request:Request,site:str='',sheet:str='Borehole Header',search:str=Query('',max_length=200),filters:str=Query('{}',max_length=50000),sort:str='',direction:str='asc',offset:int=Query(0,ge=0),limit:int=Query(100,ge=1,le=200)):
        try:filter_values=json.loads(filters)
        except ValueError:raise HTTPException(400,'Invalid column filters.')
        with get_conn() as conn:
            with conn.cursor() as cur:
                library_scope(cur,request)
                cur.execute("SELECT id,site_name,filename,summary,business_project_id FROM borehole_library_imports WHERE active AND status='published' AND (%s='' OR site_name=%s) ORDER BY site_name",(site,site))
                jobs=cur.fetchall()
                columns=list(dict.fromkeys(c for j in jobs for c in j['summary'].get('columns',{}).get(sheet,[])))
                ids=[str(j['id']) for j in jobs]
                sql,where,args,order,order_args=grid_query(ids,sheet,columns,filter_values,search,sort,direction)
                cur.execute(sql+'SELECT count(*) n FROM grid'+where,args);total=cur.fetchone()['n']
                cur.execute(sql+'SELECT * FROM grid'+where+' ORDER BY '+order+' LIMIT %s OFFSET %s',(*args,*order_args,limit,offset));rows=cur.fetchall()
                writable=[]
                for j in jobs:
                    cur.execute('SELECT business_private.library_allowed(%s::uuid,%s::uuid,true) allowed',(library_scope(cur,request)[0],j['business_project_id']))
                    if cur.fetchone()['allowed']:writable.append(str(j['id']))
                return dict(columns=columns,rows=rows,total=total,sheet=sheet,readonly_columns=sorted(IDENTITY),writable_imports=writable,
                    counts={s:sum(j['summary'].get('counts',{}).get(s,0) for j in jobs) for s in SHEETS})

    def save_cell(cur,request,body):
        if body.sheet not in SHEETS or body.source_row<1:raise HTTPException(400,'Invalid source cell.')
        if body.column in IDENTITY:raise HTTPException(400,'Borehole identity columns are read-only to preserve record links.')
        cur.execute("SELECT * FROM borehole_library_imports WHERE id=%s AND status='published'",(str(body.import_id),));job=cur.fetchone()
        if not job:raise HTTPException(404,'Library not found.')
        library_scope(cur,request,True,job['business_project_id'])
        if body.column not in job['summary'].get('columns',{}).get(body.sheet,[]):raise HTTPException(400,'Unknown column.')
        cur.execute('SELECT pg_advisory_xact_lock(hashtext(%s))',(str(body.import_id)+body.sheet+str(body.source_row),))
        table='borehole_library_headers' if body.sheet=='Borehole Header' else 'borehole_library_records'
        sql=f'SELECT fields FROM {table} WHERE import_id=%s AND source_row=%s'
        args=[str(body.import_id),body.source_row]
        if body.sheet!='Borehole Header':sql+=' AND sheet=%s';args.append(body.sheet)
        cur.execute(sql,args);row=cur.fetchone()
        if not row:raise HTTPException(404,'Source row not found.')
        original=row['fields'].get(body.column)
        cur.execute('SELECT value,revision FROM borehole_library_cells WHERE import_id=%s AND sheet=%s AND source_row=%s AND column_name=%s', (str(body.import_id),body.sheet,body.source_row,body.column));existing=cur.fetchone()
        revision=existing['revision'] if existing else 0
        if revision!=body.expected_revision:raise HTTPException(409,'This cell changed since you loaded it. Refresh before editing again.')
        value=converted(body.value,original,body.column);before=existing['value'] if existing else original
        cur.execute('''INSERT INTO borehole_library_cells(import_id,workspace_id,business_project_id,sheet,source_row,column_name,value,revision)
          VALUES(%s,%s,%s,%s,%s,%s,%s,%s) ON CONFLICT(import_id,sheet,source_row,column_name)
          DO UPDATE SET value=excluded.value,revision=excluded.revision,updated_at=now()''',
          (str(body.import_id),job['workspace_id'],job['business_project_id'],body.sheet,body.source_row,body.column,Json(value),revision+1))
        record_audit_event(cur,action='update',entity_type='borehole_library_cell',entity_key=str(body.import_id),details=dict(sheet=body.sheet,source_row=body.source_row,column=body.column,original=original,before=before,after=value,revision=revision+1))
        return dict(value=value,revision=revision+1)

    @router.patch('/cell')
    def edit(request:Request,body:CellEdit):
        with get_conn() as conn:
            with conn.cursor() as cur:
                return save_cell(cur,request,body)

    @router.patch('/cells')
    def edit_range(request:Request,body:RangeEdit):
        keys=[(str(c.import_id),c.sheet,c.source_row,c.column) for c in body.cells]
        if len(set(keys))!=len(keys):raise HTTPException(400,'The paste contains duplicate destination cells.')
        if len({c.sheet for c in body.cells})!=1:raise HTTPException(400,'Paste into one worksheet at a time.')
        if sum(len(str(c.value)) for c in body.cells)>1000000:raise HTTPException(400,'Paste is too large. Copy a smaller range.')
        # The connection context rolls back corrections AND audit entries on any failure.
        with get_conn() as conn:
            with conn.cursor() as cur:
                results=[None]*len(body.cells)
                # Stable row-lock order also prevents overlapping pastes deadlocking.
                for i in sorted(range(len(keys)),key=lambda i:keys[i]):
                    cell=body.cells[i]
                    try:results[i]=save_cell(cur,request,cell)
                    except HTTPException as exc:
                        raise HTTPException(exc.status_code,f'Nothing pasted. Row {cell.source_row}, {cell.column}: {exc.detail}') from exc
                return dict(cells=results,saved=len(results))
    return router
