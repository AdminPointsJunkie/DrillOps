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

def test_exact_dropdown_filters_do_not_match_substrings_or_wildcards():
    _,where,args,_,_=grid.grid_query([],'Drilling',['Comments'],{'Comments':{'equals':'96%_'}},'','','asc')
    assert "coalesce(fields->>%s,'')=%s" in where
    assert args[-2:]==['Comments','96%_']
    _,where,args,_,_=grid.grid_query([],'Drilling',['Comments'],{'Comments':{'equals':''}},'','','asc')
    assert args[-1]==''
    with pytest.raises(HTTPException):grid.grid_query([],'Drilling',['Comments'],{'Comments':{'equals':[]}},'','','asc')

def test_value_choices_are_scoped_corrected_searchable_and_allowlisted(monkeypatch):
    calls=[];allowed=True
    class Cur:
        def __enter__(self):return self
        def __exit__(self,*a):pass
        def execute(self,sql,args):self.sql=sql;calls.append((sql,args))
        def fetchall(self):
            if self.sql.startswith('SELECT id,summary'):return [dict(id='00000000-0000-4000-a000-000000000001',summary={'columns':{'Drilling':['HoleSize']}})]
            return [dict(value='96',occurrences=15,total=1)]
    class Conn:
        def cursor(self):return Cur()
    @contextmanager
    def conn():yield Conn()
    def scope(*a):
        if not allowed:raise HTTPException(403,'Denied')
    monkeypatch.setattr(grid,'library_scope',scope)
    app=FastAPI();app.include_router(grid.create_borehole_grid_router(conn));client=TestClient(app)
    result=client.get('/borehole-library/values',params=dict(sheet='Drilling',column='HoleSize',site='Carborough Downs',search='96%')).json()
    assert result==dict(values=[dict(value='96',count=15)],total=1,source='existing_library_values')
    assert calls[0][1]==('Carborough Downs','Carborough Downs')
    assert 'r.fields||coalesce(e.patch' in calls[-1][0] and calls[-1][1][-2]=='%96!%%'
    assert client.get('/borehole-library/values?sheet=Drilling&column=bad').status_code==400
    allowed=False;assert client.get('/borehole-library/values?sheet=Drilling&column=HoleSize').status_code==403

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

def test_range_is_atomic_on_validation_conflict_and_permission_failure(monkeypatch):
    from copy import deepcopy
    iid='00000000-0000-4000-a000-000000000001'
    saved={};events=[];denied_row=None
    class Cur:
        def __enter__(self):return self
        def __exit__(self,*a):pass
        def execute(self,sql,args):
            self.sql=sql;self.args=args
            if sql.startswith('INSERT INTO borehole_library_cells'):
                saved[(args[4],args[5])]={'value':args[6].adapted,'revision':args[7]}
        def fetchone(self):
            if 'FROM borehole_library_imports' in self.sql:return dict(workspace_id='w',business_project_id='p',summary={'columns':{'Drilling':['HoleSize','Comments']}})
            if 'SELECT fields' in self.sql:
                if self.args[1]==denied_row:raise HTTPException(403,'Denied')
                return {'fields':{'HoleSize':90}}
            if 'SELECT value,revision' in self.sql:return saved.get((self.args[2],self.args[3]))
    class Conn:
        def cursor(self):return Cur()
    @contextmanager
    def conn():
        before=deepcopy(saved);before_events=list(events)
        try:yield Conn()
        except Exception:
            saved.clear();saved.update(before);events[:]=before_events;raise
    monkeypatch.setattr(grid,'library_scope',lambda *args:None)
    monkeypatch.setattr(grid,'record_audit_event',lambda cur,**event:events.append(event))
    app=FastAPI();app.include_router(grid.create_borehole_grid_router(conn));client=TestClient(app)
    def cell(row,value,revision=0):return dict(import_id=iid,sheet='Drilling',source_row=row,column='HoleSize',value=value,expected_revision=revision)
    def paste(cells):return client.patch('/borehole-library/cells',json={'cells':cells})
    response=paste([cell(2,'96'),cell(3,'invalid')]);assert response.status_code==400
    assert 'Nothing pasted' in response.json()['detail'];assert saved=={} and events==[]
    denied_row=3
    assert paste([cell(2,'96'),cell(3,'100')]).status_code==403;assert saved=={}
    denied_row=None
    assert paste([cell(2,'96'),cell(3,'100')]).json()['saved']==2
    assert len(events)==2 and saved[(2,'HoleSize')]['value']==96
    assert paste([cell(2,'101',1),cell(3,'102',0)]).status_code==409
    assert saved[(2,'HoleSize')]['value']==96 and len(events)==2
    assert paste([cell(2,'1'),cell(2,'2')]).status_code==400
    assert paste([]).status_code==422
    assert paste([cell(i,'1') for i in range(2001)]).status_code==422
    assert paste([cell(2,'1',1),{**cell(3,'2',1),'column':'Borehole'}]).status_code==400
    assert saved[(2,'HoleSize')]['value']==96
