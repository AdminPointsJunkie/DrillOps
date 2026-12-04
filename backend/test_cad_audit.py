from copy import deepcopy
import json
import hashlib
import pytest
from cad_audit import (parse_audit, cad_metrics, SOURCES, LEGACY,
                       select_latest_cad_records, cad_collar_fields, invalidate_cad_freshness, refresh_visible_cad)


def fixture():
    run='C:/DrillOps/runs/20260101_test'
    xyz=dict(x=620000.0,y=7590000.0,z=321.0)
    collar=dict(bore='IB458C',status='PASS',issues=[],survey=deepcopy(xyz),master=deepcopy(xyz),cad=dict(**xyz,handle='A1'))
    gas=dict(bore='IB458C',status='PASS',issues=[],expectedRegisterValue=4.23,plot=dict(value=4.23,handle='A2'))
    inputs={k:dict(path=run+'/source-copies/'+v.rsplit('/',1)[-1],sha256='a'*64) for k,v in SOURCES.items() if k not in ('baseDwg','gasDwg')}
    inputs.update({k.replace('Dwg','Dxf'):dict(path=run+'/source-copies/'+v.rsplit('/',1)[-1][:-4]+'.dxf',sha256='d'*64) for k,v in SOURCES.items() if k in ('baseDwg','gasDwg')})
    report=dict(site='ironbark',generatedAt='2026-01-01T01:00:00Z',inputs=inputs,
                collar=dict(rows=[collar],rowCount=1),gas=dict(rows=[gas],rowCount=1))
    meta=dict(runId='20260101_test',generatedAt='2026-01-01T01:01:00Z',allAnalysisUsedLocalCopies=True,sourceFilesUnchanged=True,
              sources=[dict(Role=k,Source='H:/'+p,Copy=run+'/source-copies/'+p.rsplit('/',1)[-1],CopyHash='a'*64,SourceHashBefore='a'*64,HashVerified=True) for k,p in SOURCES.items()],
              collar=dict(finalPickupBores=1),gas=dict(registerBores=1),report=run+'/audit.xlsx')
    verified=dict(workbook=run+'/audit.xlsx',allCellsVerified=True,formulaErrors=[],sheets=[dict(name=s) for s in
        ['Summary','Collar Exceptions','Collar All','Gas Exceptions','Gas All','Source Quality','Audit Basis']])
    return report,meta,verified


def bundle(parts=None):
    report,meta,verified=parts or fixture()
    raw=[json.dumps(v).encode() for v in (report,meta,verified)]
    inputs=[]
    for source in meta['sources']:
        role=source['Role']
        item=dict(role=role,path=source['Source'],sha256=source['CopyHash'],copy_path=source['Copy'],copy_sha256=source['CopyHash'])
        if role in ('baseDwg','gasDwg'):
            dxf=report['inputs'][role.replace('Dwg','Dxf')]
            item.update(dxf_path=dxf['path'],dxf_sha256=dxf['sha256'])
        inputs.append(item)
    manifest=dict(format='drillops-cad-audit/v1',run_id=meta['runId'],generated_at=meta['generatedAt'],completed=True,inputs=inputs,
                  files={k:dict(name=n,sha256=hashlib.sha256(v).hexdigest()) for k,n,v in zip(('audit','metadata','verification'),('combined-audit.json','run-metadata.json','verification.json'),raw)},
                  engine=dict(version='1.0.0',files=[dict(name='audit_combined.mjs',sha256='e'*64)]))
    return raw,manifest


def parse(parts=None,hashes=None,bound=True):
    raw,manifest=bundle(parts)
    return parse_audit(*raw,hashes,json.dumps(manifest).encode() if bound else None)


def test_verified_audit_preserves_evidence_and_exact_suffix():
    p=parse(hashes={k:'a'*64 for k in SOURCES})
    assert len(p['records'])==2 and all(r['status']=='Passed' for r in p['records'])
    assert all(r['hole_id']=='IB458C' for r in p['records'])
    assert p['replace_all'] and p['records'][0]['metrics']['evidence']['bore']=='IB458C'
    assert p['manifest_bound'] and p['records'][0]['metrics']['source_hashes']['baseDwg']=='a'*64
    assert {m['id'] for m in cad_metrics(p['records'])}=={'cad-collar','cad-gas'}


def test_changed_sources_and_ambiguous_matches_cannot_count_as_passes():
    parts=fixture();parts[0]['gas']['rows'][0]['issues']=[dict(severity='Medium',issue='Spatial link is ambiguous')]
    p=parse(parts,{k:('b'*64 if k=='master' else 'a'*64) for k in SOURCES})
    assert [r['status'] for r in p['records']]==['Source changed — rerun','Review matching']
    assert all(m['counts']['unknown']==1 and m['counts']['complete']==0 for m in cad_metrics(p['records']))
    unchecked=parse();assert all(r['status']=='Sources not rechecked' for r in unchecked['records'])


def test_legacy_without_manifest_can_never_be_current_pass():
    p=parse(hashes={k:'a'*64 for k in SOURCES},bound=False)
    assert not p['manifest_bound'] and all(r['status']==LEGACY for r in p['records'])
    assert all(m['counts']['complete']==0 for m in cad_metrics(p['records']))


@pytest.mark.parametrize('which',[0,1,2])
def test_manifest_binds_original_bytes_including_whitespace(which):
    raw,manifest=bundle()
    raw[which]+=b'\n'
    with pytest.raises(ValueError,match='Manifest checksum'):
        parse_audit(*raw,{k:'a'*64 for k in SOURCES},json.dumps(manifest).encode())


@pytest.mark.parametrize('mutation',[
    lambda m:m.update(run_id='a_different_run'),
    lambda m:m.update(generated_at='2026-01-01T01:00:30Z'),
    lambda m:m['inputs'][3].update(dxf_sha256='f'*64),
    lambda m:m['inputs'][3].update(copy_sha256='f'*64),
    lambda m:m['inputs'][3].update(dxf_path='C:/DrillOps/runs/old/source-copies/other.dxf'),
    lambda m:m['inputs'][0].update(copy_path='C:/DrillOps/runs/old/source-copies/source.xlsx'),
    lambda m:m['inputs'][0].update(path='C:/elsewhere/source.xlsx'),
    lambda m:m['inputs'][0].update(role='gasDwg'),
    lambda m:m['engine'].update(files=[]),
])
def test_manifest_rejects_mixed_drawing_runs_and_source_provenance(mutation):
    raw,manifest=bundle();mutation(manifest)
    with pytest.raises(ValueError):parse_audit(*raw,{},json.dumps(manifest).encode())


def test_rehashed_bundle_cannot_hide_paths_from_another_run():
    parts=fixture()
    parts[0]['inputs']['baseDxf']['path']=parts[0]['inputs']['baseDxf']['path'].replace('20260101_test','old_run')
    with pytest.raises(ValueError,match='Drawing export'):parse(parts)
    parts=fixture();parts[1]['sources'][0]['Copy']=parts[1]['sources'][0]['Copy'].replace('source-copies/','source-copies/../')
    with pytest.raises(ValueError,match='traversal'):parse(parts)


@pytest.mark.parametrize('group,key,value',[
    ('collar','cad',None),('collar','master',dict(x=1,y=2,z='Infinity')),
    ('gas','plot',None),('gas','expectedRegisterValue',None),('gas','expectedRegisterValue',True),
])
def test_pass_requires_finite_numeric_evidence(group,key,value):
    parts=fixture();parts[0][group]['rows'][0][key]=value
    parsed=parse(parts,{k:'a'*64 for k in SOURCES})
    row=next(r for r in parsed['records'] if r['metrics']['group']==group)
    assert row['metrics']['state']=='unknown' and 'missing or invalid' in row['metrics']['detail']


def test_numeric_evidence_can_contradict_a_pass_label_without_losing_raw_evidence():
    parts=fixture();parts[0]['collar']['rows'][0]['cad']['x']+=0.02
    parsed=parse(parts,{k:'a'*64 for k in SOURCES});row=parsed['records'][0]
    assert row['status']=='Exceptions' and row['metrics']['evidence']['status']=='PASS'
    parts=fixture();parts[0]['collar']['rows'][0]['cad']['x']+=0.01
    assert parse(parts,{k:'a'*64 for k in SOURCES})['records'][0]['status']=='Passed'


def test_unrecognized_finding_severity_remains_review():
    parts=fixture();parts[0]['gas']['rows'][0]['issues']=[dict(issue='Engine reported a new finding',severity='New severity')]
    assert parse(parts,{k:'a'*64 for k in SOURCES})['records'][1]['status']=='Review matching'


@pytest.mark.parametrize('mutation',[
    lambda r,m,v:m.update(sourceFilesUnchanged=False),
    lambda r,m,v:m.update(generatedAt='2025-12-31T01:00:00Z'),
    lambda r,m,v:v.update(formulaErrors=['#REF!']),
    lambda r,m,v:v.update(workbook='different.xlsx'),
    lambda r,m,v:r['inputs']['master'].update(sha256='b'*64),
    lambda r,m,v:r['collar'].update(rowCount=2),
    lambda r,m,v:r.update(site='carborough'),
])
def test_incomplete_or_mixed_runs_are_rejected(mutation):
    parts=fixture();mutation(*parts)
    with pytest.raises(ValueError):parse(parts)


def test_latest_audit_replaces_old_population_and_latest_source_check_wins():
    old=parse(hashes={k:'a'*64 for k in SOURCES})['records']
    newer=deepcopy(old)
    for r in newer:r['hole_id']='IB459';r['metrics']['audit_at']='2026-02-01T00:00:00+00:00'
    metrics=cad_metrics(old+newer+newer)
    assert all(m['total']==1 and m['holes'][0]['hole']=='IB459' for m in metrics)


def test_snapshot_selected_before_filtering_cannot_resurrect_omitted_holes():
    old=parse(hashes={k:'a'*64 for k in SOURCES})['records'];new=deepcopy(old)
    for r in new:
        r['hole_id']='IB459';r['metrics'].update(audit_at='2026-02-01T00:00:00Z',run_id='new')
    snapshot=select_latest_cad_records(old+new)
    assert cad_metrics([r for r in snapshot if r['hole_id']=='IB458C'])==[]


def test_empty_group_in_latest_combined_run_supersedes_old_group():
    old=parse(hashes={k:'a'*64 for k in SOURCES})['records'];new=deepcopy(old[:1])
    new[0]['metrics'].update(audit_at='2026-02-01T00:00:00Z',run_id='new')
    selected=select_latest_cad_records(old+new)
    assert len(selected)==1 and selected[0]['metrics']['group']=='collar'


def test_site_company_boundaries_and_latest_freshness_check_are_preserved():
    records=parse(hashes={k:'a'*64 for k in SOURCES})['records']
    for r in records:r.update(workspace_id='a',project_id=1)
    newer=deepcopy(records)
    for r in newer:
        r.update(project_id=2,status='Source changed — rerun')
        r['metrics'].update(checked_at='2027-01-01T00:00:00Z',source_check='Source changed',state='unknown')
    other=deepcopy(records)
    for r in other:r.update(workspace_id='b')
    selected=select_latest_cad_records(records+newer+other)
    assert len(selected)==4
    assert all(r['status']=='Source changed — rerun' for r in selected if r['workspace_id']=='a')
    assert all(r['status']=='Passed' for r in selected if r['workspace_id']=='b')


def test_collar_fields_use_one_source_with_worst_dependency_state():
    records=parse(hashes={k:('b'*64 if k=='gasDwg' else 'a'*64) for k in SOURCES})['records']
    derived=cad_collar_fields(records)
    assert len(derived)==1
    assert derived[0]['fields']=={'CAD collar QAQC':'Passed','CAD gas QAQC':'Source changed — rerun','CAD audit date':'2026-01-01','CAD source check':'Source changed'}
    assert len(derived[0]['records'])==2


def test_refresh_invalidates_only_dependencies_without_mutating_originals():
    records=parse(hashes={k:'a'*64 for k in SOURCES})['records'];before=deepcopy(records)
    changed=invalidate_cad_freshness(records,'master','b'*64,'2026-12-04T00:00:00Z')
    assert records==before and len(changed)==1 and changed[0]['metrics']['group']=='collar'
    assert changed[0]['status']=='Source changed — rerun'
    assert changed[0]['metrics']['source_hashes']['master']=='a'*64
    assert changed[0]['metrics']['invalidated_by']['master']['sha256']=='b'*64
    assert invalidate_cad_freshness(records,'master','a'*64)==[]
    assert invalidate_cad_freshness(changed,'master','a'*64)==[]


def test_pre_manifest_stored_passes_are_explicit_legacy_review():
    rows=parse(hashes={k:'a'*64 for k in SOURCES})['records']
    for r in rows:r['metrics'].pop('manifest_bound')
    assert all(r['status']==LEGACY for r in select_latest_cad_records(rows))
    assert all(r['status']=='Passed' for r in rows)


class ReadOnlySources:
    def __init__(self,sources):self.sources=sources;self.calls=[]
    def execute(self,sql,params):
        # A restricted viewer must never need UPDATE rights to get true status.
        assert sql.lstrip().startswith('SELECT') and 'FOR UPDATE' not in sql
        self.calls.append((sql,params))
    def fetchall(self):return self.sources


def test_read_only_overlay_invalidates_a_readable_unwritable_destination():
    rows=parse(hashes={k:'a'*64 for k in SOURCES})['records']
    for r in rows:
        r.update(workspace_id='company-a',project_id=12)
        r['metrics']['checked_at']='2026-03-01T00:00:00+00:00'
    before=deepcopy(rows)
    source=dict(kind='boreholes',sha256='b'*64,created_at='2026-02-01T00:00:00Z')
    cur=ReadOnlySources([source])
    visible=refresh_visible_cad(cur,rows,'company-a')
    assert rows==before and visible[0]['status']=='Source changed — rerun'
    assert visible[1]['status']=='Passed'
    assert visible[0]['metrics']['freshness_overlay']
    assert visible[0]['metrics']['checked_at']==rows[0]['metrics']['checked_at']
    assert visible[0]['metrics']['invalidated_by']['master']['checked_at']=='2026-02-01T00:00:00+00:00'
    sql,params=cur.calls[0]
    assert params==('company-a',) and 'i.workspace_id=%s' in sql
    assert "lower(p.name)='ironbark'" in sql and 'p.workspace_id=i.workspace_id' in sql


@pytest.mark.parametrize('created_at,sha',[('2025-12-31T00:00:00Z','b'*64),('2026-01-01T01:00:00Z','b'*64),('2026-02-01T00:00:00Z','a'*64)])
def test_read_only_overlay_does_not_invalidate_older_equal_or_matching_sources(created_at,sha):
    rows=parse(hashes={k:'a'*64 for k in SOURCES})['records'];before=deepcopy(rows)
    cur=ReadOnlySources([dict(kind='gas',sha256=sha,created_at=created_at)])
    assert refresh_visible_cad(cur,rows,'company-a')==before


def test_read_only_overlay_obeys_site_company_and_group_and_keeps_other_rows():
    rows=parse(hashes={k:'a'*64 for k in SOURCES})['records']
    for r in rows:r['workspace_id']='company-a'
    foreign=deepcopy(rows[1]);foreign['workspace_id']='company-b'
    other_site=deepcopy(rows[1]);other_site['metrics']['site']='Carborough Downs'
    master=dict(kind='boreholes',hole_id='IB458C',fields={})
    cur=ReadOnlySources([dict(kind='gas',sha256='b'*64,created_at='2026-02-01T00:00:00Z')])
    result=refresh_visible_cad(cur,rows+[foreign,other_site,master],'company-a')
    assert [r.get('status') for r in result]==['Passed','Source changed — rerun','Passed','Passed',None]
    assert result[-1] is master
    cur=ReadOnlySources([])
    assert refresh_visible_cad(cur,[master],'company-a')==[master] and cur.calls==[]


