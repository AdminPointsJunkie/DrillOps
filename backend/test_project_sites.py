import ast
from pathlib import Path
from contextlib import contextmanager
import pytest
from fastapi import FastAPI, HTTPException, Request
from fastapi.testclient import TestClient
from project_sites import SITES, source_site, validate_site


@pytest.mark.parametrize('value,expected', [('CDOWNS','Carborough Downs'),('Ironbark No.1','Ironbark No.1'),('New Burton','New Burton'),('Broadlea','Broadlea'),('BCC / BROADLEA CHIP CQ',None),('CD123',None)])
def test_source_sites_are_exact(value, expected):
    assert source_site(value) == expected


def test_assignment_validation():
    for site in SITES: assert validate_site(site) == site
    assert validate_site('') is None
    assert validate_site(None) is None
    for bad in ['Unknown', "'; DROP TABLE boreholes;--", [], 123]:
        with pytest.raises(HTTPException): validate_site(bad)


class Cursor:
    def __init__(self): self.calls=[]; self.rowcount=1
    def __enter__(self): return self
    def __exit__(self,*args): pass
    def cursor(self): return self
    def commit(self): pass
    def execute(self,sql,args=None): self.calls.append((sql,args))
    def fetchone(self):
        sql=self.calls[-1][0]
        if 'SELECT id,filename,summary' in sql:return {'id':'snapshot','filename':'holes.xlsx','summary':{}}
        if 'count(*)' in sql:return {'n':1}
        return None
    def fetchall(self): return [{'source_project':'CDOWNS','borehole':'CD1'}]


def test_library_site_filter_is_independent_of_campaign_and_applies_before_pagination(monkeypatch):
    import borehole_library as lib
    class LibraryCursor(Cursor):
        def fetchall(self):
            if 'FROM borehole_library_imports' in self.calls[-1][0]:return [{'id':'00000000-0000-4000-a000-000000000001','site_name':'Carborough Downs','filename':'source.xlsx','summary':{}}]
            return [{'source_project':'CDOWNS','borehole':'CD1','site_name':'Carborough Downs','fields':{}}]
    cur=LibraryCursor();scopes=[]
    monkeypatch.setattr(lib,'library_scope',lambda c,r:scopes.append(True))
    app=FastAPI();app.include_router(lib.create_borehole_library_router(lambda:cur));client=TestClient(app)
    result=client.get('/borehole-library/holes',params={'site':'Carborough Downs','offset':50,'search':'CD%'})
    assert result.status_code==200 and scopes==[True]
    assert result.json()['rows'][0]['site_name']=='Carborough Downs'
    assert cur.calls[0][1]==('Carborough Downs','Carborough Downs')
    for sql,args in cur.calls[-2:]:
        assert 'h.import_id=ANY(%s::uuid[])' in sql
        assert 'campaign_id' not in sql and 'project_id' not in sql
        assert args[1:3]==('%CD!%%','%CD!%%')
    assert cur.calls[-1][1][-2:]==(50,50)
    assert client.get('/borehole-library/holes?site=Bad').status_code==400
    def denied(*args):raise HTTPException(403,'Denied')
    monkeypatch.setattr(lib,'library_scope',denied)
    before=len(cur.calls)
    assert client.get('/borehole-library/holes?site=Broadlea').status_code==403
    assert len(cur.calls)==before


def endpoint(name, context):
    tree=ast.parse(Path(__file__).with_name('main.py').read_text(encoding='utf-8'))
    fn=next(n for n in tree.body if isinstance(n,ast.AsyncFunctionDef) and n.name==name)
    fn.decorator_list=[]
    exec(compile(ast.Module(body=[fn],type_ignores=[]),'main.py','exec'),context)
    return context[name]


def test_actual_update_endpoint_validates_and_saves_site():
    cur=Cursor()
    app=FastAPI()
    fn=endpoint('update_borehole',dict(Request=Request,HTTPException=HTTPException,validate_site=validate_site,get_conn=lambda:cur))
    app.patch('/boreholes/{hole_id}')(fn);client=TestClient(app)
    for site in ['Broadlea', None]:
        response=client.patch('/boreholes/H1',json={'contractor':'Company','site_name':site})
        assert response.status_code==200
        assert 'site_name=%(site_name)s' in cur.calls[-1][0]
        assert cur.calls[-1][1]['site_name']==site
    before=len(cur.calls)
    assert client.patch('/boreholes/H1',json={'site_name':'Unknown'}).status_code==400
    assert len(cur.calls)==before


@pytest.mark.parametrize('fields,expected', [({}, (None,False)), ({'site_name':'Broadlea'}, ('Broadlea',True)), ({'site_name':None}, (None,True))])
def test_budget_import_preserves_site_unless_explicitly_supplied(fields, expected):
    cur=Cursor();app=FastAPI()
    fn=endpoint('import_budget',dict(Request=Request,HTTPException=HTTPException,validate_site=validate_site,get_conn=lambda:cur,
        agd84_amg55_to_wgs84=lambda *a:(None,None),record_import_batch=lambda *a,**kw:None))
    app.post('/import')(fn)
    result=TestClient(app).post('/import',json={'contractor':'Company','boreholes':[{'hole_id':'H1',**fields}]})
    assert result.status_code==200
    sql,args=next((q,p) for q,p in cur.calls if 'INSERT INTO boreholes' in q)
    assert sql.count('%s')==len(args)==29
    assert args[-2:]==expected
    assert 'site_name=CASE WHEN %s THEN EXCLUDED.site_name ELSE boreholes.site_name END' in sql
