"""Scoped read-only dashboard; the existing database role also enforces RLS."""
from uuid import UUID, uuid4
from fastapi import APIRouter, HTTPException, Request, Response
from business_platform import current_business_scope
from borehole_library import library_scope
from borehole_grid import load_edits, overlay_edits
from qaqc_dashboard import Report, library_report, campaign_report
from qaqc_site_audit import site_report, hole_key
from qaqc_eos_audit import eos_audit
from register_alignment import alignment
from project_sites import SITE_ALIASES
from borehole_categories import CATEGORIES
from cad_audit import refresh_visible_cad


def create_qaqc_dashboard_router(get_conn):
    router = APIRouter(prefix='/borehole-library/qaqc', tags=['QA/QC dashboard'])

    def scope():
        value = current_business_scope.get()
        if value is None: raise HTTPException(403, 'Workspace access required.')
        return value

    @router.get('/dashboard-sources')
    def sources(request: Request, response: Response):
        response.headers['Cache-Control'] = 'no-store'
        s = scope()
        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT id,site_name,filename FROM borehole_library_imports WHERE workspace_id=%s AND active AND status='published' ORDER BY site_name", (s.workspace_id,))
                libs = [dict(value='library:'+str(r['id']), label=r['site_name'], detail='Current DrillOps data') for r in cur.fetchall()]
        return libs

    @router.get('/dashboard')
    def dashboard(request: Request, response: Response, source: str, mode: str = 'latest', start: str = '', end: str = '', exclude_historical: bool = False, category: str = ''):
        response.headers['Cache-Control'] = 'no-store'
        s = scope()
        if mode not in ('latest','period'): raise HTTPException(400,'Choose all dates or a drilling date range.')
        if category not in ('','without-sis',*CATEGORIES): raise HTTPException(400,'Choose a listed hole category.')
        try: Report(mode, start, end)
        except ValueError as exc: raise HTTPException(400, str(exc))
        kind, _, identifier = source.partition(':')
        with get_conn() as conn:
            with conn.cursor() as cur:
                if kind == 'library':
                    try: iid = str(UUID(identifier))
                    except ValueError: raise HTTPException(400, 'Invalid site library.')
                    library_scope(cur, request)
                    cur.execute("SELECT id,site_name,filename,sha256 FROM borehole_library_imports WHERE id=%s AND workspace_id=%s AND active AND status='published'", (iid, s.workspace_id))
                    job = cur.fetchone()
                    if not job: raise HTTPException(404, 'Site library unavailable in this workspace.')
                    # Site audit is independent of the logistical selector. Keep
                    # workspace, role and all read grants intact; remove only
                    # the selected project/campaign filters for this transaction.
                    cur.execute("SELECT set_config('app.business_project_id','',true), set_config('app.campaign_id','',true)")
                    edits = load_edits(cur, iid)
                    cur.execute('SELECT source_project,borehole,version,source_row,fields FROM borehole_library_headers WHERE import_id=%s AND workspace_id=%s', (iid, s.workspace_id))
                    headers = list(overlay_edits(cur.fetchall(), edits, 'Borehole Header'))
                    cur.execute('SELECT borehole,column_name,value FROM borehole_collar_cells WHERE workspace_id=%s AND site_name=%s',(s.workspace_id,job['site_name']))
                    collar_cells=cur.fetchall()
                    # Registers remain linked to their borehole, irrespective of campaign labels.
                    cur.execute("""SELECT r.kind,r.hole_id,r.year,r.record_date,r.status,r.fields,r.metrics,r.sheet,r.source_row,r.source_key,r.identifier,r.site_id,i.filename
                        FROM project_register_records r JOIN projects p ON p.id=r.project_id AND p.workspace_id=r.workspace_id
                        JOIN project_register_imports i ON i.id=r.import_id
                        WHERE r.workspace_id=%s AND r.active AND
                        (regexp_replace(lower(coalesce(p.name,'')),'[^a-z0-9]','','g')=ANY(%s::text[]) OR EXISTS (SELECT 1 FROM boreholes b WHERE b.workspace_id=r.workspace_id
                         AND b.business_project_id=r.business_project_id AND b.campaign_id=r.campaign_id AND b.site_name=%s))""",
                        (s.workspace_id,list(SITE_ALIASES.get(job['site_name'],())),job['site_name']))
                    registers=refresh_visible_cad(cur,cur.fetchall(),s.workspace_id)
                    cur.execute("""SELECT a.id,a.hole_num,a.date,a.code,a.notes,a.total_metres,a.metres_to,a.total_time,a.contractor,a.source_file
                        FROM activities a WHERE a.workspace_id=%s AND
                        (regexp_replace(lower(coalesce(a.project,'')),'[^a-z0-9]','','g')=ANY(%s::text[]) OR a.site_name=%s OR EXISTS (SELECT 1 FROM boreholes b
                         WHERE b.workspace_id=a.workspace_id AND b.business_project_id=a.business_project_id
                         AND b.campaign_id=a.campaign_id AND b.site_name=%s AND upper(trim(b.hole_id))=upper(trim(a.hole_num))))""",
                        (s.workspace_id,list(SITE_ALIASES.get(job['site_name'],())),job['site_name'],job['site_name']))
                    activities=cur.fetchall()
                    cur.execute("SELECT DISTINCT borehole,'Drilling' sheet FROM borehole_library_records WHERE import_id=%s AND workspace_id=%s AND sheet='Drilling'",(iid,s.workspace_id))
                    drilling_rows=cur.fetchall()
                    meta = dict(kind='site', name=job['site_name'], filename='Current DrillOps borehole data and linked registers', import_id=iid, sha256=job['sha256'], corrections=len(edits))
                    # Stream only the worksheets used by coverage calculations.
                    with conn.cursor(name='qaqc_dashboard_'+uuid4().hex) as stream:
                        stream.itersize = 2000
                        stream.execute("""SELECT r.source_project,r.borehole,r.version,r.sheet,r.source_row,
                            jsonb_build_object('SampleNo',r.fields->'SampleNo','SamplePurpose',r.fields->'SamplePurpose',
                                'DispatchDate',r.fields->'DispatchDate','CementingDate',r.fields->'CementingDate',
                                'RunPhoto',r.fields->'RunPhoto','CoreSize',r.fields->'CoreSize',
                                'RecovLength',r.fields->'RecovLength') fields
                            FROM borehole_library_records r WHERE r.import_id=%s AND r.workspace_id=%s
                            AND (r.sheet IN ('Cementing','Point Loads','RMU & Defects','Drilling') OR
                                (r.sheet IN ('Lithology','Sample Dispatch') AND
                                 (nullif(r.fields->>'SampleNo','') IS NOT NULL OR EXISTS
                                  (SELECT 1 FROM borehole_library_cells c WHERE c.import_id=r.import_id
                                   AND c.sheet=r.sheet AND c.source_row=r.source_row AND c.column_name='SampleNo'))))""", (iid, s.workspace_id))
                        record_rows=list(overlay_edits(stream, edits))
                        result=site_report(headers, record_rows, registers, meta, mode, start, end, exclude_historical=exclude_historical,site=job['site_name'],collar_cells=collar_cells,category=category)
                        result['eos_check']=eos_audit(headers,record_rows+drilling_rows,activities,mode,start,end,exclude_historical,site=job['site_name'])
                        allowed={hole_key(h['hole']) for h in result.get('holes',[])} if mode=='period' else None
                        result['alignment']=alignment(registers,exclude_historical,allowed,site=job['site_name'])
                        return result
                if kind == 'campaign':
                    if category: raise HTTPException(400,'Choose a site report to filter by hole category.')
                    try: pid = int(identifier)
                    except ValueError: raise HTTPException(400, 'Invalid campaign.')
                    cur.execute('SELECT id,name,program,year,business_project_id,campaign_id FROM projects WHERE id=%s AND workspace_id=%s', (pid, s.workspace_id))
                    project = cur.fetchone()
                    if not project: raise HTTPException(404, 'Campaign unavailable in this workspace.')
                    cur.execute('SELECT hole_id,status FROM boreholes WHERE workspace_id=%s AND business_project_id=%s AND campaign_id=%s AND project=%s AND program=%s AND planned_year=%s',
                        (s.workspace_id, project['business_project_id'], project['campaign_id'], project['name'], project['program'], str(project['year'])))
                    holes = cur.fetchall()
                    cur.execute('SELECT kind,hole_id,year,record_date,status,fields,metrics FROM project_register_records WHERE workspace_id=%s AND project_id=%s AND active', (s.workspace_id, pid))
                    registers = cur.fetchall()
                    meta = dict(kind=kind, name=f'{project["name"]} · {project["program"]} · {project["year"]}', project_id=pid, filename='Campaign planner and master sample registers')
                    return campaign_report(holes, registers, project, meta, mode, start, end)
        raise HTTPException(400, 'Choose a site library or campaign source.')
    return router
