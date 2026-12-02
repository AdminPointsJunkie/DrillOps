import csv
import io
from contextlib import contextmanager
import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
import borehole_export as export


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
