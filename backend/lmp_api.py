"""LMP import/review/register. One combined dataset within existing access grants."""
import base64
import hashlib
import json
from io import BytesIO
from datetime import date
from uuid import uuid4
from urllib.parse import quote
from pypdf import PdfReader, PdfWriter
import pdfplumber
from fastapi import APIRouter, File, UploadFile, Request, HTTPException, Query
from fastapi.responses import Response
from starlette.concurrency import run_in_threadpool
from business_platform import current_business_scope
from earthworks_api import scope_for, identifier, body
from security import current_auth_user
from lmp_model import SCHEMA, PROMPT, draft, validate, summary
from lmp_rates import RATES, VERSION
from lmp_fleet import create_fleet_router, fleet_rows, suggest_fleet
from lmp_staging import create_staging_router
from lmp_activities import ACTIVITY_CODES

MAX_PDF=25_000_000

def read_scope():
    scope=current_business_scope.get()
    if not scope: raise HTTPException(409,'Select a company workspace')
    return scope

def pdf_count(content):
    if not content.startswith(b'%PDF-'): raise ValueError('Upload a PDF file')
    with pdfplumber.open(BytesIO(content)) as pdf:
        count=len(pdf.pages)
        if not 1<=count<=100: raise ValueError('Upload 1 to 100 pages')
        return count

def page_png(content,number):
    with pdfplumber.open(BytesIO(content)) as pdf:
        page=pdf.pages[number-1]
        if page.width*page.height>2000000: raise ValueError('PDF page is too large')
        image=page.to_image(resolution=180).original
        buffer=BytesIO(); image.save(buffer,format='PNG'); return buffer.getvalue()

def page_pdf(content,number):
    """Copy the requested page's PDF objects, preserving scan quality and rotation."""
    reader=PdfReader(BytesIO(content))
    if not 1<=number<=len(reader.pages): raise ValueError('Page is outside the source PDF')
    writer=PdfWriter(); writer.append(reader,pages=[number-1],import_outline=False)
    buffer=BytesIO(); writer.write(buffer); return buffer.getvalue()

def pdf_response(content,filename):
    # Encode non-ASCII filenames and remove path/control characters before headers.
    name=''.join(c for c in filename.replace('\\','/').rsplit('/',1)[-1] if ord(c)>=32 and ord(c)!=127)
    name=name or 'LMP-report.pdf'
    return Response(content,media_type='application/pdf',headers={
        'Content-Disposition':"attachment; filename=\"LMP-report.pdf\"; filename*=UTF-8''"+quote(name,safe=''),
        'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'})

def create_lmp_router(get_conn,generate_json):
    router=APIRouter(prefix='/eos/lmp',tags=['LMP earthworks'])

    def load(cur,scope,pid,lock=False):
        cur.execute('SELECT p.*,i.filename FROM eos_lmp_pages p JOIN eos_lmp_imports i ON i.id=p.import_id WHERE p.workspace_id=%s AND p.id=%s'+(' FOR UPDATE OF p' if lock else ''),(scope.workspace_id,identifier(pid)))
        row=cur.fetchone()
        if not row: raise HTTPException(404,'Page not found or access denied')
        return dict(row)

    def writer(scope,row):
        if not scope.admin and str(row['business_project_id']) not in scope.write_projects and str(row['campaign_id']) not in scope.write_campaigns:
            raise HTTPException(403,'Editor access is required')

    def record(row):
        return {k:(str(v) if v is not None and k in ['id','import_id','workspace_id','business_project_id','campaign_id'] else v) for k,v in row.items() if k!='source_pdf'}

    @router.get('/catalog')
    def catalog():
        scope=read_scope()
        with get_conn() as conn,conn.cursor() as cur: fleet=fleet_rows(cur,scope.workspace_id)
        return {'rates':RATES,'version':VERSION,'fleet':fleet,'activity_codes':ACTIVITY_CODES,'can_manage_fleet':scope.admin,'can_import':bool(scope.campaign_id and (scope.admin or scope.project_id in scope.write_projects or scope.campaign_id in scope.write_campaigns)),
                'basis':'Supplied SOR. Confirm applicability and GST treatment. Base charges only; minimums and supplementary charges require reconciliation.'}

    @router.post('/imports')
    async def upload(request:Request,file:UploadFile=File(...)):
        scope=scope_for(True); auth=current_auth_user(request)
        content=await file.read(MAX_PDF+1)
        if len(content)>MAX_PDF: raise HTTPException(413,'PDF exceeds 25 MB')
        try: count=await run_in_threadpool(pdf_count,content)
        except Exception as e: raise HTTPException(400,f'Unable to read PDF: {e}')
        sha=hashlib.sha256(content).hexdigest(); iid=str(uuid4())
        with get_conn() as conn,conn.cursor() as cur:
            cur.execute('INSERT INTO eos_lmp_imports(id,workspace_id,business_project_id,campaign_id,filename,sha256,source_pdf,page_count,created_by) VALUES(%s,%s,%s,%s,%s,%s,%s,%s,%s) ON CONFLICT(workspace_id,business_project_id,campaign_id,sha256) DO NOTHING RETURNING id',
                        (iid,scope.workspace_id,scope.project_id,scope.campaign_id,(file.filename or 'report.pdf')[:240],sha,content,count,auth.canonical_id or auth.user_id))
            inserted=cur.fetchone()
            if inserted:
                for n in range(1,count+1):
                    cur.execute('INSERT INTO eos_lmp_pages(id,import_id,workspace_id,business_project_id,campaign_id,page_number) VALUES(%s,%s,%s,%s,%s,%s)',(str(uuid4()),iid,scope.workspace_id,scope.project_id,scope.campaign_id,n))
            else:
                cur.execute('SELECT id FROM eos_lmp_imports WHERE workspace_id=%s AND business_project_id=%s AND campaign_id=%s AND sha256=%s',(scope.workspace_id,scope.project_id,scope.campaign_id,sha))
                iid=str(cur.fetchone()['id'])
            cur.execute('SELECT id::text,page_number,state FROM eos_lmp_pages WHERE import_id=%s ORDER BY page_number',(iid,))
            pages=[dict(r) for r in cur.fetchall()]; conn.commit()
        return {'id':iid,'duplicate':not bool(inserted),'pages':pages}

    @router.get('/pages')
    def pages(after:str='',limit:int=Query(100,ge=1,le=500)):
        scope=read_scope()
        with get_conn() as conn,conn.cursor() as cur:
            cur.execute("SELECT p.id::text,p.import_id::text,p.page_number,p.state,p.revision,p.error,p.document->>'date' AS date,p.document->>'operator' AS operator,i.filename FROM eos_lmp_pages p JOIN eos_lmp_imports i ON i.id=p.import_id WHERE p.workspace_id=%s AND (%s='' OR p.id>NULLIF(%s,'')::uuid) ORDER BY p.id LIMIT %s",(scope.workspace_id,identifier(after) if after else '',after,limit+1))
            rows=[dict(r) for r in cur.fetchall()]
        return {'pages':rows[:limit],'next':rows[limit-1]['id'] if len(rows)>limit else None}

    @router.get('/pages/{pid}')
    def detail(pid:str):
        scope=read_scope()
        with get_conn() as conn,conn.cursor() as cur: row=load(cur,scope,pid)
        result=record(row)
        result['can_edit']=scope.admin or str(row['business_project_id']) in scope.write_projects or str(row['campaign_id']) in scope.write_campaigns
        if row['document']: result['document']=validate(row['document'])
        return result

    @router.get('/pages/{pid}/image')
    async def image(pid:str):
        scope=read_scope()
        with get_conn() as conn,conn.cursor() as cur:
            row=load(cur,scope,pid)
            cur.execute('SELECT source_pdf FROM eos_lmp_imports WHERE id=%s',(row['import_id'],)); content=bytes(cur.fetchone()['source_pdf'])
        data=await run_in_threadpool(page_png,content,row['page_number'])
        return Response(data,media_type='image/png',headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'})

    @router.get('/pages/{pid}/pdf')
    async def download_pdf(pid:str,original:bool=False):
        scope=read_scope()
        with get_conn() as conn,conn.cursor() as cur:
            # Resolve through the same workspace/campaign RLS as the page viewer.
            row=load(cur,scope,pid)
            cur.execute('SELECT source_pdf FROM eos_lmp_imports WHERE id=%s',(row['import_id'],))
            source=cur.fetchone()
            if not source: raise HTTPException(404,'Source PDF not found or access denied')
            content=bytes(source['source_pdf'])
        filename=row['filename']
        if not original:
            content=await run_in_threadpool(page_pdf,content,row['page_number'])
            filename=filename.removesuffix('.pdf').removesuffix('.PDF')+'-page-'+str(row['page_number'])+'.pdf'
        return pdf_response(content,filename)

    @router.post('/pages/{pid}/extract')
    async def extract(pid:str):
        scope=read_scope()
        with get_conn() as conn,conn.cursor() as cur:
            row=load(cur,scope,pid,True); writer(scope,row)
            if row['raw_ocr'] is not None: return record(row)
            cur.execute("SELECT 1 FROM eos_lmp_pages WHERE id=%s AND state='extracting' AND updated_at>now()-interval '5 minutes'",(row['id'],))
            if cur.fetchone(): raise HTTPException(409,'Page is already being extracted; retry in five minutes if interrupted')
            cur.execute("UPDATE eos_lmp_pages SET state='extracting',error='',updated_at=now() WHERE id=%s",(row['id'],))
            cur.execute('SELECT source_pdf FROM eos_lmp_imports WHERE id=%s',(row['import_id'],)); content=bytes(cur.fetchone()['source_pdf']); conn.commit()
        try:
            png=await run_in_threadpool(page_png,content,row['page_number'])
            raw,_=await generate_json(PROMPT,schema=SCHEMA,image_data_url='data:image/png;base64,'+base64.b64encode(png).decode(),max_output_tokens=14000,timeout=180)
            document=draft(raw)
            with get_conn() as conn,conn.cursor() as cur:
                document,_=suggest_fleet(document,fleet_rows(cur,scope.workspace_id))
            state='ready' if raw['document_type']=='lmp_daily' else raw['document_type']
            if state=='ready' and not document['rows']: raise ValueError('LMP page contains no readable activity rows')
            with get_conn() as conn,conn.cursor() as cur:
                cur.execute('UPDATE eos_lmp_pages SET state=%s,raw_ocr=%s,document=%s,updated_at=now() WHERE id=%s AND raw_ocr IS NULL',(state,json.dumps(raw),json.dumps(document) if state=='ready' else None,row['id'])); conn.commit()
            return {'id':str(row['id']),'state':state}
        except Exception as e:
            with get_conn() as conn,conn.cursor() as cur:
                cur.execute("UPDATE eos_lmp_pages SET state='failed',error=%s,updated_at=now() WHERE id=%s AND raw_ocr IS NULL",(str(getattr(e,'detail',e))[:500],row['id'])); conn.commit()
            raise HTTPException(422,'Extraction failed; page retained for retry. '+str(getattr(e,'detail',e))[:300])

    @router.put('/pages/{pid}')
    async def save(pid:str,request:Request):
        scope=read_scope(); payload=await body(request); auth=current_auth_user(request)
        try: doc=validate(payload.get('document'))
        except ValueError as e: raise HTTPException(400,str(e))
        with get_conn() as conn,conn.cursor() as cur:
            row=load(cur,scope,pid,True); writer(scope,row)
            if row['state']!='ready': raise HTTPException(409,'Extract this LMP page before editing')
            if type(payload.get('revision')) is not int or payload['revision']!=row['revision']: raise HTTPException(409,'Report changed. Reopen it before saving; your changes have not been applied.')
            if len(doc['rows'])!=len(row['document']['rows']): raise HTTPException(400,'Keep source row count unchanged')
            for i,item in enumerate(doc['rows']):
                item['imported']=row['document']['rows'][i].get('imported',False)
                item['removed']=row['document']['rows'][i].get('removed',False)
            doc=validate(doc)
            history=row['history']+[{'revision':row['revision'],'document':row['document'],'actor':auth.canonical_id or auth.user_id}]
            cur.execute('UPDATE eos_lmp_pages SET document=%s,revision=revision+1,history=%s,updated_at=now() WHERE id=%s',(json.dumps(doc),json.dumps(history),row['id'])); conn.commit()
        return {'document':doc,'revision':row['revision']+1}

    @router.get('/report')
    def report(start:str='',end:str='',period:str=Query('day',pattern='^(day|week|month)$')):
        scope=read_scope()
        try:
            for v in [start,end]:
                if v: date.fromisoformat(v)
            if start and end and start>end: raise ValueError('Start must precede end')
        except ValueError as e: raise HTTPException(400,str(e))
        with get_conn() as conn,conn.cursor() as cur:
            cur.execute("SELECT p.id,p.page_number,p.document,p.revision,i.filename FROM eos_lmp_pages p JOIN eos_lmp_imports i ON i.id=p.import_id WHERE p.workspace_id=%s AND p.state='ready' AND (%s='' OR COALESCE(NULLIF(p.document->>'date',''),'9999-12-31')>=%s) AND (%s='' OR COALESCE(NULLIF(p.document->>'date',''),'0001-01-01')<=%s) ORDER BY p.document->>'date',p.id LIMIT 10001",(scope.workspace_id,start,start,end,end))
            records=[dict(r) for r in cur.fetchall()]
            if len(records)>10000: raise HTTPException(413,'Narrow the date range to fewer than 10,000 pages')
            cur.execute("SELECT state,count(*) AS count FROM eos_lmp_pages WHERE workspace_id=%s AND state<>'ready' GROUP BY state",(scope.workspace_id,))
            incomplete=[dict(r) for r in cur.fetchall()]
        # Extraction is staging only; preserve original row numbers when filtering.
        return {**summary(records,period,imported_only=True),'page_states':incomplete,'start':start,'end':end,'period':period}
    router.include_router(create_fleet_router(get_conn))
    router.include_router(create_staging_router(get_conn))
    return router
