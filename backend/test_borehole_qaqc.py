import csv
import io
from borehole_qaqc import Audit, RULES


def header(hole='CD1',version='1',row=2,**fields):
    return dict(source_project='CDOWNS',borehole=hole,version=version,source_row=row,
                fields=dict(Easting=0,Northing=7000000,Elevation=0,GeodeticDatum='AMG',UtmZone=55,TotalDepth=100,**fields))


def record(sheet='Lithology',row=2,hole='CD1',version='1',**fields):
    return dict(source_project='CDOWNS',borehole=hole,version=version,sheet=sheet,source_row=row,fields=fields)


def rules(report):return [f['rule'] for f in report['findings']]


def test_valid_zero_values_and_missing_optional_sheets_are_not_failures():
    report=Audit([header()],{'Borehole Header':[]}).finish()
    assert report['findings']==[]
    assert report['summary']['no_findings_boreholes']==1
    assert report['summary']['source_rows']==1


def test_orphan_only_has_one_missing_header_finding():
    report=Audit([dict(source_project='P',borehole='H',version='2',source_row=0,fields={})]).finish()
    assert rules(report)==['missing_header']
    assert report['summary']['source_rows']==0
    assert report['findings'][0]['source_row'] is None


def test_reversed_and_invalid_depths_are_errors_with_exact_evidence():
    audit=Audit([header()]);audit.record(record(FromDepth=20,ToDepth=10,LithoPerc=101))
    audit.record(record(row=3,FromDepth='not numeric',ToDepth=-1))
    report=audit.finish()
    assert {'reversed_interval','invalid_number','negative_depth','invalid_percentage'}<=set(rules(report))
    assert next(f for f in report['findings'] if f['rule']=='reversed_interval')['evidence']=={'FromDepth':20.,'ToDepth':10.}


def test_depth_tolerance_and_version_isolation():
    audit=Audit([header(),header(version='2')])
    audit.record(record(FromDepth=0,ToDepth=100.005))
    audit.record(record(row=3,version='2',FromDepth=0,ToDepth=100.02))
    report=audit.finish()
    findings=[f for f in report['findings'] if f['rule']=='beyond_depth']
    assert len(findings)==1 and findings[0]['version']=='2'
    assert 'duplicate_row' not in rules(report)


def test_repeated_rows_are_distinct_from_equal_interval_descriptions():
    audit=Audit([header()])
    for row,litho in [(2,'SS'),(3,'SS'),(4,'ST')]:audit.record(record(row=row,FromDepth=0,ToDepth=10,LithoType=litho))
    report=audit.finish()
    assert rules(report).count('duplicate_row')==1
    assert 'interval_overlap' not in rules(report)
    duplicate=next(f for f in report['findings'] if f['rule']=='duplicate_row')
    assert duplicate['source_row']==3 and duplicate['related_row']==2


def test_nested_intervals_use_maximum_coverage_and_separate_sequence_streams():
    audit=Audit([header()])
    for row,a,b,seq in [(2,0,50,0),(3,10,20,0),(4,40,60,0),(5,70,80,0),(6,0,80,1)]:
        audit.record(record(row=row,FromDepth=a,ToDepth=b,RecordSeqFlag=seq))
    report=audit.finish()
    assert rules(report).count('interval_overlap')==2
    assert rules(report).count('interval_gap')==1
    gap=next(f for f in report['findings'] if f['rule']=='interval_gap')
    assert gap['related_row']==4 and gap['source_row']==5


def test_dates_sample_ids_and_recovery():
    audit=Audit([header(StartDate='2/12/2026',CompleteDate='1/12/2026')])
    audit.record(record('Drilling',FromDepth=0,ToDepth=10,RecovLength=11,DrillDate='31/2/2026'))
    audit.record(record('Sample Dispatch',SampFromDepth=1,SampToDepth=2,SampleNo=' '))
    report=audit.finish()
    assert {'date_order','invalid_date','recovery_exceeds_interval','missing_sample_id'}<=set(rules(report))


def test_point_defects_do_not_require_intervals():
    audit=Audit([header()]);audit.record(record('RMU & Defects',DefectDepth=50))
    assert audit.finish()['findings']==[]


def test_filter_and_export_match_complete_finding_population():
    from borehole_qaqc_api import select_findings,csv_rows,csv_cell
    audit=Audit([header()]);audit.record(record(FromDepth=2,ToDepth=1))
    report=audit.finish();report['source']=dict(filename='test.xlsx',sha256='abc',import_id='id')
    selected=select_findings(report,severity='Error',search='cd1')
    assert len(selected)==1
    exported=list(csv.reader(io.StringIO(''.join(csv_rows(report,selected)).lstrip('\ufeff'))))
    assert len(exported)==2 and 'Reversed depth interval' in exported[1]
    assert csv_cell('  =cmd()').startswith("'")
    assert select_findings(report,search='other')==[]


def test_counts_reconcile_and_rule_ids_are_stable():
    audit=Audit([header()]);audit.record(record(FromDepth=2,ToDepth=1))
    report=audit.finish()
    assert sum(c['findings'] for c in report['checks'])==report['summary']['findings']
    assert report['summary']['errors']+report['summary']['reviews']==report['summary']['findings']
    assert report['summary']['affected_boreholes']+report['summary']['no_findings_boreholes']==report['summary']['borehole_versions']
    again=Audit([header()]);again.record(record(FromDepth=2,ToDepth=1))
    assert report['findings'][0]['id']==again.finish()['findings'][0]['id']


def test_report_routes_require_scope_even_when_result_is_cached(monkeypatch):
    import borehole_qaqc_api as api
    from contextlib import contextmanager
    from fastapi import FastAPI,HTTPException
    from fastapi.testclient import TestClient
    calls=[];allowed=True
    def scope(cur,req,pid):
        calls.append(pid)
        if not allowed:raise HTTPException(403,'Denied')
        return dict(name='Test',program='Exploration',year=2026),()
    class Cur:
        def __enter__(self):return self
        def __exit__(self,*a):pass
        def execute(self,sql,args):self.args=args
        def fetchone(self):return dict(id='123',summary={}) if self.args[0]==3 else None
    class Conn:
        def cursor(self):return Cur()
    @contextmanager
    def conn():yield Conn()
    monkeypatch.setattr(api,'project_scope',scope)
    data=Audit([header()]).finish();data['source']={'import_id':'123'}
    monkeypatch.setattr(api,'load_report',lambda *a:data)
    app=FastAPI();app.include_router(api.create_borehole_qaqc_router(conn));client=TestClient(app)
    assert client.get('/borehole-library/qaqc/report?project_id=3').json()['status']=='complete'
    allowed=False
    assert client.get('/borehole-library/qaqc/report?project_id=3').status_code==403
    assert client.get('/borehole-library/qaqc/export?project_id=3&import_id=00000000-0000-4000-a000-000000000001').status_code==403
    allowed=True
    empty=client.get('/borehole-library/qaqc/report?project_id=4').json()
    assert empty['status']=='no_data' and 'summary' not in empty
    assert client.get('/borehole-library/qaqc/report?project_id=4&import_id=00000000-0000-4000-a000-000000000001').status_code==404
    assert len(calls)==5


def test_failed_reconciliation_never_returns_a_complete_report():
    from borehole_qaqc_api import load_report
    import pytest
    class Cur:
        def __enter__(self):return self
        def __exit__(self,*a):pass
        def execute(self,sql,*a):self.sql=sql
        def fetchall(self):return [] if 'FROM activities' in self.sql else [header()]
        def __iter__(self):return iter([])
    class Conn:
        def cursor(self,**kwargs):return Cur()
    with pytest.raises(ValueError,match='row counts'):
        load_report(Conn(),dict(id='count-test',summary={'records':10,'columns':{}}))


def test_library_discovery_rechecks_campaign_access(monkeypatch):
    import borehole_qaqc_api as api
    from contextlib import contextmanager
    from fastapi import FastAPI,HTTPException
    from fastapi.testclient import TestClient
    checked=[]
    def scope(cur,request,pid):
        checked.append(pid)
        if pid==4:raise HTTPException(403,'Denied')
        return dict(name='Carborough',program='Exploration',year='2026'),()
    class Cur:
        def __enter__(self):return self
        def __exit__(self,*a):pass
        def execute(self,sql):assert "status='published'" in sql and 'active' in sql
        def fetchall(self):return [dict(id='one',project_id=3,filename='allowed.xlsx'),dict(id='two',project_id=4,filename='private.xlsx')]
    class Conn:
        def cursor(self):return Cur()
    @contextmanager
    def conn():yield Conn()
    monkeypatch.setattr(api,'project_scope',scope)
    app=FastAPI();app.include_router(api.create_borehole_qaqc_router(conn))
    response=TestClient(app).get('/borehole-library/qaqc/libraries')
    assert response.status_code==200 and checked==[3,4]
    assert [r['filename'] for r in response.json()]==['allowed.xlsx']
