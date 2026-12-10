import unittest
from types import SimpleNamespace
from fastapi import FastAPI
from fastapi.testclient import TestClient
from business_platform import current_business_scope
from qaqc_dashboard_api import create_qaqc_dashboard_router


class Connection:
    def __init__(self): self.calls=[]
    def __enter__(self): return self
    def __exit__(self,*args): pass
    def cursor(self,*args,**kwargs): return self
    def execute(self,sql,args): self.calls.append((sql,args))
    def fetchall(self): return []
    def fetchone(self): return None


class ApiTests(unittest.TestCase):
    def setUp(self):
        self.conn=Connection();app=FastAPI();app.include_router(create_qaqc_dashboard_router(lambda:self.conn));self.client=TestClient(app)
        self.token=current_business_scope.set(None)
    def tearDown(self):
        current_business_scope.reset(self.token);self.client.close()
    def test_no_workspace_fails_before_reading(self):
        self.assertEqual(self.client.get('/borehole-library/qaqc/dashboard-sources').status_code,403)
        self.assertEqual(self.conn.calls,[])
    def authorised(self):
        current_business_scope.set(SimpleNamespace(workspace_id='00000000-0000-0000-0000-000000000001',project_id=''))
    def test_sources_explicitly_constrain_workspace(self):
        self.authorised();response=self.client.get('/borehole-library/qaqc/dashboard-sources')
        self.assertEqual(response.json(),[]);self.assertEqual(response.headers['cache-control'],'no-store')
        for sql,args in self.conn.calls:
            self.assertIn('workspace_id=%s',sql);self.assertEqual(args,('00000000-0000-0000-0000-000000000001',))
    def test_foreign_campaign_and_library_not_found(self):
        self.authorised()
        for source in ('campaign:999','library:00000000-0000-0000-0000-000000000099'):
            self.assertEqual(self.client.get('/borehole-library/qaqc/dashboard',params={'source':source}).status_code,404)
        for sql,args in self.conn.calls:self.assertIn('workspace_id=%s',sql)
    def test_bad_dates_and_injection_identifiers_rejected(self):
        self.authorised()
        for params in ({'source':'campaign:1;select 1'}, {'source':'library:wrong'}, {'source':'library:wrong','category':'invalid'}, {'source':'campaign:1','mode':'period','start':'2026-12-03','end':'2026-11-01'}):
            self.assertEqual(self.client.get('/borehole-library/qaqc/dashboard',params=params).status_code,400)
        self.assertEqual(self.conn.calls,[])


if __name__=='__main__':unittest.main()


def test_site_core_population_uses_saved_drilling_corrections():
    wid='00000000-0000-0000-0000-000000000001'
    iid='00000000-0000-0000-0000-000000000002'
    def row(hole,source_row,**extra):
        return dict(source_project='IB',borehole=hole,version='1',source_row=source_row,fields={},**extra)
    class CoreConnection(Connection):
        def execute(self,sql,args=()):
            self.sql=sql
            self.calls.append((sql,args))
        def fetchone(self):return dict(id=iid,site_name='Ironbark No.1',filename='IB.xlsx',sha256='test')
        def fetchall(self):
            if 'FROM borehole_library_cells WHERE import_id' in self.sql:
                return [dict(sheet='Drilling',source_row=1,column_name='RecovLength',value=1,revision=1),
                        dict(sheet='Borehole Header',source_row=1,column_name='DataStatus',value='A',revision=1)]
            if 'FROM borehole_library_headers' in self.sql:return [row('IB458',1),row('IB459',2)]
            if 'FROM borehole_collar_cells' in self.sql:
                return [dict(borehole='IB458',column_name='Basemap updated',value='Yes')]
            if 'FROM borehole_library_records r' in self.sql:
                return [row('IB458',1,sheet='Drilling'),row('IB459',2,sheet='Drilling')]
            return []
        def __iter__(self):return iter(self.fetchall())
    conn=CoreConnection();app=FastAPI();app.include_router(create_qaqc_dashboard_router(lambda:conn))
    token=current_business_scope.set(SimpleNamespace(workspace_id=wid,project_id=''))
    try:
        with TestClient(app) as client:
            response=client.get('/borehole-library/qaqc/dashboard',params={'source':'library:'+iid})
        assert response.status_code==200
        data=response.json()
        assert next(m for m in data['metrics'] if m['id']=='pointload')['total']==1
        assert data['holes'][1]['statuses']['pointload']=='not_applicable'
        corrected=next(m for m in data['metrics'] if m['id']=='borehole-corrected')
        assert corrected['counts']['complete']==1 and corrected['counts']['unknown']==1
        assert 'Adjusted (A)' in corrected['holes'][0]['detail']
        assert next(m for m in data['metrics'] if m['id']=='closeout-basemap-updated')['percent']==100
        cell_sql,cell_args=next((sql,args) for sql,args in conn.calls if 'FROM borehole_collar_cells' in sql)
        assert 'workspace_id=%s AND site_name=%s' in cell_sql and cell_args==(wid,'Ironbark No.1')
        sql,args=next((sql,args) for sql,args in conn.calls if 'FROM borehole_library_records r' in sql)
        assert "'CoreSize',r.fields->'CoreSize'" in sql and "'RecovLength',r.fields->'RecovLength'" in sql
        assert "'RMU & Defects','Drilling'" in sql  # Include rows whose core evidence exists only in edits.
        assert args==(iid,wid) and 'r.workspace_id=%s' in sql
    finally:current_business_scope.reset(token)
