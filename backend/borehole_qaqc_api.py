"""Read-only QA/QC reports with campaign authorization on every request."""
from collections import OrderedDict
import csv
import io
import json
from hashlib import sha256
from threading import Lock
from time import monotonic
from uuid import UUID, uuid4
from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from borehole_library import project_scope
from borehole_qaqc import Audit, RULES, RULESET_VERSION

_cache=OrderedDict()
_lock=Lock()
CACHE_SECONDS=600


def load_report(conn,job):
    # Read scoped evidence before cache lookup: changes and RLS visibility must
    # invalidate comparisons, including on filtered requests and exports.
    with conn.cursor() as cur:
        cur.execute("""SELECT id,source_file,date,hole_num,metres_from,metres_to,
                       diameter,bit_type,contractor,code FROM activities
                       WHERE workspace_id=%s AND business_project_id=%s AND campaign_id=%s
                       AND code IN ('Drill_Core','Drill_Chip_or_Open_hole') ORDER BY id""",
                    tuple(job.get(k) for k in ('workspace_id','business_project_id','campaign_id')))
        activities=cur.fetchall()
    evidence_hash=sha256(json.dumps(activities,sort_keys=True,default=str).encode()).hexdigest()
    cache_key=(str(job['id']),RULESET_VERSION,evidence_hash)
    with _lock:
        cached=_cache.get(cache_key)
        if cached and monotonic()-cached[0]<CACHE_SECONDS:
            _cache.move_to_end(cache_key)
            return cached[1]
        with conn.cursor() as cur:
            cur.execute('SELECT source_project,borehole,version,source_row,fields FROM borehole_library_headers WHERE import_id=%s ORDER BY source_project,borehole,version',(str(job['id']),))
            engine=Audit(cur.fetchall(),job['summary'].get('columns',{}),activities)
        # Server-side cursor avoids materialising the whole detail dataset in memory.
        with conn.cursor(name='borehole_qaqc_'+uuid4().hex) as cur:
            cur.itersize=2000
            cur.execute('SELECT source_project,borehole,version,sheet,source_row,fields FROM borehole_library_records WHERE import_id=%s ORDER BY sheet,source_row',(str(job['id']),))
            for record in cur:engine.record(record)
        report=engine.finish()
        expected=job['summary'].get('records')
        if expected is not None and report['summary']['source_rows']!=expected:
            raise ValueError('Stored row counts do not match the published import. The audit is incomplete; check the import before using a report.')
        report['source']=dict(import_id=str(job['id']),filename=job['filename'],sha256=job['sha256'],
                              imported_at=str(job['created_at']),project_id=job['project_id'])
        report['source']['eos_evidence_sha256']=evidence_hash
        _cache[cache_key]=(monotonic(),report)
        _cache.move_to_end(cache_key)
        while len(_cache)>2:_cache.popitem(last=False)
        return report


def select_findings(report,severity='',rule='',sheet='',search=''):
    if severity not in ('','Error','Review'):raise HTTPException(400,'Unknown severity.')
    if rule and rule not in RULES:raise HTTPException(400,'Unknown QA/QC check.')
    needle=search.casefold().strip()
    return [f for f in report['findings'] if (not severity or f['severity']==severity)
       and (not rule or f['rule']==rule) and (not sheet or f['sheet']==sheet)
       and (not needle or needle in ' '.join(str(f[k]) for k in ('source_project','borehole','version')).casefold())]


def csv_cell(value):
    raw='' if value is None else str(value)
    # Prevent spreadsheet formula execution, including whitespace-prefixed payloads.
    return "'"+raw if raw.lstrip().startswith(('=','+','-','@','\t','\r')) else raw


def csv_rows(report,rows):
    import json
    buffer=io.StringIO();writer=csv.writer(buffer)
    yield '\ufeff'
    columns=['Source workbook','Source SHA256','Import ID','Ruleset','Generated UTC','Finding ID','Severity','Check','Source project','Borehole','Version','Worksheet','Source row','Related row','Evidence','Suggested action','EOS evidence SHA256']
    writer.writerow(columns);yield buffer.getvalue();buffer.seek(0);buffer.truncate(0)
    for f in rows:
        values=[report['source']['filename'],report['source']['sha256'],report['source']['import_id'],report['ruleset_version'],report['generated_at'],
                f['id'],f['severity'],f['title'],f['source_project'],f['borehole'],f['version'],f['sheet'],f['source_row'],f['related_row'],json.dumps(f['evidence'],ensure_ascii=False),f['action'],report['source'].get('eos_evidence_sha256','')]
        writer.writerow([csv_cell(v) for v in values]);yield buffer.getvalue();buffer.seek(0);buffer.truncate(0)


def create_borehole_qaqc_router(get_conn):
    router=APIRouter(prefix='/borehole-library/qaqc',tags=['Borehole QA/QC'])

    @router.get('/libraries')
    def libraries(request:Request):
        # Discover only RLS-visible imports, then recheck Project application and
        # campaign access before exposing filenames or campaign labels.
        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT project_id,filename,id FROM borehole_library_imports WHERE active AND status='published' ORDER BY project_id")
                candidates=cur.fetchall()
                result=[]
                for job in candidates:
                    try:project,_=project_scope(cur,request,job['project_id'])
                    except HTTPException as exc:
                        if exc.status_code in (403,404,409):continue
                        raise
                    result.append(dict(project_id=job['project_id'],import_id=str(job['id']),filename=job['filename'],name=project['name'],program=project['program'],year=project['year']))
                return result

    def authorised_report(request,project_id,import_id):
        with get_conn() as conn:
            with conn.cursor() as cur:
                project,scope=project_scope(cur,request,project_id)
                sql="SELECT * FROM borehole_library_imports WHERE project_id=%s AND status='published'"
                args=[project_id]
                if import_id:sql+=' AND id=%s';args.append(str(import_id))
                else:sql+=' AND active'
                cur.execute(sql,args);job=cur.fetchone()
                if not job:return None,project
            try:return load_report(conn,job),project
            except ValueError as exc:raise HTTPException(422,str(exc))

    @router.get('/report',summary='Borehole QA/QC with EOS drill-size comparisons (ruleset 1.1)')
    def report(request:Request,project_id:int,import_id:UUID|None=None,severity:str='',rule:str='',sheet:str='',search:str=Query('',max_length=100),offset:int=Query(0,ge=0),limit:int=Query(100,ge=1,le=5000)):
        data,project=authorised_report(request,project_id,import_id)
        if data is None:
            if import_id:raise HTTPException(404,'Published import not found in this campaign.')
            return dict(status='no_data',message='No published borehole library. Import and publish a workbook before running QA/QC.',findings=[],total=0)
        findings=select_findings(data,severity,rule,sheet,search)
        filtered_holes={tuple(f[k] for k in ('source_project','borehole','version')) for f in findings}
        return {k:v for k,v in data.items() if k!='findings'} | dict(status='complete',
            campaign=dict(name=project['name'],program=project['program'],year=project['year']),
            filters=dict(severity=severity,rule=rule,sheet=sheet,search=search),
            findings=findings[offset:offset+limit],total=len(findings),filtered_boreholes=len(filtered_holes),offset=offset,limit=limit)

    @router.get('/export')
    def export(request:Request,project_id:int,import_id:UUID,severity:str='',rule:str='',sheet:str='',search:str=Query('',max_length=100)):
        data,project=authorised_report(request,project_id,import_id)
        if data is None:raise HTTPException(404,'Published import not found in this campaign.')
        rows=select_findings(data,severity,rule,sheet,search)
        return StreamingResponse(csv_rows(data,rows),media_type='text/csv',headers={'Content-Disposition':'attachment; filename="borehole-qaqc-findings.csv"','Cache-Control':'no-store'})
    return router
