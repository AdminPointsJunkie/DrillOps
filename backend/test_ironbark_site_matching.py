from copy import deepcopy
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from business_platform import current_business_scope
from project_sites import normalise_site_id, is_ironbark_site_id
from qaqc_site_audit import site_report
from qaqc_eos_audit import eos_audit
from register_alignment import alignment
from qaqc_dashboard_api import create_qaqc_dashboard_router

SITE='Ironbark No.1'


@pytest.mark.parametrize('value,site,expected', [
    (' 26-011 ',SITE,'IB-26-011'),('26-011cr','Ironbark','IB-26-011CR'),
    (' ib-26-011c ',SITE,'IB-26-011C'),('26-011','Broadlea','26-011'),
    ('26-011','','26-011'),('26-11',SITE,'26-11'),('IB674C',SITE,'IB674C'),
    ('26-011/2',SITE,'26-011/2'),(None,SITE,''),
])
def test_site_normalisation_is_explicit_and_preserves_identity(value,site,expected):
    assert normalise_site_id(value,site)==expected


def test_ironbark_pad_recognition_does_not_infer_short_ids_without_site():
    assert is_ironbark_site_id('26-011',SITE)
    assert is_ironbark_site_id('IB-26-011C')
    assert not is_ironbark_site_id('26-011','Broadlea')
    assert not is_ironbark_site_id('26-011')
    assert not is_ironbark_site_id('IB674C',SITE)


def header(hole='IB674',pad='IB-26-011'):
    return dict(source_project='IRONBARK',borehole=hole,version='1',source_row=1,
        fields={'SiteId':pad,'StartDate':'01/12/2026','CompleteDate':'04/12/2026','TotalDepth':100})


def record(kind,hole,site_id='IB-26-011',**fields):
    return dict(kind=kind,hole_id=hole,site_id=site_id,fields=fields,metrics={},
                sheet='All Holes Final' if kind=='boreholes' else 'Sheet1',source_row=2,identifier=hole)


def activity(hole):
    return dict(hole_num=hole,date='2026-12-03',code='Drill_Core',notes='',total_metres=5,metres_to=20)


def test_eos_pad_alias_uses_unique_explicit_header_link_without_rewriting_sources():
    h=header();a=activity('26-011');original=deepcopy(a)
    out=eos_audit([h],[dict(borehole='IB674',sheet='Drilling')],[a],site=SITE)
    assert out['findings']==[] and out['holes_checked']==1 and a==original
    out=eos_audit([h],[],[a],site=SITE)
    assert out['findings'][0]['hole']=='IB674' and out['findings'][0]['code']=='missing_drilling'
    assert out['findings'][0]['evidence'][0]['source_hole']=='26-011'
    assert eos_audit([h],[],[a],site='Broadlea')['findings'][0]['code']=='missing_header'
    assert eos_audit([h],[],[activity('26-011C')],site=SITE)['findings'][0]['code']=='missing_header'


def test_eos_normalises_pad_header_names_and_sheets_across_versions():
    hs=[{**header('IB-26-011'),'version':'1'}, {**header('26-011'),'version':'2'}]
    records=[dict(borehole='26-011',version='2',sheet='Drilling'),dict(borehole='IB-26-011',version='1',sheet='Cementing')]
    activities=[activity('26-011'),{**activity('IB-26-011'),'code':'H_Rig_Cementing','total_time':1}]
    original=deepcopy([hs,records,activities])
    result=eos_audit(hs,records,activities,site=SITE)
    assert result['findings']==[] and result['holes_checked']==1
    assert [hs,records,activities]==original


def test_eos_shared_pad_is_ambiguous_and_real_hole_ids_stay_distinct():
    hs=[header(),header('IB674C')]
    out=eos_audit(hs,[],[activity('IB-26-011')],site=SITE)
    assert [f['code'] for f in out['findings']]==['ambiguous_site']
    out=eos_audit(hs,[],[activity('IB674'),activity('IB674C')],site=SITE)
    assert {f['hole'] for f in out['findings']}=={'IB674','IB674C'}


def test_site_report_links_short_survey_pad_and_alias_master_once():
    master=record('boreholes','26-011','26-011',**{'Geophys Corrected':'Yes'})
    survey=record('survey','','26-011');survey['metrics']={'survey_type':'final','survey_date':'2026-12-04'}
    raw=deepcopy([master,survey])
    data=site_report([header()],[],[master,survey],{},site=SITE)
    metrics={m['id']:m for m in data['metrics']}
    assert metrics['corrected']['counts']['complete']==1
    assert metrics['survey']['counts']['complete']==1
    assert [master,survey]==raw
    other=site_report([header()],[],[master,survey],{},site='Broadlea')
    assert next(m for m in other['metrics'] if m['id']=='corrected')['counts']['complete']==0


def test_site_report_shared_pad_does_not_apply_one_survey_to_two_holes():
    survey=record('survey','','26-011');survey['metrics']={'survey_type':'final','survey_date':'2026-12-04'}
    data=site_report([header(),header('IB674C')],[],[survey],{},site=SITE)
    assert next(m for m in data['metrics'] if m['id']=='survey')['counts']['complete']==0


def test_site_report_pad_header_matches_short_master_label():
    master=record('boreholes','26-011',**{'Geophys Corrected':'Yes'})
    data=site_report([header('IB-26-011')],[],[master],{},site=SITE)
    assert next(m for m in data['metrics'] if m['id']=='corrected')['counts']['complete']==1


def test_alignment_matches_short_sites_and_alias_holes_without_false_conflicts():
    master=record('boreholes','IB674');sample=record('samples','26-011','26-011')
    survey=record('survey','','26-011');survey['metrics']={'survey_type':'final','survey_date':'2026-12-04'}
    raw=deepcopy([master,sample,survey])
    assert alignment(raw,site=SITE)['findings']==[]
    assert raw==[master,sample,survey]
    sample['hole_id']='IB674'
    assert alignment([master,sample],site='Broadlea')['findings'][0]['code']=='site_conflict'
    assert alignment([master,sample],site=SITE)['findings']==[]
    sample['site_id']='26-011C'
    assert alignment([master,sample],site=SITE)['findings'][0]['code']=='site_conflict'


def test_alignment_shared_pad_remains_ambiguous():
    out=alignment([record('boreholes','IB674'),record('boreholes','IB674C'),record('samples','26-011')],site=SITE)
    assert [f['code'] for f in out['findings']]==['ambiguous_site']


def test_alignment_date_population_accepts_normalised_pad_ids():
    master=record('boreholes','IB-26-011');sample=record('samples','26-011','IB-26-012')
    result=alignment([master,sample],allowed_holes={'26-011'},site=SITE)
    assert [f['code'] for f in result['findings']]==['site_conflict']


def test_dashboard_passes_site_context_and_includes_source_site_aliases():
    wid='00000000-0000-0000-0000-000000000001';iid='00000000-0000-0000-0000-000000000002'
    class Connection:
        def __init__(self):self.calls=[];self.sql=''
        def __enter__(self):return self
        def __exit__(self,*args):pass
        def cursor(self,*args,**kwargs):return self
        def execute(self,sql,args=()):self.sql=sql;self.calls.append((sql,args))
        def fetchone(self):return dict(id=iid,site_name=SITE,filename='IB.xlsx',sha256='test')
        def fetchall(self):
            if 'FROM borehole_library_headers' in self.sql:return [header()]
            if 'FROM project_register_records' in self.sql:return [record('boreholes','IB674')]
            if 'FROM activities' in self.sql:return [activity('26-011')]
            if 'SELECT DISTINCT borehole' in self.sql:return [dict(borehole='IB674',sheet='Drilling')]
            return []
        def __iter__(self):return iter(self.fetchall())
    conn=Connection();app=FastAPI();app.include_router(create_qaqc_dashboard_router(lambda:conn))
    token=current_business_scope.set(SimpleNamespace(workspace_id=wid,project_id=''))
    try:
        with TestClient(app) as client:
            result=client.get('/borehole-library/qaqc/dashboard',params={'source':'library:'+iid})
        assert result.status_code==200 and result.json()['eos_check']['findings']==[]
        source_queries=[(sql,args) for sql,args in conn.calls if 'FROM activities' in sql or 'FROM project_register_records' in sql]
        assert len(source_queries)==2
        for sql,args in source_queries:
            assert 'workspace_id=%s' in sql and args[0]==wid
            assert args[1]==['ironbarkno1','ironbark']
    finally:current_business_scope.reset(token)
