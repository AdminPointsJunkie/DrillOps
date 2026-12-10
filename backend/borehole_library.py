"""Scoped, staged drillhole library imports and paginated single-hole reads."""
from contextvars import copy_context
from hashlib import sha256
from pathlib import Path
from tempfile import NamedTemporaryFile
from uuid import UUID, uuid4
import logging
from fastapi import APIRouter, BackgroundTasks, File, Form, HTTPException, Query, Request, UploadFile
from psycopg2.extras import Json, execute_values
from starlette.concurrency import run_in_threadpool
from audit import record_audit_event
from business_platform import current_business_scope
from project_sites import validate_site
from borehole_library_parser import MAX_BYTES, SHEETS, read_workbook
from borehole_dates import normalise_date_fields

log = logging.getLogger(__name__)


def library_scope(cur, request, write=False, project_id=None, site=None):
    scope = current_business_scope.get()
    if scope is None:
        raise HTTPException(403, 'Workspace access required.')
    project = project_id or scope.project_id
    if write and not project and site:
        # Retain the site's storage/access owner without imposing a browsing filter.
        cur.execute('''SELECT DISTINCT business_project_id::text AS id FROM borehole_library_imports
            WHERE workspace_id=%s AND site_name=%s AND active''', (scope.workspace_id,site))
        owners=cur.fetchall()
        if len(owners)==1: project=owners[0]['id']
        elif len(owners)>1: raise HTTPException(409, 'This site has multiple library owners. Resolve the duplicate libraries before importing.')
        else:
            cur.execute('''SELECT id::text,name FROM business_projects WHERE workspace_id=%s
                AND business_private.library_allowed(workspace_id,id,true)''', (scope.workspace_id,))
            available=cur.fetchall()
            preferred=[p for p in available if p['name'].casefold()=='exploration']
            if len(available)==1: project=available[0]['id']
            elif len(preferred)==1: project=preferred[0]['id']
    if write and not project:
        raise HTTPException(409, 'No writable site library destination is available in this company.')
    if project:
        cur.execute('SELECT business_private.library_allowed(%s::uuid,%s::uuid,%s) AS allowed', (scope.workspace_id,project,write))
        if not cur.fetchone()['allowed']:
            raise HTTPException(403, 'Site library access denied.')
    return scope.workspace_id, project, None


def stage_workbook(get_conn, job, path):
    iid, scope = job['id'], tuple(job[k] for k in ('workspace_id','business_project_id','campaign_id'))
    def emit(sheet, batch):
        with get_conn() as conn:
            with conn.cursor() as cur:
                if sheet in ('Borehole Header','_missing_headers'):
                    values = [(iid,*scope,*key,row,Json(fields)) for key,row,fields,start,end in batch]
                    execute_values(cur, 'INSERT INTO borehole_library_headers(import_id,workspace_id,business_project_id,campaign_id,source_project,borehole,version,source_row,fields) VALUES %s', values, page_size=1000)
                else:
                    values = [(iid,*scope,*key,sheet,row,start,end,Json(fields)) for key,row,fields,start,end in batch]
                    execute_values(cur, 'INSERT INTO borehole_library_records(import_id,workspace_id,business_project_id,campaign_id,source_project,borehole,version,sheet,source_row,from_depth,to_depth,fields) VALUES %s', values, page_size=1000)
    def progress(sheet, count):
        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute('UPDATE borehole_library_imports SET progress=%s,updated_at=now() WHERE id=%s', (f'{sheet}: {count:,} source rows read',iid))
    try:
        summary = read_workbook(path, emit, progress)
        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute("UPDATE borehole_library_imports SET status='ready',summary=%s,progress='Validation complete',updated_at=now() WHERE id=%s", (Json(summary),iid))
    except Exception as exc:
        log.exception('Borehole library import failed: %s',iid)
        error = str(exc) if isinstance(exc,ValueError) else 'Import interrupted or could not be saved. Please upload the workbook again.'
        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute("UPDATE borehole_library_imports SET status='failed',error=%s,updated_at=now() WHERE id=%s", (error,iid))
                cur.execute('DELETE FROM borehole_library_records WHERE import_id=%s',(iid,))
                cur.execute('DELETE FROM borehole_library_headers WHERE import_id=%s',(iid,))
    finally:
        Path(path).unlink(missing_ok=True)


def create_borehole_library_router(get_conn):
    router = APIRouter(prefix='/borehole-library', tags=['Borehole library'])

    @router.get('/libraries')
    def libraries(request:Request):
        with get_conn() as conn:
            with conn.cursor() as cur:
                library_scope(cur,request)
                cur.execute('SELECT id,site_name,filename,summary FROM borehole_library_imports WHERE active ORDER BY site_name')
                return cur.fetchall()

    @router.post('/imports')
    async def upload(request:Request, background:BackgroundTasks, site:str=Form(...), file:UploadFile=File(...)):
        # Authorize before accepting or parsing workbook contents.
        with get_conn() as conn:
            with conn.cursor() as cur:
                site = validate_site(site)
                if not site: raise HTTPException(400, 'Choose a site for the library.')
                scope = library_scope(cur,request,True,site=site)
        suffix = Path(file.filename or '').suffix.lower()
        if suffix not in ('.xlsx', '.zip'):
            raise HTTPException(400,'Choose an .xlsx drillhole export or a ZIP of 1Point CSV files.')
        path = None
        try:
            digest, size = sha256(), 0
            with NamedTemporaryFile(suffix=suffix,delete=False) as temp:
                path = temp.name
                while chunk := await file.read(1024*1024):
                    size += len(chunk)
                    if size > MAX_BYTES:
                        raise HTTPException(413,'Workbook must be smaller than 60 MB.')
                    digest.update(chunk)
                    await run_in_threadpool(temp.write,chunk)
            with get_conn() as conn:
                with conn.cursor() as cur:
                    cur.execute('SELECT pg_advisory_xact_lock(hashtext(%s))', (str(scope[0])+site,))
                    # Reuse validated snapshots and idempotently handle repeat uploads.
                    cur.execute("SELECT * FROM borehole_library_imports WHERE workspace_id=%s AND site_name=%s AND sha256=%s AND (status IN ('ready','published') OR (status='processing' AND updated_at>now()-interval '30 minutes')) ORDER BY created_at DESC LIMIT 1", (scope[0],site,digest.hexdigest()))
                    existing = cur.fetchone()
                    if existing:
                        return existing
                    cur.execute("SELECT 1 FROM borehole_library_imports WHERE workspace_id=%s AND site_name=%s AND status='processing' AND updated_at>now()-interval '30 minutes'", (scope[0],site))
                    if cur.fetchone():
                        raise HTTPException(409,'Another workbook is being validated for this site. Wait for it to finish.')
                    cur.execute("INSERT INTO borehole_library_imports(id,site_name,workspace_id,business_project_id,campaign_id,filename,sha256,status) VALUES (%s,%s,%s,%s,%s,%s,%s,'processing') RETURNING *", (str(uuid4()),site,*scope,Path(file.filename).name,digest.hexdigest()))
                    job = dict(cur.fetchone())
            context = copy_context()
            background.add_task(context.run,stage_workbook,get_conn,job,path)
            path = None
            return job
        finally:
            if path:
                Path(path).unlink(missing_ok=True)

    @router.get('/imports')
    def history(request:Request, site:str=''):
        with get_conn() as conn:
            with conn.cursor() as cur:
                library_scope(cur,request)
                if site:validate_site(site)
                cur.execute("SELECT * FROM borehole_library_imports WHERE (%s='' OR site_name=%s) ORDER BY created_at DESC LIMIT 20",(site,site))
                return cur.fetchall()

    @router.get('/imports/{import_id}')
    def status(request:Request, import_id:UUID):
        with get_conn() as conn:
            with conn.cursor() as cur:
                library_scope(cur,request)
                cur.execute("SELECT *, (status='processing' AND updated_at<now()-interval '30 minutes') AS interrupted FROM borehole_library_imports WHERE id=%s",(str(import_id),))
                result=cur.fetchone()
                if not result: raise HTTPException(404,'Import not found.')
                return result

    @router.post('/imports/{import_id}/merge')
    @router.post('/imports/{import_id}/publish')
    def publish(request:Request, import_id:UUID):
        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute('SELECT * FROM borehole_library_imports WHERE id=%s',(str(import_id),))
                job=cur.fetchone()
                if not job: raise HTTPException(404,'Import not found.')
                library_scope(cur,request,True,job['business_project_id'])
                cur.execute('SELECT pg_advisory_xact_lock(hashtext(%s))',(str(job['workspace_id'])+job['site_name'],))
                cur.execute('SELECT * FROM borehole_library_imports WHERE id=%s FOR UPDATE',(str(import_id),))
                job=cur.fetchone()
                if job['active'] or job['summary'].get('merge'): return job
                if job['status'] not in ('ready','published'): raise HTTPException(409,'Wait for successful validation before publishing.')
                cur.execute("""SELECT * FROM borehole_library_imports WHERE workspace_id=%s AND site_name=%s
                    AND active FOR UPDATE""",(job['workspace_id'],job['site_name']))
                active=cur.fetchone()
                if active:
                    if job['status'] != 'ready' or active['business_project_id'] != job['business_project_id']:
                        raise HTTPException(409,'Choose a validated export for the current site library.')
                    cur.execute(Path(__file__).with_name('borehole_merge.sql').read_text(encoding='utf-8-sig'),
                                dict(active=str(active['id']),incoming=str(import_id)))
                    report=dict(cur.fetchone())
                    summary=dict(active['summary'])
                    for sheet,cols in job['summary']['columns'].items():
                        summary['columns'][sheet]=list(dict.fromkeys([*summary['columns'].get(sheet,[]),*cols]))
                    summary['sheet_order']=list(dict.fromkeys([*summary['sheet_order'],*job['summary']['sheet_order']]))
                    cur.execute("SELECT count(*) boreholes,count(*) FILTER (WHERE source_row>0) source_headers,array_agg(DISTINCT source_project) source_projects FROM borehole_library_headers WHERE import_id=%s",(active['id'],))
                    summary.update(cur.fetchone())
                    cur.execute("SELECT sheet,count(*) n FROM borehole_library_records WHERE import_id=%s GROUP BY sheet",(active['id'],))
                    counts={r['sheet']:r['n'] for r in cur.fetchall()}
                    counts['Borehole Header']=summary['source_headers']
                    summary.update(counts={s:counts.get(s,0) for s in summary['sheet_order']},
                                   records=sum(counts.values()),missing_headers=summary['boreholes']-summary['source_headers'])
                    cur.execute('UPDATE borehole_library_imports SET summary=%s,updated_at=now() WHERE id=%s',(Json(summary),active['id']))
                    job['summary']['merge']={**report,'library_id':str(active['id'])}
                    cur.execute("""UPDATE borehole_library_imports SET status='published',summary=%s,
                        progress='Merged into site library',updated_at=now() WHERE id=%s RETURNING *""",(Json(job['summary']),str(import_id)))
                else:
                    cur.execute("UPDATE borehole_library_imports SET active=true,status='published',updated_at=now() WHERE id=%s RETURNING *",(str(import_id),))
                result=cur.fetchone()
                record_audit_event(cur,action='import',entity_type='borehole_library',entity_key=str(import_id),details={'site':job['site_name'],'summary':job['summary']})
                return result

    @router.get('/holes')
    def holes(request:Request, site:str=Query('',max_length=100), search:str=Query('',max_length=100), offset:int=Query(0,ge=0), limit:int=Query(50,ge=1,le=200)):
        with get_conn() as conn:
            with conn.cursor() as cur:
                library_scope(cur,request)
                if site and site!='unassigned':validate_site(site)
                cur.execute("SELECT id,site_name,filename,summary FROM borehole_library_imports WHERE active AND (%s='' OR site_name=%s)",(site,site))
                imports=cur.fetchall()
                if not imports:return dict(import_info=None,rows=[],total=0)
                active=imports[0] if len(imports)==1 else dict(filename=str(len(imports))+' site libraries')
                pattern='%'+search.replace('!','!!').replace('%','!%').replace('_','!_')+'%'
                where="h.import_id=ANY(%s::uuid[]) AND (h.borehole ILIKE %s ESCAPE '!' OR h.source_project ILIKE %s ESCAPE '!')"
                args=([str(i['id']) for i in imports],pattern,pattern)
                cur.execute('SELECT count(*) AS n FROM borehole_library_headers h WHERE '+where,args)
                total=cur.fetchone()['n']
                cur.execute('SELECT h.*,i.site_name FROM borehole_library_headers h JOIN borehole_library_imports i ON i.id=h.import_id WHERE '+where+' ORDER BY h.borehole,h.source_project,h.version,h.import_id LIMIT %s OFFSET %s',(*args,limit,offset))
                return dict(import_info=active,rows=[{**r,'fields':normalise_date_fields(r['fields'])} for r in cur.fetchall()],total=total)

    @router.get('/details')
    def details(request:Request,import_id:UUID,source_project:str,borehole:str,version:str,sheet:str='Borehole Header',offset:int=Query(0,ge=0),limit:int=Query(100,ge=1,le=200)):
        if sheet not in SHEETS:raise HTTPException(400,'Unknown detail category.')
        with get_conn() as conn:
            with conn.cursor() as cur:
                library_scope(cur,request)
                cur.execute("SELECT summary,site_name,filename FROM borehole_library_imports WHERE id=%s AND status='published'",(str(import_id),))
                job=cur.fetchone()
                if not job:raise HTTPException(404,'Published import not found.')
                args=(str(import_id),source_project,borehole,version)
                where='import_id=%s AND source_project=%s AND borehole=%s AND version=%s'
                cur.execute('SELECT * FROM borehole_library_headers WHERE '+where,args)
                header=cur.fetchone()
                if not header:raise HTTPException(404,'Borehole not found.')
                cur.execute('SELECT sheet,count(*) AS n FROM borehole_library_records WHERE '+where+' GROUP BY sheet',args)
                counts={r['sheet']:r['n'] for r in cur.fetchall()}
                counts['Borehole Header']=int(header['source_row']>0)
                if sheet=='Borehole Header':rows=[header] if header['source_row'] else []
                else:
                    cur.execute('SELECT source_row,fields,from_depth,to_depth FROM borehole_library_records WHERE '+where+' AND sheet=%s ORDER BY source_row LIMIT %s OFFSET %s',(*args,sheet,limit,offset))
                    rows=cur.fetchall()
                header={**header,'fields':normalise_date_fields(header['fields'])}
                rows=[{**r,'fields':normalise_date_fields(r['fields'])} for r in rows]
                return dict(header=header,site_name=job['site_name'],filename=job['filename'],counts=counts,columns=job['summary'].get('columns',{}).get(sheet,[]),rows=rows,total=counts.get(sheet,0))
    return router
