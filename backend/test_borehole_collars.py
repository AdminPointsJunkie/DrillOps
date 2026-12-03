import io
from types import SimpleNamespace
import openpyxl
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from business_platform import current_business_scope
import borehole_collars as collars


def header(hole='IB458',site='Ironbark No.1',**fields):
    return dict(import_id='import1',source_row=2,source_project='IRONBARK',version='2',
                site_name=site,borehole=hole,fields=fields)


def plan(hole='IB458',site='Ironbark No.1',**fields):
    return dict(id=1,hole_id=hole,site_name=site,campaign_id='c1',campaign_name='Ironbark 2026',**fields)


def activity(hole='IB458',**fields):
    return dict(id=1,hole_num=hole,project='Ironbark',date='2026-12-01',campaign_id='c1',
                campaign_name='Ironbark 2026',code='Drill_Core',total_metres=10,**fields)


def test_collapses_sources_campaigns_and_versions_not_hole_suffixes():
    hs=[header(' ib458 ',Easting=10,TotalDepth=100),{**header('IB458',Easting=10),'version':'3'},header('IB458C')]
    ps=[plan(easting=10),{**plan(),'id':2,'campaign_id':'c2','campaign_name':'Ironbark 2027'}]
    result=collars.assemble_collars(hs,ps,[],[activity(metres_to=90),activity(metres_to=95)])
    assert len(result)==2
    row=result[0]
    assert row['fields']['Borehole']=='IB458'
    assert row['campaign_ids']==['c1','c2']
    assert row['fields']['1Point versions']=='2, 3'
    assert row['fields']['Depth (m)']==100
    assert 'Depth (m)' not in row['conflicts']
    assert row['source_count']==6


def test_missing_imported_hole_is_included_eos_depth_not_planned_depth():
    result=collars.assemble_collars([], [plan(eoh_depth=500)], [], [activity(metres_to=95),activity(metres_to=100)])
    f=result[0]['fields']
    assert f['Depth (m)']==100 and f['Planned depth (m)']==500
    assert f['Start date']=='2026-12-01' and f['Status']=='Started'
    assert 'Completion date' not in f
    assert 'No 1Point header imported' in f['Checks']
    assert not result[0]['has_header']


def test_corrections_win_and_conflicts_remain_inspectable():
    corrected={**header(Easting=42,TotalDepth=100),'corrected_columns':['Easting']}
    result=collars.assemble_collars([corrected], [plan(easting=99)], [], [activity(metres_to=110)])
    row=result[0]
    assert row['fields']['Easting']==42
    assert row['conflicts']['Easting']==[dict(value=42,source='1Point'),dict(value=99,source='Plan')]
    assert [v['value'] for v in row['conflicts']['Depth (m)']]==[100,110]


def test_coordinate_rounding_is_not_a_conflict_and_zero_is_retained():
    row=collars.assemble_collars([header(Easting=621558.576,Northing=0,Elevation=325.75)],
        [plan(easting=621558.58,northing=0,rl=325.80)],[],[])[0]
    assert row['fields']['Easting']==621558.576 and row['fields']['Northing']==0
    assert 'Easting' not in row['conflicts'] and 'Northing' not in row['conflicts']
    assert 'Elevation (m)' in row['conflicts']


def test_no_cross_site_fuzzy_or_suffix_merging_and_unique_site_inference():
    hs=[header('SHARED'),header('SHARED','Carborough Downs'),header('IB458C')]
    ps=[{**plan('SHARED',''),'campaign_id':'unresolved'},plan('IB458C',''),plan('IB0458','Ironbark No.1')]
    result=collars.assemble_collars(hs,ps,[],[])
    assert len(result)==5
    assert sum(r['fields']['Borehole']=='SHARED' for r in result)==3
    assert next(r for r in result if r['fields']['Borehole']=='IB458C')['source_count']==2


def test_master_register_only_hole_and_nonfabricated_completion():
    register=dict(id=1,hole_id='IB459',project='Ironbark',site_id='PAD1',campaign_id='import-only',campaign_name='Import 2026',fields={'Hitch/Spud':'30/11/2026','Total Depth':'123.4','Surface RL':200})
    standalone=collars.assemble_collars([],[],[register],[])[0]
    assert standalone['campaign_ids']==[] and standalone['fields']['Campaign']=='Unassigned'
    result=collars.assemble_collars([],[],[register],[activity('IB459',notes='will reach EOH tomorrow')])
    f=result[0]['fields']
    assert f['Depth (m)']==123.4 and f['Start date']=='2026-11-30'
    assert 'Completion date' not in f
    result=collars.assemble_collars([],[],[],[activity(notes='Reached EOH')])
    assert result[0]['fields']['Completion date']=='2026-12-01'


def test_filters_are_attributes_historical_boundaries_and_date_range():
    rows=collars.assemble_collars([header(h,StartDate='01/12/2026') for h in ['IB457C','IB458','CD1699','CD1700']],[],[],[])
    selected=collars.select_collars(rows,exclude_historical=True,start='2026-12-01',end='2026-12-01')
    assert {r['fields']['Borehole'] for r in selected}=={'IB458','CD1700'}
    with pytest.raises(Exception): collars.select_collars(rows,start='2026-12-03',end='2026-12-01')


def test_read_keeps_workspace_in_all_queries_and_removes_only_selector_filters():
    class Cursor:
        calls=[]
        def execute(self,sql,args=()):self.calls.append((sql,args))
        def fetchall(self):return []
    cur=Cursor();assert collars.read_collars(cur,'workspace')==[]
    assert 'set_config' in cur.calls[0][0]
    assert "app.read_" not in cur.calls[0][0] and 'ROLE' not in cur.calls[0][0]
    for sql,args in cur.calls[1:]:
        assert 'workspace_id=%s' in sql
        assert set(args)=={'workspace'}


def test_api_no_workspace_denied_and_export_complete_filtered_rows(monkeypatch):
    class Conn:
        def __enter__(self):return self
        def __exit__(self,*args):pass
        def cursor(self):return self
    rows=collars.assemble_collars([header('IB'+str(i),StartDate='01/12/2026',Comments='=literal') for i in range(450,660)],[],[],[])
    calls=[]
    monkeypatch.setattr(collars,'read_collars',lambda cur,wid:calls.append(wid) or rows)
    app=FastAPI();app.include_router(collars.create_borehole_collars_router(Conn))
    token=current_business_scope.set(None)
    try:
        with TestClient(app) as client:
            assert client.get('/borehole-library/collars').status_code==403 and not calls
            current_business_scope.set(SimpleNamespace(workspace_id='allowed',campaign_id='irrelevant'))
            result=client.get('/borehole-library/collars').json()
            assert result['total']==210 and len(result['rows'])==100
            exported=client.get('/borehole-library/collars?export=true&exclude_historical=true&offset=100')
            assert exported.status_code==200 and exported.headers['x-export-rows']=='202'
            book=openpyxl.load_workbook(io.BytesIO(exported.content),read_only=True)
            assert book.sheetnames==['Collars']
            records=list(book['Collars'].values)
            assert records[0]==tuple(collars.COLUMNS+['Comments']) and len(records)==203
            assert records[1][-1]=='=literal'
            assert calls==['allowed','allowed']
            assert client.get('/borehole-library/collars?sort=bad').status_code==400
    finally: current_business_scope.reset(token)
