"""Read-only QA/QC reports with site-library authorization on every request."""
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
from borehole_library import library_scope
from borehole_qaqc import Audit, RULES, RULESET_VERSION
from borehole_grid import load_edits, overlay_edits

_cache=OrderedDict()
_lock=Lock()
CACHE_SECONDS=600


def load_report(conn,job):
    # Historical site archives have no campaign membership. EOS comparisons
    # require an explicit future linkage; never infer one from the import date.
    activities=[]
    with conn.cursor() as cur:
        edits=load_edits(cur,job['id'])
    corrections_hash=sha256(json.dumps(edits,sort_keys=True,default=str).encode()).hexdigest()
    evidence_hash=sha256(json.dumps(activities,sort_keys=True,default=str).encode()).hexdigest()
    cache_key=(str(job['id']),RULESET_VERSION,evidence_hash,corrections_hash)
    with _lock:
        cached=_cache.get(cache_key)
        if cached and monotonic()-cached[0]<CACHE_SECONDS:
            _cache.move_to_end(cache_key)
            return cached[1]
        with conn.cursor() as cur:
            cur.execute('SELECT source_project,borehole,version,source_row,fields FROM borehole_library_headers WHERE import_id=%s ORDER BY source_project,borehole,version',(str(job['id']),))
            engine=Audit(overlay_edits(cur.fetchall(),edits,'Borehole Header'),job['summary'].get('columns',{}),activities)
        # Server-side cursor avoids materialising the whole detail dataset in memory.
        with conn.cursor(name='borehole_qaqc_'+uuid4().hex) as cur:
            cur.itersize=2000
            cur.execute('SELECT source_project,borehole,version,sheet,source_row,fields FROM borehole_library_records WHERE import_id=%s ORDER BY sheet,source_row',(str(job['id']),))
            for record in overlay_edits(cur,edits):engine.record(record)
        report=engine.finish()
        expected=job['summary'].get('records')
        if expected is not None and report['summary']['source_rows']!=expected:
            raise ValueError('Stored row counts do not match the published import. The audit is incomplete; check the import before using a report.')
        report['source']=dict(import_id=str(job['id']),filename=job['filename'],sha256=job['sha256'],
                              imported_at=str(job['created_at']),site_name=job['site_name'])
        report['source']['eos_evidence_sha256']=evidence_hash
        report['source']['corrections_sha256']=corrections_hash
        report['limitations'].append(f'{len(edits)} saved spreadsheet cell corrections were applied. The source workbook SHA256 identifies the original upload; corrections SHA256: {corrections_hash}.')
        report['limitations'].append('Historical site library: campaign membership and EOS drill-size comparisons are not inferred. No campaign activity was used in this report.')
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
        with get_conn() as conn:
            with conn.cursor() as cur:
                library_scope(cur,request)
                cur.execute("SELECT id AS import_id,site_name,filename FROM borehole_library_imports WHERE active AND status='published' ORDER BY site_name")
                return cur.fetchall()

    def authorised_report(request,import_id):
        with get_conn() as conn:
            with conn.cursor() as cur:
                library_scope(cur,request)
                sql="SELECT * FROM borehole_library_imports WHERE status='published'"
                args=[]
                if import_id:sql+=' AND id=%s';args.append(str(import_id))
                else:raise HTTPException(400,'Choose a site library workbook.')
                cur.execute(sql,args);job=cur.fetchone()
                if not job:return None,None
            try:return load_report(conn,job),job
            except ValueError as exc:raise HTTPException(422,str(exc))

    @router.get('/report',summary='QA/QC of the historical site library (independent of campaigns)')
    def report(request:Request,import_id:UUID|None=None,severity:str='',rule:str='',sheet:str='',search:str=Query('',max_length=100),offset:int=Query(0,ge=0),limit:int=Query(100,ge=1,le=5000)):
        data,project=authorised_report(request,import_id)
        if data is None:
            if import_id:raise HTTPException(404,'Published import not found in this site library.')
            return dict(status='no_data',message='No published borehole library. Import and publish a workbook before running QA/QC.',findings=[],total=0)
        findings=select_findings(data,severity,rule,sheet,search)
        filtered_holes={tuple(f[k] for k in ('source_project','borehole','version')) for f in findings}
        return {k:v for k,v in data.items() if k!='findings'} | dict(status='complete',
            library=dict(name=project['site_name']),
            filters=dict(severity=severity,rule=rule,sheet=sheet,search=search),
            findings=findings[offset:offset+limit],total=len(findings),filtered_boreholes=len(filtered_holes),offset=offset,limit=limit)

    @router.get('/export')
    def export(request:Request,import_id:UUID,severity:str='',rule:str='',sheet:str='',search:str=Query('',max_length=100)):
        data,project=authorised_report(request,import_id)
        if data is None:raise HTTPException(404,'Published import not found in this site library.')
        rows=select_findings(data,severity,rule,sheet,search)
        return StreamingResponse(csv_rows(data,rows),media_type='text/csv',headers={'Content-Disposition':'attachment; filename="borehole-qaqc-findings.csv"','Cache-Control':'no-store'})
    return router
