import csv
import io
from contextlib import contextmanager
import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
import borehole_export as export
import openpyxl


def test_workbook_all_tabs_order_types_dates_and_blank_columns():
    columns={s:['Project','Borehole','Borehole Version','StartDate','Comments','Blank','Number'] for s in export.SHEETS}
    records=[{'sheet':s,'fields':{'Project':'CDOWNS','Borehole':'001','Borehole Version':1,'StartDate':'2026-12-02','Comments':'=literal source text','Number':0}} for s in export.SHEETS[:-1]]
    output=io.BytesIO();counts=export.write_workbook(output,columns,records)
    book=openpyxl.load_workbook(io.BytesIO(output.getvalue()),read_only=True,data_only=False)
    assert book.sheetnames==list(export.SHEETS)
    for name in export.SHEETS:
        rows=list(book[name].iter_rows())
        assert [c.value for c in rows[0]]==columns[name]
        if name==export.SHEETS[-1]:assert len(rows)==1 and counts[name]==0
        else:
            assert [c.value for c in rows[1]]==['CDOWNS','001',1,'02/12/2026','=literal source text',None,0]
            assert rows[1][4].data_type=='s'
    book.close()


def test_workbook_export_snapshot_permissions_and_counts(monkeypatch):
    calls=[];allowed=True
    summary={'columns':{s:['Borehole','Blank'] for s in export.SHEETS},'counts':{s:1 for s in export.SHEETS}}
    jobs=[dict(id='00000000-0000-4000-a000-000000000001',filename='CDOWNS.xlsx',summary=summary)]
    class Cur:
        def __enter__(self):return self
        def __exit__(self,*a):pass
        def execute(self,sql,args):calls.append((sql,args))
        def fetchall(self):return jobs
        def fetchone(self):return {'id':'receipt','prepared_at':'2026-12-08T00:00:00Z'}
        def __iter__(self):return iter([dict(sheet=s,fields={'Borehole':'CD1'}) for s in export.SHEETS])
    class Conn:
        def cursor(self,**kwargs):return Cur()
    @contextmanager
    def conn():yield Conn()
    def scope(*args):
        if not allowed:raise HTTPException(403,'Denied')
    monkeypatch.setattr(export,'library_scope',scope)
    app=FastAPI();app.include_router(export.create_borehole_export_router(conn));client=TestClient(app)
    response=client.get('/borehole-library/export-workbook?site=Carborough%20Downs')
    assert response.status_code==200 and response.headers['X-Export-Rows']==str(len(export.SHEETS))
    assert 'CDOWNS - DrillOps.xlsx' in response.headers['content-disposition']
    book=openpyxl.load_workbook(io.BytesIO(response.content),read_only=True)
    assert book.sheetnames==list(export.SHEETS);book.close()
    assert len(calls)==3 and 'UNION ALL' in calls[1][0] and 'source_row>0' in calls[1][0]
    assert 'r.fields||coalesce(e.patch' in calls[1][0] and 'LIMIT' not in calls[1][0]
    assert 'INSERT INTO borehole_library_export_receipts' in calls[2][0]
    assert len(calls[2][1][1])==64 and len(calls[2][1][2])==64
    summary['counts']['Drilling']=2
    assert client.get('/borehole-library/export-workbook').status_code==422
    assert sum('INSERT INTO borehole_library_export_receipts' in sql for sql,_ in calls)==1
    allowed=False;assert client.get('/borehole-library/export-workbook').status_code==403
    allowed=True;jobs.append(jobs[0]);assert client.get('/borehole-library/export-workbook').status_code==409
    jobs.clear();assert client.get('/borehole-library/export-workbook').status_code==404


def test_csv_preserves_source_headers_order_blanks_and_values():
    columns=['Project','Borehole','Borehole Version','StartDate','Blank','Comments','Easting']
    records=[{'fields':dict(Project='CDOWNS',Borehole='001',**{'Borehole Version':1},StartDate='2026-12-02',Comments='A, "quote"\nand café',Easting=0)}]
    out=io.StringIO(newline='');assert export.write_csv(out,columns,records)==1
    rows=list(csv.reader(io.StringIO(out.getvalue())))
    assert rows==[columns,['CDOWNS','001','1','02/12/2026','','A, "quote"\nand café','0']]
    assert '2026-12-02' not in out.getvalue()


def test_export_full_tab_scope_corrected_query_and_download(monkeypatch):
    calls=[];allowed=True
    jobs=[dict(id='00000000-0000-4000-a000-000000000001',filename='CDOWNS.xlsx',summary={'columns':{'Drilling':['Borehole','HoleSize','Blank']}})]
    class Cur:
        def __enter__(self):return self
        def __exit__(self,*args):pass
        def execute(self,sql,args):calls.append((sql,args))
        def fetchall(self):return jobs
        def __iter__(self):return iter([{'fields':{'Borehole':'CD1','HoleSize':96}}]*201)
    class Conn:
        def cursor(self,**kwargs):return Cur()
    @contextmanager
    def conn():yield Conn()
    def scope(*args):
        if not allowed:raise HTTPException(403,'Denied')
    monkeypatch.setattr(export,'library_scope',scope)
    app=FastAPI();app.include_router(export.create_borehole_export_router(conn));client=TestClient(app)
    response=client.get('/borehole-library/export?sheet=Drilling&site=Carborough%20Downs')
    assert response.status_code==200 and response.content.startswith(b'\xef\xbb\xbf')
    assert len(list(csv.reader(io.StringIO(response.content.decode('utf-8-sig')))))==202
    assert response.headers['X-Export-Rows']=='201'
    assert 'CDOWNS - Drilling.csv' in response.headers['content-disposition']
    assert calls[0][1]==('Carborough Downs','Carborough Downs')
    assert 'ORDER BY source_row' in calls[-1][0] and 'LIMIT' not in calls[-1][0]
    assert "r.fields||coalesce(e.patch" in calls[-1][0]
    allowed=False;assert client.get('/borehole-library/export?sheet=Drilling').status_code==403
    allowed=True;jobs.append(jobs[0]);assert client.get('/borehole-library/export?sheet=Drilling').status_code==409
    jobs.pop();assert client.get('/borehole-library/export?sheet=Casing').status_code==404
    jobs.clear();assert client.get('/borehole-library/export?sheet=Drilling').status_code==404
    assert client.get('/borehole-library/export?sheet=bad').status_code==400
