"""CAD route permissions, byte provenance and transactional refresh behavior.

SQL boundaries are exercised with a cursor double; database RLS remains covered
by the existing business-platform tests rather than simulated as a real DB here.
"""
from copy import deepcopy
import json
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import project_registers as registers
from cad_audit import SOURCES, parse_audit
from test_cad_audit import bundle, parse, fixture


class Connection:
    def __init__(self):
        self.calls=[];self.last='';self.params=();self.old=None;self.dependencies=[];self.history=[]
        self.projects=[dict(id=10,name='Ironbark',program='Exploration',year=2026,
                            business_project_id='p1',campaign_id='c1')]
    def __enter__(self):return self
    def __exit__(self,*args):pass
    def cursor(self):return self
    def execute(self,sql,params=()):
        self.last=' '.join(sql.split());self.params=params;self.calls.append((self.last,params))
    def fetchone(self):
        if "SELECT id,project_id,sha256" in self.last:
            return self.old if not self.old or self.old.get('profile','ironbark')==self.params[1] else None
        return None
    def fetchall(self):
        if 'FROM projects' in self.last:
            import re
            return [p for p in self.projects if re.sub('[^a-z0-9]','',p['name'].lower()) in self.params[1]]
        if 'DISTINCT ON (i.kind)' in self.last:return self.dependencies
        if 'summary->' in self.last and "kind='cad_audit'" in self.last:return self.history
        return []


@pytest.fixture
def api(monkeypatch):
    conn=Connection();saved=[]
    scope=SimpleNamespace(workspace_id='company-a',admin=False,write_projects=('p1',),write_campaigns=())
    auth=SimpleNamespace(owner=False,apps=('project',),user_id='user-a')
    monkeypatch.setattr(registers,'current_business_scope',SimpleNamespace(get=lambda:scope))
    monkeypatch.setattr(registers,'current_auth_user',lambda request:auth)
    def save(cur,parsed,project):
        saved.append((deepcopy(parsed),deepcopy(project)))
        return dict(records=len(parsed['records']),warnings=parsed.get('warnings',[]))
    monkeypatch.setattr(registers,'save_import',save)
    app=FastAPI();app.include_router(registers.create_register_router(lambda:conn))
    with TestClient(app) as client:yield SimpleNamespace(client=client,conn=conn,scope=scope,auth=auth,saved=saved)


def uploads(bound=True,profile='ironbark'):
    raw,manifest=bundle(fixture(profile))
    files={key:(name,content,'application/json') for key,name,content in zip(
        ('audit','metadata','verification'),('combined-audit.json','run-metadata.json','verification.json'),raw)}
    if bound:files['manifest']=('manifest.json',json.dumps(manifest).encode(),'application/json')
    return files


def post(api,profile='ironbark',**data):
    return api.client.post('/project-registers/cad-audit',data={'fingerprints':json.dumps({k:'a'*64 for k in SOURCES}),**data},files=uploads(profile=profile))


def carborough_project(api):
    api.conn.projects.append(dict(id=3,name='Carborough Downs',program='Exploration',year=2026,business_project_id='p1',campaign_id='cd26'))


def test_carborough_routes_to_its_site_without_ironbark_run_interference(api):
    carborough_project(api)
    api.conn.old=dict(id=17,project_id=10,sha256='old',profile='ironbark',generated_at='2026-12-01T00:00:00+00:00')
    response=post(api,profile='carborough')
    assert response.status_code==200 and response.json()['site']=='Carborough Downs'
    parsed,project=api.saved[0]
    assert project['id']==3 and parsed['profile']=='carborough'
    assert {r['metrics']['site'] for r in parsed['records']}=={'Carborough Downs'}
    latest=next(c for c in api.conn.calls if 'SELECT id,project_id,sha256' in c[0])
    assert latest[1]==('company-a','carborough') and "payload->>'profile'" in latest[0]
    assert any(params==('company-a:carborough:cad',) for _,params in api.conn.calls)


def test_carborough_cannot_be_written_to_ironbark_destination(api):
    carborough_project(api)
    assert post(api,profile='carborough',project_id=10).status_code==403
    assert not api.saved


def test_carborough_does_not_fall_back_to_writable_ironbark(api):
    carborough_project(api);api.conn.projects[-1]['business_project_id']='unshared'
    assert post(api,profile='carborough').status_code==403 and not api.saved


def test_newer_carborough_run_blocks_older_carborough_only(api):
    carborough_project(api)
    api.conn.old=dict(id=18,project_id=3,sha256='old',profile='carborough',generated_at='2026-12-01T00:00:00+00:00')
    assert post(api,profile='carborough').status_code==409
    assert post(api,profile='ironbark').status_code==200


def test_carborough_dependency_checks_use_carborough_projects(api):
    carborough_project(api);api.conn.dependencies=[dict(kind='boreholes',sha256='b'*64)]
    response=post(api,profile='carborough')
    assert response.status_code==200
    assert api.saved[0][0]['records'][0]['status']=='Source changed — rerun'
    sql,params=next(c for c in api.conn.calls if 'DISTINCT ON (i.kind)' in c[0])
    assert params[2]==['carboroughdowns','cdowns','carborough']
    assert "p.program='Exploration'" in sql


def test_company_destination_is_scoped_and_selected_without_campaign_input(api):
    response=post(api)
    assert response.status_code==200 and response.json()['state']=='imported'
    assert api.saved[0][1]['id']==10
    query=next(c for c in api.conn.calls if 'FROM projects' in c[0])
    assert 'workspace_id=%s' in query[0] and query[1]==('company-a',['ironbark','ironbarkno1'])
    latest=next(c for c in api.conn.calls if 'SELECT id,project_id,sha256' in c[0])
    assert 'workspace_id=%s' in latest[0] and latest[1]==('company-a','ironbark')


def test_explicit_foreign_destination_is_rejected_before_parsing_or_saving(api):
    response=post(api,project_id=999)
    assert response.status_code==403 and not api.saved
    assert not any('UPDATE ' in q for q,_ in api.conn.calls)


@pytest.mark.parametrize('grant',['none','campaign','project','admin'])
def test_write_grants_are_enforced_by_destination_selection(api,grant):
    api.scope.write_projects=();api.scope.write_campaigns=()
    if grant=='campaign':api.scope.write_campaigns=('c1',)
    if grant=='project':api.scope.write_projects=('p1',)
    if grant=='admin':api.scope.admin=True
    response=post(api)
    assert response.status_code==(403 if grant=='none' else 200)
    assert len(api.saved)==(0 if grant=='none' else 1)


def test_first_read_only_destination_does_not_hide_later_writable_one(api):
    api.conn.projects.append(dict(id=11,name='Ironbark',program='Exploration',year=2025,business_project_id='p2',campaign_id='c2'))
    api.scope.write_projects=();api.scope.write_campaigns=('c2',)
    assert post(api).status_code==200
    assert api.saved[0][1]['id']==11


def test_app_permission_and_company_context_are_required(api,monkeypatch):
    api.auth.apps=()
    assert post(api).status_code==403 and not api.saved
    api.auth.apps=('project',)
    monkeypatch.setattr(registers,'current_business_scope',SimpleNamespace(get=lambda:None))
    assert post(api).status_code==403 and not api.saved


def test_manifest_and_all_source_files_reach_parser_as_exact_bytes(api,monkeypatch):
    files=uploads();seen=[]
    original=registers.parse_audit
    def capture(*args):seen.append(args);return original(*args)
    monkeypatch.setattr(registers,'parse_audit',capture)
    response=api.client.post('/project-registers/cad-audit',files=files)
    assert response.status_code==200
    assert seen[0][:3]==tuple(files[k][1] for k in ('audit','metadata','verification'))
    assert seen[0][4]==files['manifest'][1]
    assert api.saved[0][0]['manifest_bound']


def test_invalid_manifest_is_rejected_without_writes(api):
    files=uploads();files['audit']=('combined-audit.json',files['audit'][1]+b'\n','application/json')
    response=api.client.post('/project-registers/cad-audit',files=files)
    assert response.status_code==400 and 'checksum' in response.json()['detail']
    assert not api.saved and not any('UPDATE ' in q for q,_ in api.conn.calls)


def test_dynamic_tail_fingerprints_above_old_limit_and_input_warnings_round_trip(api):
    from cad_audit import tail_set_checksum
    from test_cad_tails import tail_fixture, tail_bundle
    report,metadata,verified=tail_fixture()
    for index in range(2,42):
        role=f'tailWorkbook{index:03d}';name=f'Blank{index:03d}.xlsx'
        copy=metadata['report'].rsplit('/',1)[0]+'/source-copies/'+name
        original=report['tailWorkbookSet']['path']+'/'+name
        report['inputs'][role]=dict(path=copy,sha256='f'*64)
        metadata['sources'].append(dict(Role=role,Source=original,Copy=copy,CopyHash='f'*64,SourceHashBefore='f'*64,HashVerified=True))
        for snapshot in (report['tailWorkbookSet'],metadata['tailWorkbookSet']):snapshot['files'].append(dict(name=name,role=role))
        report['tails']['workbookErrors'].append(dict(sourceRole=role,sourceFile=copy,error='No valid borehole ID in blank template'))
    report['tails']['inputWorkbookCount']=41
    metadata['tails'].update(inputWorkbookCount=41,workbookErrorCount=40)
    raw,manifest=tail_bundle((report,metadata,verified))
    files={key:(name,content,'application/json') for key,name,content in zip(
        ('audit','metadata','verification'),('combined-audit.json','run-metadata.json','verification.json'),raw)}
    files['manifest']=('manifest.json',json.dumps(manifest).encode(),'application/json')
    hashes={s['Role']:s['CopyHash'] for s in metadata['sources']}
    hashes['tailWorkbookSet']=tail_set_checksum(report['tailWorkbookSet'])
    data={'fingerprints':json.dumps(hashes)}
    assert 2000<len(data['fingerprints'])<131072
    response=api.client.post('/project-registers/cad-audit',data=data,files=files)
    assert response.status_code==200 and response.json()['state']=='imported'
    assert len(response.json()['warnings'])==40 and len(api.saved)==1
    parsed=api.saved[0][0]
    assert parsed['records'][-1]['status']=='Passed'
    api.conn.old=dict(id=17,project_id=10,sha256=parsed['sha256'],generated_at=parsed['generated_at'])
    response=api.client.post('/project-registers/cad-audit',data=data,files=files)
    assert response.status_code==200 and response.json()['state']=='unchanged'
    assert len(response.json()['warnings'])==40 and len(api.saved)==1
    assert all(params[-1]=='company-a' for sql,params in api.conn.calls if sql.startswith('UPDATE project_register_records'))


def test_oversize_source_fingerprints_are_rejected_before_writes(api):
    response=post(api,fingerprints=' '*131073)
    assert response.status_code==400 and response.json()['detail']=='Invalid source fingerprints.'
    assert not api.saved and not any('UPDATE ' in sql for sql,_ in api.conn.calls)


def test_older_run_is_rejected_company_wide_across_destinations(api):
    api.conn.old=dict(id=17,project_id=11,sha256='old',generated_at='2026-12-01T00:00:00+00:00')
    response=post(api)
    assert response.status_code==409 and not api.saved
    assert not any('UPDATE ' in q for q,_ in api.conn.calls)


def test_same_hash_recheck_persists_freshness_without_duplicate_history(api):
    first=post(api);assert first.status_code==200
    parsed=api.saved[0][0]
    api.conn.old=dict(id=17,project_id=10,sha256=parsed['sha256'],generated_at=parsed['generated_at'])
    api.conn.calls=[]
    second=post(api)
    assert second.status_code==200 and second.json()['state']=='unchanged'
    assert len(api.saved)==1 and second.json()['run_id']=='20260101_test'
    writes=[params for sql,params in api.conn.calls if sql.startswith('UPDATE project_register_records')]
    assert len(writes)==2
    assert all(params[1].adapted['checked_at']==second.json()['checked_at'] for params in writes)
    assert all(params[-1]=='company-a' and params[3]==17 for params in writes)
    payload=next(params[0].adapted for sql,params in api.conn.calls if sql.startswith('UPDATE project_register_imports'))
    assert payload['checked_at']==second.json()['checked_at']


def test_newer_imported_dependency_prevents_stale_pass_publication(api):
    api.conn.dependencies=[dict(kind='boreholes',sha256='b'*64)]
    response=post(api)
    assert response.status_code==200 and response.json()['source_checks']['master']=='Source changed'
    parsed=api.saved[0][0]
    assert parsed['records'][0]['status']=='Source changed — rerun'
    assert parsed['records'][1]['status']=='Passed'
    sql,params=next(c for c in api.conn.calls if 'DISTINCT ON (i.kind)' in c[0])
    assert 'workspace_id=%s' in sql and params[0]=='company-a'
    assert params[2]==['ironbark','ironbarkno1']


def test_history_reads_only_selected_company_with_bounded_results(api):
    api.conn.history=[dict(id=17,filename='Ironbark CAD audit',audit_date='2026-01-01T01:00:00Z',records=2)]
    response=api.client.get('/project-registers/cad-audit/history')
    assert response.status_code==200 and response.json()==api.conn.history
    sql,params=api.conn.calls[-1]
    assert 'workspace_id=%s' in sql and "kind='cad_audit'" in sql and 'LIMIT 20' in sql
    assert params==('company-a',)


def test_collars_derive_one_current_cad_source_without_false_conflicts():
    from borehole_collars import assemble_collars
    old=parse(hashes={k:'a'*64 for k in SOURCES})['records']
    newer=parse(hashes={k:('b'*64 if k=='gasDwg' else 'a'*64) for k in SOURCES})['records']
    for r in newer:r['metrics'].update(audit_at='2026-02-01T00:00:00Z',run_id='new')
    rows=assemble_collars([],[],old+newer,[])
    assert len(rows)==1
    assert rows[0]['fields']['CAD source check']=='Source changed'
    assert rows[0]['fields']['CAD collar QAQC']=='Passed'
    assert not any(k.startswith('CAD ') for k in rows[0]['conflicts'])
    assert rows[0]['source_count']==1


def test_report_filters_current_snapshot_without_resurrecting_old_holes():
    from qaqc_site_audit import site_report
    old=parse(hashes={k:'a'*64 for k in SOURCES})['records'];newer=deepcopy(old)
    for r in newer:
        r['hole_id']='IB459C';r['metrics'].update(audit_at='2026-02-01T00:00:00Z',run_id='new')
    headers=[dict(source_project='IRONBARK',borehole=hole,version='1',fields={'CompleteDate':date})
             for hole,date in [('IB458C','2026-01-01'),('IB459C','2026-02-01')]]
    report=site_report(headers,[],old+newer,{},mode='period',start='2026-01-01',end='2026-01-31',site='Ironbark No.1')
    assert not any(m['id'].startswith('cad-') for m in report['metrics'])
