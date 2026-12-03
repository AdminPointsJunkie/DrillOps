"""Scoped read-only dashboard; the existing database role also enforces RLS."""
from uuid import UUID, uuid4
from fastapi import APIRouter, HTTPException, Request, Response
from business_platform import current_business_scope
from borehole_library import library_scope
from borehole_grid import load_edits, overlay_edits
from qaqc_dashboard import Report, library_report, campaign_report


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
                libs = [dict(value='library:'+str(r['id']), label=r['site_name']+' · 1Point library', detail=r['filename']) for r in cur.fetchall()]
                cur.execute('SELECT id,name,program,year FROM projects WHERE workspace_id=%s ORDER BY year DESC,name,program', (s.workspace_id,))
                campaigns = [dict(value='campaign:'+str(r['id']), label=f'{r["name"]} · {r["program"]} · {r["year"]} · campaign', detail='Planner and master sample registers') for r in cur.fetchall()]
        return libs + campaigns

    @router.get('/dashboard')
    def dashboard(request: Request, response: Response, source: str, mode: str = 'latest', start: str = '', end: str = ''):
        response.headers['Cache-Control'] = 'no-store'
        s = scope()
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
                    edits = load_edits(cur, iid)
                    cur.execute('SELECT source_project,borehole,version,source_row,fields FROM borehole_library_headers WHERE import_id=%s AND workspace_id=%s', (iid, s.workspace_id))
                    headers = list(overlay_edits(cur.fetchall(), edits, 'Borehole Header'))
                    meta = dict(kind=kind, name=job['site_name']+' · historical 1Point library', filename=job['filename'], import_id=iid, sha256=job['sha256'], corrections=len(edits))
                    # Stream only the worksheets used by coverage calculations.
                    with conn.cursor(name='qaqc_dashboard_'+uuid4().hex) as stream:
                        stream.itersize = 2000
                        stream.execute("""SELECT r.source_project,r.borehole,r.version,r.sheet,r.source_row,
                            jsonb_build_object('SampleNo',r.fields->'SampleNo','SamplePurpose',r.fields->'SamplePurpose',
                                'DispatchDate',r.fields->'DispatchDate','CementingDate',r.fields->'CementingDate') fields
                            FROM borehole_library_records r WHERE r.import_id=%s AND r.workspace_id=%s
                            AND (r.sheet IN ('Cementing','Point Loads') OR
                                (r.sheet IN ('Lithology','Sample Dispatch') AND
                                 (nullif(r.fields->>'SampleNo','') IS NOT NULL OR EXISTS
                                  (SELECT 1 FROM borehole_library_cells c WHERE c.import_id=r.import_id
                                   AND c.sheet=r.sheet AND c.source_row=r.source_row AND c.column_name='SampleNo'))))""", (iid, s.workspace_id))
                        return library_report(headers, overlay_edits(stream, edits), meta, mode, start, end)
                if kind == 'campaign':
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
