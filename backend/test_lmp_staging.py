import copy
import json
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from business_platform import BusinessScope, current_business_scope
import lmp_staging
from lmp_model import draft
from test_lmp import raw

P1='11111111-1111-4111-8111-111111111111'
P2='22222222-2222-4222-8222-222222222222'


def fixture_page(pid=P1,**changes):
    return {'id':pid,'import_id':'source','business_project_id':'p','campaign_id':'c',
            'page_number':1,'state':'ready','revision':1,'error':'','filename':'Daily reports.pdf',
            'document':draft(raw()),'history':[],**changes}


class Store:
    """Transactional fake with RLS-visible rows; rejected requests cannot mutate stored data."""
    def __init__(self,rows):self.rows={r['id']:copy.deepcopy(r) for r in rows};self.writes=0;self.commits=0
    def connection(self):return Transaction(self)


class Transaction:
    def __init__(self,store):self.store=store;self.rows=copy.deepcopy(store.rows)
    def __enter__(self):return self
    def __exit__(self,*args):pass
    def cursor(self):return Cursor(self)
    def commit(self):self.store.rows=self.rows;self.store.commits+=1


class Cursor:
    def __init__(self,conn):self.conn=conn;self.result=None
    def __enter__(self):return self
    def __exit__(self,*args):pass
    def execute(self,query,params):
        if query.startswith('UPDATE'):
            doc,history,pid=params;self.conn.store.writes+=1
            self.conn.rows[pid].update(document=json.loads(doc),history=json.loads(history),revision=self.conn.rows[pid]['revision']+1)
        elif 'FOR UPDATE' in query:
            assert 'p.workspace_id=%s AND p.id=%s' in query and params[0]=='w'
            self.result=self.conn.rows.get(params[1])
        else:
            assert "p.workspace_id=%s AND p.state='ready'" in query and params[0]=='w'
            self.result=[r for k,r in sorted(self.conn.rows.items()) if r['state']=='ready' and k>params[1]][:params[3]]
    def fetchone(self):return copy.deepcopy(self.result)
    def fetchall(self):return copy.deepcopy(self.result)


def client_for(monkeypatch,store,scope=BusinessScope('w','p','c',write_campaigns=('c',))):
    monkeypatch.setattr(lmp_staging,'current_auth_user',lambda r:SimpleNamespace(canonical_id='reviewer',user_id='reviewer'))
    app=FastAPI();app.include_router(lmp_staging.create_staging_router(store.connection),prefix='/eos/lmp')
    @app.middleware('http')
    async def current_scope(request,call_next):
        token=current_business_scope.set(scope)
        try:return await call_next(request)
        finally:current_business_scope.reset(token)
    return TestClient(app)


def test_staging_paginates_and_defaults_legacy_rows_to_unimported(monkeypatch):
    store=Store([fixture_page(),fixture_page(P2)]);client=client_for(monkeypatch,store)
    result=client.get('/eos/lmp/staging?limit=1').json()
    assert result['next']==P1 and result['pages'][0]['can_edit']
    assert result['pages'][0]['document']['rows'][0]['imported'] is False
    assert client.get('/eos/lmp/staging?after='+P1).json()['pages'][0]['id']==P2
    assert store.writes==0


@pytest.mark.parametrize('admin',[True,False])
def test_unassigned_pages_keep_drafts_and_require_workspace_admin_for_edits(monkeypatch,admin):
    page=fixture_page(business_project_id=None,campaign_id=None)
    page['document']['rows'][0]['imported']=True
    original=copy.deepcopy(page['document'])
    store=Store([page])
    client=client_for(monkeypatch,store,BusinessScope('w',admin=admin,write_campaigns=('c',)))
    listed=client.get('/eos/lmp/staging').json()['pages'][0]
    assert listed['can_edit'] is admin
    page['document']['rows'][0]['task']='Preserved contractor report correction'
    response=client.post('/eos/lmp/staging/save',json={'pages':[{'id':P1,'revision':1,'document':page['document']}]})
    assert response.status_code==(200 if admin else 403)
    assert store.rows[P1]['document']['rows'][0]['imported'] is True
    if admin:
        assert store.rows[P1]['history'][0]['document']==original
    else:
        assert store.rows[P1]['document']==original and store.writes==0


def test_save_cannot_import_and_does_not_lose_prior_import_state(monkeypatch):
    p1=fixture_page();p2=fixture_page(P2);p2['document']['rows'][0]['imported']=True
    store=Store([p1,p2]);client=client_for(monkeypatch,store)
    p1['document']['rows'][0].update(imported=True,task='Corrected source text')
    p2['document']['rows'][0]['imported']=False
    result=client.post('/eos/lmp/staging/save',json={'pages':[{'id':p['id'],'revision':1,'document':p['document']} for p in [p1,p2]]})
    assert result.status_code==200 and result.json()['saved_pages']==2
    assert store.rows[P1]['document']['rows'][0]['imported'] is False
    assert store.rows[P2]['document']['rows'][0]['imported'] is True
    assert store.rows[P1]['history'][0]['document']['rows'][0]['task']!='Corrected source text'
    assert store.rows[P1]['history'][0]['actor']=='reviewer' and store.rows[P1]['revision']==2


def test_import_selected_rows_does_not_approve_cost_or_other_rows(monkeypatch):
    page=fixture_page();page['document']['rows'].append(copy.deepcopy(page['document']['rows'][0]))
    store=Store([page]);client=client_for(monkeypatch,store)
    response=client.post('/eos/lmp/staging/import',json={'pages':[{'id':P1,'revision':1,'row_indices':[1]}]})
    assert response.status_code==200 and response.json()['imported_rows']==1
    doc=store.rows[P1]['document'];assert doc['rows'][0]['imported'] is False and doc['rows'][1]['imported'] is True
    assert doc['rows'][1]['reviewed'] is False and doc['rows'][1]['cost'] is None
    assert store.rows[P1]['history'][0]['row_indices']==[1]
    assert client.post('/eos/lmp/staging/import',json={'pages':[{'id':P1,'revision':2,'row_indices':[1]}]}).json()['imported_rows']==0
    assert store.rows[P1]['revision']==2


def test_append_save_reload_and_import_preserves_existing_rows_and_source(monkeypatch):
    page=fixture_page(raw_ocr=raw())
    page['document']['rows'][0]['imported']=True
    page['document']['rows'].append({**copy.deepcopy(page['document']['rows'][0]),'imported':False,'removed':True})
    original=copy.deepcopy(page)
    store=Store([page]);client=client_for(monkeypatch,store)
    page['document']['rows'].append({'task':'Missing activity entered by reviewer',
                                    'chargeable':True,'reviewed':False,'removed':False,'imported':True})
    result=client.post('/eos/lmp/staging/save',json={'pages':[{'id':P1,'revision':1,'document':page['document']}]})
    assert result.status_code==200 and result.json()['saved_pages']==1
    saved=result.json()['pages'][0]
    assert saved['revision']==2 and len(saved['document']['rows'])==3
    assert saved['document']['rows'][2]['imported'] is False, 'Appending cannot bypass explicit import'
    assert saved['document']['rows'][2]['reviewed'] is False and saved['document']['rows'][2]['cost'] is None
    assert saved['document']['date']==original['document']['date']
    from lmp_model import EDIT_FIELDS, summary
    for index in range(2):
        assert {k:saved['document']['rows'][index][k] for k in EDIT_FIELDS}=={k:original['document']['rows'][index][k] for k in EDIT_FIELDS}
    reloaded=client.get('/eos/lmp/staging').json()['pages'][0]
    assert reloaded['document']==saved['document'] and reloaded['revision']==2
    assert len(summary([store.rows[P1]],imported_only=True)['rows'])==1
    assert store.rows[P1]['raw_ocr']==original['raw_ocr']
    assert store.rows[P1]['history'][0]['document']==original['document']
    assert store.rows[P1]['history'][0]['actor']=='reviewer'
    imported=client.post('/eos/lmp/staging/import',json={'pages':[{'id':P1,'revision':2,'row_indices':[2]}]})
    assert imported.status_code==200 and imported.json()['imported_rows']==1
    rows=store.rows[P1]['document']['rows']
    assert [row['imported'] for row in rows]==[True,False,True]
    assert rows[1]['removed'] is True and rows[2]['reviewed'] is False
    assert [row['row_number'] for row in summary([store.rows[P1]],imported_only=True)['rows']]==[1,3]
    assert store.rows[P1]['history'][1]['row_indices']==[2]
    assert store.rows[P1]['raw_ocr']==original['raw_ocr']


def test_append_limit_counts_removed_rows_and_rejects_overflow_atomically(monkeypatch):
    page=fixture_page();page['document']['rows'][0]['removed']=True
    store=Store([page,fixture_page(P2)]);client=client_for(monkeypatch,store)
    blank={'chargeable':True,'reviewed':False,'imported':False,'removed':False}
    page['document']['rows'].extend(copy.deepcopy(blank) for _ in range(99))
    result=client.post('/eos/lmp/staging/save',json={'pages':[{'id':P1,'revision':1,'document':page['document']}]})
    assert result.status_code==200 and len(store.rows[P1]['document']['rows'])==100
    page['document']['rows'].append(copy.deepcopy(blank))
    next_page=copy.deepcopy(store.rows[P2]);next_page['document']['rows'].append(copy.deepcopy(blank))
    result=client.post('/eos/lmp/staging/save',json={'pages':[
        {'id':P2,'revision':1,'document':next_page['document']},
        {'id':P1,'revision':2,'document':page['document']} ]})
    assert result.status_code==400 and result.json()['detail']=='Up to 100 rows per page'
    assert store.writes==1 and store.commits==1
    assert len(store.rows[P1]['document']['rows'])==100 and len(store.rows[P2]['document']['rows'])==1


@pytest.mark.parametrize('added',[None,'invalid',{'chargeable':True}])
def test_append_rejects_invalid_rows_without_writing(monkeypatch,added):
    page=fixture_page();store=Store([page]);client=client_for(monkeypatch,store)
    page['document']['rows'].append(added)
    result=client.post('/eos/lmp/staging/save',json={'pages':[{'id':P1,'revision':1,'document':page['document']}]})
    assert result.status_code==400 and store.writes==0 and store.commits==0


@pytest.mark.parametrize('case',['viewer','stale'])
def test_append_respects_edit_permission_and_revision(monkeypatch,case):
    page=fixture_page(revision=2 if case=='stale' else 1)
    store=Store([page]);scope=BusinessScope('w','p','c',write_campaigns=() if case=='viewer' else ('c',))
    client=client_for(monkeypatch,store,scope)
    page['document']['rows'].append({'chargeable':True,'reviewed':False})
    result=client.post('/eos/lmp/staging/save',json={'pages':[{'id':P1,'revision':1,'document':page['document']}]})
    assert result.status_code=={'viewer':403,'stale':409}[case]
    assert store.writes==0 and store.commits==0 and len(store.rows[P1]['document']['rows'])==1


@pytest.mark.parametrize('endpoint',['save','import'])
def test_bulk_conflict_is_atomic_and_keeps_prior_pages_unchanged(monkeypatch,endpoint):
    store=Store([fixture_page(),fixture_page(P2,revision=2)]);client=client_for(monkeypatch,store)
    items=[{'id':p,'revision':1,'document':draft(raw()),'row_indices':[0]} for p in [P1,P2]]
    result=client.post('/eos/lmp/staging/'+endpoint,json={'pages':items})
    assert result.status_code==409 and store.writes==0 and store.commits==0
    assert store.rows[P1]['revision']==1


@pytest.mark.parametrize('endpoint',['save','import'])
@pytest.mark.parametrize('case',['viewer','missing','not_ready','no_scope'])
def test_scope_and_page_edit_permissions(monkeypatch,endpoint,case):
    page=fixture_page(state='pending' if case=='not_ready' else 'ready')
    store=Store([] if case=='missing' else [page])
    scope=None if case=='no_scope' else BusinessScope('w','p','c',write_campaigns=() if case=='viewer' else ('c',))
    client=client_for(monkeypatch,store,scope)
    result=client.post('/eos/lmp/staging/'+endpoint,json={'pages':[{'id':P1,'revision':1,'document':draft(raw()),'row_indices':[0]}]})
    assert result.status_code=={'viewer':403,'missing':404,'not_ready':409,'no_scope':409}[case]
    assert store.writes==0 and store.commits==0


@pytest.mark.parametrize('indices',[[True],[-1],[1],[0,0],[],['0']])
def test_import_rejects_invalid_row_selection(monkeypatch,indices):
    store=Store([fixture_page()]);client=client_for(monkeypatch,store)
    result=client.post('/eos/lmp/staging/import',json={'pages':[{'id':P1,'revision':1,'row_indices':indices}]})
    assert result.status_code==400 and store.writes==0


def test_save_rejects_removed_source_rows_and_invalid_rates_atomically(monkeypatch):
    store=Store([fixture_page(),fixture_page(P2)]);client=client_for(monkeypatch,store)
    docs=[draft(raw()),draft(raw())];docs[1]['rows']=[]
    items=[{'id':pid,'revision':1,'document':doc} for pid,doc in zip([P1,P2],docs)]
    assert client.post('/eos/lmp/staging/save',json={'pages':items}).status_code==400
    assert store.writes==0
    items[1]['document']=draft(raw());items[1]['document']['rows'][0]['labour_rate_id']='bogus'
    assert client.post('/eos/lmp/staging/save',json={'pages':items}).status_code==400
    assert store.writes==0

def test_remove_restore_keeps_source_indices_and_blocks_import(monkeypatch):
    page=fixture_page();page['document']['rows'].append(copy.deepcopy(page['document']['rows'][0]))
    store=Store([page]);client=client_for(monkeypatch,store)
    page['document']['rows'][0]['removed']=True
    saved=client.post('/eos/lmp/staging/save',json={'pages':[{'id':P1,'revision':1,'document':page['document']}]})
    assert saved.status_code==200
    doc=saved.json()['pages'][0]['document']
    assert len(doc['rows'])==2 and doc['rows'][0]['removed'] is True
    assert client.get('/eos/lmp/staging').json()['pages'][0]['document']['rows'][0]['removed'] is True
    assert client.post('/eos/lmp/staging/import',json={'pages':[{'id':P1,'revision':2,'row_indices':[0,1]}]}).status_code==400
    assert not store.rows[P1]['document']['rows'][1]['imported']
    from lmp_model import summary
    assert len(summary([store.rows[P1]])['rows'])==1
    doc['rows'][0]['removed']=False
    assert client.post('/eos/lmp/staging/save',json={'pages':[{'id':P1,'revision':2,'document':doc}]}).status_code==200
    assert client.post('/eos/lmp/staging/import',json={'pages':[{'id':P1,'revision':3,'row_indices':[0]}]}).json()['imported_rows']==1
    doc=copy.deepcopy(store.rows[P1]['document']);doc['rows'][0]['removed']=True
    assert client.post('/eos/lmp/staging/save',json={'pages':[{'id':P1,'revision':4,'document':doc}]}).status_code==400
    assert not store.rows[P1]['document']['rows'][0]['removed']
