import pytest
from contextlib import contextmanager
from fastapi import FastAPI,HTTPException
from fastapi.testclient import TestClient
import borehole_grid as grid

def test_cell_types_and_original_preservation():
    assert grid.converted('96',None,'HoleSize')==96
    assert grid.converted('',12,'HoleSize') is None
    assert grid.converted('false',True,'Flag') is False
    assert grid.converted('001',None,'SampleNo')=='001'
    for value in ['NaN','inf','ninety',True]:
        with pytest.raises(HTTPException):grid.converted(value,96,'HoleSize')
    original={'source_row':2,'fields':{'HoleSize':90}}
    edits=[dict(sheet='Drilling',source_row=2,column_name='HoleSize',value=96,revision=1)]
    assert list(grid.overlay_edits([original],edits,'Drilling'))[0]['fields']['HoleSize']==96
    assert original['fields']['HoleSize']==90

def test_filters_and_sort_are_parameterised_and_apply_before_pagination():
    sql,where,args,order,oa=grid.grid_query(['id'],'Drilling',['HoleSize','Comments'],{'Comments':"x' OR true --%"},'', 'HoleSize','desc')
    assert "x' OR true" not in sql+where+order
    assert args[-1]=="%x' OR true --!%%"
    assert 'numeric' in order and oa==['HoleSize']*3
    assert 'r.sheet=%s' in sql
    for sort,direction in [('DROP TABLE','asc'),('HoleSize','asc;select 1')]:
        with pytest.raises(HTTPException):grid.grid_query([],'Drilling',['HoleSize'],{},'',sort,direction)
    with pytest.raises(HTTPException):grid.grid_query([],'Drilling',['HoleSize'],{'bad':'x'},'','','asc')

def test_patch_checks_write_access_revision_and_audit(monkeypatch):
    calls=[];allowed=True;revision=0
    iid='00000000-0000-4000-a000-000000000001'
    class Cur:
        def __enter__(self):return self
        def __exit__(self,*a):pass
        def execute(self,sql,args):self.sql=sql;calls.append((sql,args))
        def fetchone(self):
            if 'FROM borehole_library_imports' in self.sql:return dict(workspace_id='w',business_project_id='p',summary={'columns':{'Drilling':['HoleSize','Comments']}})
            if 'SELECT fields' in self.sql:return {'fields':{'HoleSize':90}}
            if 'SELECT value,revision' in self.sql:return {'value':92,'revision':revision} if revision else None
    class Conn:
        def cursor(self):return Cur()
    @contextmanager
    def conn():yield Conn()
    def scope(cur,request,write=False,project_id=None):
        assert write and project_id=='p'
        if not allowed:raise HTTPException(403,'Denied')
    events=[]
    monkeypatch.setattr(grid,'library_scope',scope)
    monkeypatch.setattr(grid,'record_audit_event',lambda cur,**event:events.append(event))
    app=FastAPI();app.include_router(grid.create_borehole_grid_router(conn));client=TestClient(app)
    body=dict(import_id=iid,sheet='Drilling',source_row=2,column='HoleSize',value='96',expected_revision=0)
    assert client.patch('/borehole-library/cell',json=body).json()=={'value':96,'revision':1}
    assert events[0]['details']['original']==90 and events[0]['details']['after']==96
    assert not any('UPDATE borehole_library_records' in sql for sql,_ in calls)
    revision=1
    assert client.patch('/borehole-library/cell',json=body).status_code==409
    allowed=False
    assert client.patch('/borehole-library/cell',json=body).status_code==403
    assert client.patch('/borehole-library/cell',json={**body,'column':'Borehole'}).status_code==400
    assert len(events)==1
