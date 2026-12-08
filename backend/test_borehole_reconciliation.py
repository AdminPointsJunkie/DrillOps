from contextlib import contextmanager
from copy import deepcopy
from datetime import datetime, timedelta, timezone
from hashlib import sha256
import io
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
import borehole_reconciliation as review
from borehole_collars import assemble_collars
from borehole_export import write_workbook
from borehole_export_receipts import record_export_prepared
from business_platform import BusinessScope, current_business_scope

W='00000000-0000-4000-8000-000000000001'
P='00000000-0000-4000-8000-000000000002'
I='00000000-0000-4000-8000-000000000003'
SITE='Ironbark No.1'


def library(iid=I,site=SITE,**summary):
    return dict(id=iid,site_name=site,filename='onepoint.xlsx',sha256='a'*64,
        created_at=datetime(2026,12,1,tzinfo=timezone.utc),
        summary={'columns':{'Borehole Header':['Project','Borehole','Borehole Version','Easting']},**summary})


def change(hole='IB458C',version='2',column='Easting',before=100,after=101,**extra):
    return dict(site_name=SITE,import_id=I,source_project='IRONBARK',borehole=hole,version=version,
        sheet='Borehole Header',source_row=2,column_name=column,imported_value=before,current_value=after,revision=3,**extra)


def collar(hole='IB458C',status='Started',has_header=False,**extra):
    return dict(fields={'Site':SITE,'Borehole':hole,'Status':status},conflicts={},has_header=has_header,sources=[],**extra)


def result(jobs=None,changes=(),samples=(),detail=(),collars=(),**kwargs):
    return review.reconcile(jobs if jobs is not None else [library()],changes,samples,detail,collars,**kwargs)


@pytest.mark.parametrize('column,before,after,same',[
    ('Easting','100.000',100,True),('Easting',100,100.001,False),
    ('StartDate','2026-12-01','01/12/2026',True),('Comments',None,'',True),
    ('Comments','IB458','ib458',False),('Comments',True,1,False),('Comments',0,None,False)])
def test_representation_changes_do_not_invent_export_differences(column,before,after,same):
    assert review.same_export_value(column,before,after) is same


def test_changed_cells_keep_suffixes_versions_and_full_counts_with_bounded_preview():
    changes=[change(),change(version='3'),change(hole='IB458'),change(column='Northing',before=200,after=200),
             change(column='Comments',before='Present',after=None)]
    before=deepcopy(changes)
    data=result(changes=changes,limit=2)
    assert data['totals']['changed_cells']==4 and data['totals']['changed_holes']==2
    assert len(data['issues']['changed_cells'])==2 and data['truncated']['changed_cells']
    assert [r['version'] for r in data['issues']['changed_cells']]==['2','3']
    assert data['issues']['changed_cells'][0]['borehole']=='IB458C'
    assert data['export_ready'] and changes==before


def test_actual_evidence_excludes_planned_cancelled_removed_and_records_only():
    plans=[dict(id=i,hole_id=hole,site_name=SITE,status=status,eoh_depth=300) for i,(hole,status) in
           enumerate([('IB500','Planned'),('IB501','Cancelled'),('IB502','Cancelled')])]
    eos=[dict(id=1,hole_num='IB502',project='Ironbark',date='2026-12-01',code='Drill_Core',metres_to=20,total_metres=20)]
    rows=assemble_collars([],plans,[],eos)
    rows += [collar('IB503','Recorded'),collar('NOT A HOLE',removed=True)]
    data=result(collars=rows)
    assert [r['borehole'] for r in data['issues']['missing_headers']]==['IB502']
    assert not data['export_ready'] and data['libraries'][0]['can_download']
    assert data['review_reasons'][0]['code']=='missing_headers'


def test_missing_detail_header_version_does_not_hide_behind_populated_version():
    details=[dict(site_name=SITE,import_id=I,source_project='IRONBARK',borehole='IB458C',version=v) for v in ['2','3']]
    data=result(detail=details,collars=[collar(has_header=True)])
    assert data['totals']['missing_headers']==2
    assert [r['version'] for r in data['issues']['missing_headers']]==['2','3']
    broad=result(detail=details,collars=[collar(has_header=False)])
    assert broad['totals']['missing_headers']==2
    excluded=result(detail=details,collars=[collar(removed=True)])
    assert excluded['totals']['missing_headers']==0


def test_source_conflicts_report_without_overwrite_and_site_exports_are_unambiguous():
    row=collar(has_header=True)
    row['conflicts']={'Easting':[{'source':'1Point','value':100},{'source':'Master register','value':102}]}
    before=deepcopy(row)
    data=result(jobs=[library(),library('cd-import','Carborough Downs')],collars=[row])
    assert data['totals']['collar_conflicts']==1 and row==before
    ib,cd=data['libraries']
    assert not ib['export_ready'] and cd['export_ready']
    assert 'site=Ironbark+No.1' in ib['export_url'] and 'site=Carborough+Downs' in cd['export_url']
    duplicate=result(jobs=[library(),library('another')])
    assert all(not x['can_download'] for x in duplicate['libraries'])


def test_restored_samples_use_append_metadata_preserve_version_and_apply_saved_correction():
    job=library(gas_sample_additions=1,original_counts={'Sample Dispatch':2},counts={'Sample Dispatch':3})
    row=dict(import_id=I,site_name=SITE,source_project='IRONBARK',borehole='IB458C',version='3',source_row=99,
        dispatch_count=3,fields={'SampleNo':'S1','SampFromDepth':100},patch={'SampFromDepth':100.5})
    data=result(jobs=[job],samples=[row])
    sample=data['issues']['new_samples'][0]
    assert sample['version']=='3' and sample['source_row']==99 and sample['fields']['SampFromDepth']==100.5
    assert data['totals']['new_samples']==1 and data['export_ready']
    restored_edit={**change(column='SampFromDepth',before=100,after=100.5),'sheet':'Sample Dispatch','source_row':99}
    data=result(jobs=[job],samples=[row],changes=[restored_edit])
    assert data['totals']['changed_cells']==0 and data['totals']['new_samples']==1
    row['dispatch_count']=4
    data=result(jobs=[job],samples=[row])
    assert data['totals']['new_samples']==0 and not data['export_ready']
    assert data['review_reasons'][0]['code']=='sample_addition_evidence'


def test_weekly_prepared_receipt_is_not_claimed_as_upload_and_new_import_is_explicit():
    prepared=datetime(2026,12,1,4,30,tzinfo=timezone.utc)
    receipt=dict(site_name=SITE,import_id=I,prepared_at=prepared,snapshot_sha256='b'*64)
    data=result(export_receipts=[receipt])['libraries'][0]
    assert data['last_export_prepared_at']==prepared and data['next_export_due_at']==prepared+timedelta(days=7)
    assert not data['new_import_since_export'] and data['export_cadence_tracked']
    changed=result(jobs=[library('new-import')],export_receipts=[receipt])['libraries'][0]
    assert changed['new_import_since_export'] and changed['last_export_import_id']==I
    assert 'uploaded_at' not in changed


def test_export_reminder_due_only_when_never_prepared_seven_days_or_new_import():
    prepared=datetime(2026,12,1,4,30,tzinfo=timezone.utc)
    receipt=dict(site_name=SITE,import_id=I,prepared_at=prepared)
    assert review.library_export_status(library(),now=prepared)['due']
    assert not review.library_export_status(library(),receipt=receipt,now=prepared+timedelta(days=7,seconds=-1))['due']
    assert review.library_export_status(library(),receipt=receipt,now=prepared+timedelta(days=7))['due']
    assert review.library_export_status(library('new-import'),receipt=receipt,now=prepared)['due']
    assert not review.library_export_status(library(),site_count=2,receipt=receipt,now=prepared)['can_download']


def test_export_status_reads_only_site_libraries_and_receipts_under_company_scope(monkeypatch):
    calls=[]
    class Cursor:
        def __enter__(self):return self
        def __exit__(self,*a):pass
        def execute(self,sql,args=()):self.sql=sql;calls.append((sql,args))
        def fetchone(self):return {'allowed':True}
        def fetchall(self):
            if self.sql==review.ACTIVE_IMPORTS:return [library()]
            if self.sql==review.EXPORT_RECEIPTS:return []
            raise AssertionError('Export reminder queried more than libraries/receipts')
    @contextmanager
    def conn(**kwargs):
        assert kwargs=={'read_only':True}
        yield SimpleNamespace(cursor=lambda:Cursor())
    monkeypatch.setattr(review,'read_collars',lambda *a:pytest.fail('Reminder must not assemble all collars'))
    app=FastAPI();app.include_router(review.create_borehole_reconciliation_router(conn));client=TestClient(app)
    assert client.get('/borehole-library/export-status').status_code==403 and not calls
    token=current_business_scope.set(BusinessScope(W,read_projects=(P,)))
    try:
        response=client.get('/borehole-library/export-status?site=Ironbark%20No.1')
        assert response.status_code==200 and response.headers['Cache-Control']=='no-store'
        data=response.json()
        assert data['workspace_id']==W and data['site']==SITE and data['libraries'][0]['due']
        assert data['libraries'][0]['can_download'] and data['libraries'][0]['last_export_prepared_at'] is None
        assert calls[1:]==[(review.ACTIVE_IMPORTS,(W,SITE,SITE)),(review.EXPORT_RECEIPTS,(W,SITE,SITE))]
        assert client.get('/borehole-library/export-status?site=invalid').status_code==400
    finally:current_business_scope.reset(token)


def test_scope_required_company_parameters_readonly_route_and_bounds(monkeypatch):
    calls=[]
    class Cursor:
        def __enter__(self):return self
        def __exit__(self,*a):pass
        def execute(self,sql,args=()):self.sql=sql;calls.append((sql,args))
        def fetchone(self):return {'allowed':True}
        def fetchall(self):return [library()] if self.sql==review.ACTIVE_IMPORTS else []
    @contextmanager
    def conn(**kwargs):
        assert kwargs=={'read_only':True}
        yield SimpleNamespace(cursor=lambda:Cursor())
    def collars(cur,workspace):
        assert workspace==W
        return []
    monkeypatch.setattr(review,'read_collars',collars)
    app=FastAPI();app.include_router(review.create_borehole_reconciliation_router(conn));client=TestClient(app)
    assert client.get('/borehole-library/reconciliation').status_code==403
    assert not calls
    scope=BusinessScope(W,read_projects=(P,),read_campaigns=('campaign',))
    token=current_business_scope.set(scope)
    try:
        response=client.get('/borehole-library/reconciliation?site=Ironbark%20No.1&limit=2')
        assert response.status_code==200 and response.headers['Cache-Control']=='no-store'
        assert response.json()['workspace_id']==W
        assert current_business_scope.get()==scope
        for sql,args in calls[1:]:
            assert W in args and 'workspace_id' in sql
            assert not any(word in sql.upper() for word in ['INSERT INTO','UPDATE ','DELETE FROM','SET ROLE'])
        assert client.get('/borehole-library/reconciliation?site=bad').status_code==400
        assert client.get('/borehole-library/reconciliation?limit=501').status_code==422
    finally:current_business_scope.reset(token)


def test_snapshot_fingerprint_changes_with_saved_values_and_receipt_hashes_exact_bytes():
    columns={'Borehole Header':['Borehole','Elevation']}
    def build(elevation):
        output=io.BytesIO();digest=sha256()
        counts=write_workbook(output,columns,[dict(sheet='Borehole Header',fields={'Borehole':'IB458C','Elevation':elevation})],snapshot=digest)
        return output,counts,digest.hexdigest()
    output,counts,digest=build(123)
    assert digest!=build(124)[2] and digest==build(123)[2]
    captured=[]
    class Cursor:
        def execute(self,sql,args):captured.append((sql,args))
        def fetchone(self):return {'id':'receipt','prepared_at':'2026-12-08T01:00:00Z'}
    record_export_prepared(Cursor(),library(),output,counts,digest)
    args=captured[0][1]
    assert args[1]==sha256(output.getvalue()).hexdigest() and args[2]==digest
    assert args[3].adapted==counts and args[4]==I and output.tell()==0
