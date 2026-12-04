"""Collar decisions resolve reviewed differences, never erase source history."""
from copy import deepcopy
from types import SimpleNamespace
import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from business_platform import current_business_scope
import borehole_collars as c

W='00000000-0000-4000-a000-000000000001'
P='00000000-0000-4000-a000-000000000002'
I='00000000-0000-4000-a000-000000000003'
SITE='Ironbark No.1'


def headers():
    return [dict(import_id=I,source_project='IB',borehole='IB458',version=str(v),source_row=v,
                 business_project_id=P,site_name=SITE,fields={'Easting':100,'BoreholePurpose1':'GC',
                 'BoreholePurpose2':'TG','BoreholePurpose3':None,'BoreholePurpose4':None,'StartDate':None}) for v in (1,2)]


def plans():
    return [dict(id=1,hole_id='IB458',site_name=SITE,business_project_id=P,easting=101,status='Planned')]


def build(cells=(),hs=None,ps=None):
    return c.apply_collar_cells(c.assemble_collars(headers() if hs is None else hs,plans() if ps is None else ps,[],[]),cells)


def cell(column='Easting',value=100,basis=None,**extra):
    return dict(site_name=SITE,borehole='IB458',column_name=column,value=value,revision=1,
                basis=basis or [dict(value=100,source='1Point'),dict(value=101,source='Plan')],**extra)


def test_resolving_one_field_preserves_sources_and_flags_new_values():
    original=build()[0]
    resolved=build([cell()])[0]
    assert 'Easting' in original['conflicts'] and 'Easting' not in resolved['conflicts']
    assert 'field differences' not in resolved['fields']['Checks']
    assert resolved['sources']==original['sources']
    assert resolved['provenance']['Easting']=='DrillOps edit'
    changed=plans();changed[0]['easting']=102
    reviewed=build([cell()],ps=changed)[0]
    assert reviewed['conflicts']['Easting']==[dict(value=100,source='DrillOps edit'),dict(value=102,source='Plan')]
    assert reviewed['cell_tokens']['Easting']!=resolved['cell_tokens']['Easting']
    assert c.select_collars([resolved],differences=True)==[resolved]  # Other checks (multiple versions) remain.


def test_blank_override_and_date_changes_recheck_header_requirement():
    assert build([cell(value=None)])[0]['fields']['Easting'] is None
    row=build([cell('Start date','2026-12-01',[])],hs=[])[0]
    assert row['header_required'] and row['fields']['Status']=='Started'
    assert 'No 1Point header imported' in row['fields']['Checks']


def test_removal_is_reversible_and_scoped_to_site_and_hole():
    hs=headers()+[{**headers()[0],'borehole':'IB458C'}, {**headers()[0],'site_name':'Carborough Downs'}]
    rows=build([cell('__removed__',True,[])],hs=hs)
    assert len(c.select_collars(rows))==2
    removed=c.select_collars(rows,removed=True)
    assert len(removed)==1 and removed[0]['fields']['Borehole']=='IB458'
    restored=build([cell('__removed__',False,[],revision_unused=None)],hs=hs)
    assert len(c.select_collars(restored))==3
    assert all('__removed__' not in r['fields'] for r in rows)


def test_categories_use_name_and_purpose_and_allow_manual_choices():
    hs=[{**headers()[0],'borehole':hole,'fields':fields} for hole,fields in [
        ('IB458',{}),('IB-GR18',{}),('SIS01V',{}),('IB-SV01 (TUBE BUNDLE)',{}),
        ('OTHER',{'BoreholePurpose1':'SIS Vertical Production Well'}),('FLY IN DAY',{})]]
    rows=build(hs=hs,ps=[])
    cats={r['fields']['Borehole']:r['fields']['Hole category'] for r in rows}
    assert cats=={'IB458':'Exploration','IB-GR18':'Gas Riser','SIS01V':'SIS',
                 'IB-SV01 (TUBE BUNDLE)':'Service Hole','OTHER':'SIS','FLY IN DAY':'Other'}
    assert len(c.select_collars(rows,category='without-sis'))==4
    assert c.select_collars(build([cell('Hole category','SIS',[])]),category='without-sis')==[]


@pytest.fixture
def api(monkeypatch):
    stored={};patches={};calls=[];audit=[]
    class Conn:
        def __enter__(self):return self
        def __exit__(self,*args):pass
        def cursor(self):return self
        def execute(self,sql,args=()):
            calls.append((sql,args));self.revision=1
            if 'INSERT INTO borehole_collar_cells' in sql:
                wid,pid,site,hole=args[:4]
                if "'__removed__'" in sql:
                    col='__removed__';value=args[4].adapted;basis=[]
                    self.revision=stored.get(col,{}).get('revision',0)+1
                else:
                    col,value,basis,self.revision=args[4],args[5].adapted,args[6].adapted,args[7]
                stored[col]=dict(site_name=site,borehole=hole,column_name=col,value=value,basis=basis,revision=self.revision)
        def fetchone(self):return dict(revision=self.revision)
    def read(cur,wid):
        assert wid==W
        hs=deepcopy(headers())
        for h in hs:
            edits={col:data for (row,col),data in patches.items() if row==h['source_row']}
            h['fields'].update({col:v['value'] for col,v in edits.items()})
            h['revisions']={col:v['revision'] for col,v in edits.items()}
            h['corrected_columns']=list(edits)
        return build(stored.values(),hs=hs)
    def save(cur,request,body):
        key=(body.source_row,body.column)
        if patches.get(key,{}).get('revision',0)!=body.expected_revision:raise HTTPException(409,'Stale source cell')
        patches[key]=dict(value=body.value,revision=body.expected_revision+1)
    monkeypatch.setattr(c,'read_collars',read)
    monkeypatch.setattr(c,'save_cell',save)
    monkeypatch.setattr(c,'record_audit_event',lambda *a,**kw:audit.append(kw))
    app=FastAPI();app.include_router(c.create_borehole_collars_router(Conn))
    scope=current_business_scope.set(SimpleNamespace(workspace_id=W,admin=True,write_projects=()))
    try:
        with TestClient(app) as client:yield client,stored,patches,calls,audit
    finally:current_business_scope.reset(scope)


def getrow(client):return client.get('/borehole-library/collars').json()['rows'][0]


def edit(client,row,column,value,token=None):
    return client.patch('/borehole-library/collars/cell',json=dict(site=SITE,borehole='IB458',column=column,value=value,
                expected_token=token or row['cell_tokens'].get(column,'x'*64)))


def test_edit_refresh_clears_difference_mirrors_all_versions_and_rejects_stale(api):
    client,stored,patches,calls,audit=api
    row=getrow(client)
    result=edit(client,row,'Easting','102.25')
    assert result.status_code==200
    assert len(patches)==2 and all(p['value']==102.25 for p in patches.values())
    assert 'Easting' not in getrow(client)['conflicts']
    assert client.get('/borehole-library/collars').json()['summary']['differences']==0
    assert edit(client,row,'Easting',200).status_code==409
    assert audit[-1]['details']['before']==100 and audit[-1]['details']['after']==102.25
    assert all(not k.startswith('_') for k in getrow(client))


def test_invalid_values_readonly_and_scope_are_enforced(api):
    client,stored,patches,calls,audit=api;row=getrow(client)
    for col,value in [('Easting','NaN'),('Start date','31/02/2026'),('Planned depth (m)',-5),('Zone',100),('Hole category','made up')]:
        assert edit(client,row,col,value).status_code==400,(col,value)
    assert edit(client,row,'Campaign','renamed').status_code==400
    assert stored=={} and patches=={}
    current_business_scope.set(SimpleNamespace(workspace_id=W,admin=False,write_projects=()))
    assert getrow(client)['editable_columns']==[]
    assert edit(client,row,'Easting',120).status_code==403
    current_business_scope.set(None)
    assert edit(client,row,'Easting',120).status_code==403


def test_purposes_do_not_leave_old_secondary_codes_in_export(api):
    client,stored,patches,calls,audit=api
    assert edit(client,getrow(client),'Purpose','GC / CQ').status_code==200
    assert len(patches)==8
    assert patches[(1,'BoreholePurpose2')]['value']=='CQ'
    assert patches[(2,'BoreholePurpose4')]['value'] is None


def test_closeout_columns_save_without_adding_columns_to_onepoint_export(api):
    client,stored,patches,calls,audit=api
    options=client.get('/borehole-library/collars').json()['field_options']
    assert options['Basemap updated']==['','Yes','No','Not applicable']
    assert edit(client,getrow(client),'Basemap updated','Yes').status_code==200
    assert getrow(client)['fields']['Basemap updated']=='Yes'
    assert edit(client,getrow(client),'Basemap updated','arbitrary').status_code==400
    assert edit(client,getrow(client),'Borehole folder','H:/Example/IB458').status_code==200
    assert stored['Borehole folder']['value']=='H:/Example/IB458'
    assert not patches


def test_remove_restore_updates_filtered_count_without_deleting_source(api):
    client,stored,patches,calls,audit=api;row=getrow(client)
    body=dict(site=SITE,borehole='IB458',removed=True,expected_token=row['row_token'])
    result=client.patch('/borehole-library/collars/row',json=body)
    assert result.status_code==200
    assert client.get('/borehole-library/collars').json()['total']==0
    removed=client.get('/borehole-library/collars?removed=true').json()
    assert removed['total']==1 and removed['summary']['holes']==0
    assert edit(client,row,'Easting',123).status_code==409
    assert client.patch('/borehole-library/collars/row',json=body).status_code==409
    assert client.patch('/borehole-library/collars/row',json={**body,'removed':False,'expected_token':result.json()['row_token']}).status_code==200
    assert client.get('/borehole-library/collars').json()['total']==1
    assert not patches and not any('DELETE' in sql for sql,args in calls)
