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
        for params in ({'source':'campaign:1;select 1'}, {'source':'library:wrong'}, {'source':'campaign:1','mode':'period','start':'2026-12-03','end':'2026-11-01'}):
            self.assertEqual(self.client.get('/borehole-library/qaqc/dashboard',params=params).status_code,400)
        self.assertEqual(self.conn.calls,[])


if __name__=='__main__':unittest.main()
