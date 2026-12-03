"""Company browsing ignores selection filters; grants and write ownership remain."""
from contextlib import contextmanager
from types import SimpleNamespace
import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from business_platform import BusinessScope, current_business_scope
from borehole_library import library_scope
from project_registers import create_register_router
from project_tracking_api import create_tracking_router

W='00000000-0000-4000-8000-000000000001'
P='00000000-0000-4000-8000-000000000002'


class Cursor:
    def __init__(self, owners=(), projects=(), writable=True):
        self.owners=owners;self.projects=projects;self.writable=writable;self.calls=[];self.query=''
    def __enter__(self): return self
    def __exit__(self,*args): pass
    def execute(self,query,params=()): self.query=query;self.calls.append((query,params))
    def fetchone(self): return {'allowed':self.writable}
    def fetchall(self):
        if 'SELECT DISTINCT business_project_id' in self.query: return self.owners
        if 'SELECT id::text,name FROM business_projects' in self.query: return self.projects
        if 'FROM lab_samples' in self.query: return [{'id':1,'project_id':10},{'id':2,'project_id':20}]
        if 'FROM project_register_records' in self.query: return [{'id':1,'project_id':10},{'id':2,'project_id':20}]
        return []


def test_site_upload_keeps_existing_owner_without_selected_project():
    token=current_business_scope.set(BusinessScope(W,admin=True))
    try:
        cur=Cursor(owners=[{'id':P}])
        assert library_scope(cur,None,True,site='Ironbark No.1')==(W,P,None)
        assert not any('SELECT id::text,name FROM business_projects' in q for q,_ in cur.calls)
        with pytest.raises(HTTPException) as error:
            library_scope(Cursor(owners=[{'id':P}],writable=False),None,True,site='Ironbark No.1')
        assert error.value.status_code==403
    finally: current_business_scope.reset(token)


def test_new_site_requires_a_unique_authorized_storage_owner():
    token=current_business_scope.set(BusinessScope(W,admin=True))
    try:
        assert library_scope(Cursor(projects=[{'id':P,'name':'Exploration'}]),None,True,site='Broadlea')[1]==P
        with pytest.raises(HTTPException) as error:
            library_scope(Cursor(projects=[{'id':P,'name':'A'},{'id':'other','name':'B'}]),None,True,site='Broadlea')
        assert error.value.status_code==409
        with pytest.raises(HTTPException): library_scope(Cursor(),None,True,site='Broadlea')
    finally: current_business_scope.reset(token)


@pytest.mark.parametrize('route,key',[('/project-labs','samples'),('/project-registers','records')])
def test_company_reads_include_accessible_campaigns_and_require_scope(route,key):
    cur=Cursor()
    @contextmanager
    def conn(): yield SimpleNamespace(cursor=lambda:cur)
    app=FastAPI()
    @app.middleware('http')
    async def auth(request,next):
        request.state.auth_user=SimpleNamespace(user_id='user',owner=True,apps=['project'])
        return await next(request)
    app.include_router(create_tracking_router(conn));app.include_router(create_register_router(conn))
    client=TestClient(app)
    assert client.get(route).status_code==403
    token=current_business_scope.set(BusinessScope(W,read_projects=(P,)))
    try:
        response=client.get(route)
        assert response.status_code==200
        assert {row['project_id'] for row in response.json()[key]}=={10,20}
        assert not any('WHERE project_id=%s' in query or 'AND r.project_id=%s' in query for query,_ in cur.calls)
        assert current_business_scope.get().read_projects==(P,)
    finally: current_business_scope.reset(token)
