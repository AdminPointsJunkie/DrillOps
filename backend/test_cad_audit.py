from copy import deepcopy
import json
import hashlib
import pytest
from cad_audit import (parse_audit, cad_metrics, SOURCES, LEGACY, PROFILES, profile_for_site,
                       select_latest_cad_records, cad_collar_fields, invalidate_cad_freshness, refresh_visible_cad)


def fixture(site='ironbark'):
    profile=PROFILES[site];sources=profile['sources']
    run='C:/DrillOps/runs/20260101_test'
    xyz=dict(x=620000.0,y=7590000.0,z=321.0)
    hole='CD1700C' if site=='carborough' else 'IB458C'
    collar=dict(bore=hole,status='PASS',issues=[],survey=deepcopy(xyz),master=deepcopy(xyz),cad=dict(**xyz,handle='A1'))
    gas=dict(bore=hole,status='PASS',issues=[],expectedMetricLabel=profile['gas_metric'],expectedRegisterValue=4.23,plot=dict(value=4.23,handle='A2'))
    inputs={k:dict(path=run+'/source-copies/'+v.rsplit('/',1)[-1],sha256='a'*64) for k,v in sources.items() if k not in ('baseDwg','gasDwg')}
    inputs.update({k.replace('Dwg','Dxf'):dict(path=run+'/source-copies/'+v.rsplit('/',1)[-1][:-4]+'.dxf',sha256='d'*64) for k,v in sources.items() if k in ('baseDwg','gasDwg')})
    report=dict(site=site,masterSheet=profile['master_sheet'],generatedAt='2026-01-01T01:00:00Z',inputs=inputs,
                collar=dict(rows=[collar],rowCount=1),gas=dict(rows=[gas],rowCount=1))
    meta=dict(runId='20260101_test',site=site,siteName=profile['site'],generatedAt='2026-01-01T01:01:00Z',allAnalysisUsedLocalCopies=True,sourceFilesUnchanged=True,
              sources=[dict(Role=k,Source='H:/'+p,Copy=run+'/source-copies/'+p.rsplit('/',1)[-1],CopyHash='a'*64,SourceHashBefore='a'*64,HashVerified=True) for k,p in sources.items()],
              collar=dict(finalPickupBores=1),gas=dict(registerBores=1),report=run+'/audit.xlsx')
    if site=='carborough':
        inputs['master']=dict(path=run+'/source-copies/Master Borehole Spreadsheet.xlsx',sha256='c'*64)
        meta['masterLocalConversion']=dict(sourceFormat='.xls',auditFormat='.xlsx',auditCopy=inputs['master']['path'],auditCopyHash='c'*64)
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
        if role=='master' and meta.get('masterLocalConversion'):
            conversion=meta['masterLocalConversion']
            item.update(analysis_input_path=conversion['auditCopy'],analysis_input_sha256=conversion['auditCopyHash'])
        inputs.append(item)
    manifest=dict(format='drillops-cad-audit/v1',run_id=meta['runId'],generated_at=meta['generatedAt'],completed=True,inputs=inputs,
                  files={k:dict(name=n,sha256=hashlib.sha256(v).hexdigest()) for k,n,v in zip(('audit','metadata','verification'),('combined-audit.json','run-metadata.json','verification.json'),raw)},
                  engine=dict(version='1.0.0',files=[dict(name='audit_combined.mjs',sha256='e'*64)]))
    if report['site']=='carborough':manifest.update(profile='carborough',site='carborough',site_name='Carborough Downs')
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
    def __init__(self,sources):self.sources=[{'site':'Ironbark',**s} for s in sources];self.calls=[]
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
    assert params[0]=='company-a' and 'i.workspace_id=%s' in sql
    assert 'ironbark' in params[1] and 'carboroughdowns' in params[1] and 'p.workspace_id=i.workspace_id' in sql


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


@pytest.mark.parametrize('name',['carborough','Carborough Downs','CarboroughDowns','CDOWNS'])
def test_profile_resolves_explicit_carborough_site_aliases(name):
    profile=profile_for_site(name)
    assert profile['key']=='carborough' and profile['site']=='Carborough Downs'
    assert profile['master_sheet']=='CDJV All Holes Final' and profile['gas_metric']=='Weighted average'
    with pytest.raises(ValueError):profile_for_site('CD1700C')


def test_carborough_binds_original_xls_and_converted_analysis_separately():
    parsed=parse(fixture('carborough'),{k:'a'*64 for k in SOURCES})
    assert parsed['profile']=='carborough' and parsed['site']=='Carborough Downs'
    assert parsed['manifest_bound'] and all(r['status']=='Passed' for r in parsed['records'])
    assert parsed['source_hashes']['master']=='a'*64
    assert parsed['source_metadata']['masterLocalConversion']['auditCopyHash']=='c'*64
    assert parsed['records'][0]['fields']['Drawing']=='CD6001 BHBasemap.dwg'
    assert parsed['records'][1]['fields']['Drawing']=='CD6015 Gas Compliance Results.dwg'
    assert parsed['records'][1]['fields']['Gas metric']=='Weighted average'
    assert all(r['metrics']['site']=='Carborough Downs' and r['hole_id']=='CD1700C' for r in parsed['records'])
    assert parsed['filename'].startswith('Carborough Downs CAD audit')


def test_new_ironbark_display_label_keeps_canonical_database_site():
    raw,manifest=bundle();manifest.update(profile='ironbark',site='ironbark',site_name='Ironbark')
    parsed=parse_audit(*raw,{k:'a'*64 for k in SOURCES},json.dumps(manifest).encode())
    assert parsed['site']=='Ironbark No.1' and parsed['profile']=='ironbark'
    assert all(r['status']=='Passed' for r in parsed['records'])


@pytest.mark.parametrize('site',['ironbark','carborough'])
def test_audit_calendar_date_and_year_use_brisbane_while_ordering_stays_utc(site):
    parts=fixture(site)
    parts[0]['generatedAt']='2025-12-31T15:00:00Z'
    parts[1]['generatedAt']='2025-12-31T15:01:00Z'
    parsed=parse(parts,{k:'a'*64 for k in SOURCES})
    assert parsed['generated_at']=='2025-12-31T15:00:00+00:00'
    assert all(r['record_date']=='2026-01-01' and r['year']=='2026' for r in parsed['records'])
    assert all(r['metrics']['audit_at']=='2025-12-31T15:00:00+00:00' for r in parsed['records'])


@pytest.mark.parametrize('mutation',[
    lambda m:m.pop('profile'),lambda m:m.pop('site'),
    lambda m:m.update(profile='ironbark'),lambda m:m.update(site='ironbark'),
    lambda m:m.update(site_name='Ironbark No.1'),
    lambda m:m['inputs'][0].pop('analysis_input_path'),
    lambda m:m['inputs'][0].pop('analysis_input_sha256'),
    lambda m:m['inputs'][0].update(analysis_input_sha256='b'*64),
    lambda m:m['inputs'][0].update(analysis_input_path='C:/DrillOps/runs/old/source-copies/Master.xlsx'),
])
def test_carborough_manifest_rejects_wrong_site_or_unbound_conversion(mutation):
    raw,manifest=bundle(fixture('carborough'));mutation(manifest)
    with pytest.raises(ValueError):parse_audit(*raw,{},json.dumps(manifest).encode())


@pytest.mark.parametrize('mutation',[
    lambda r,m,v:m.update(site='ironbark'),
    lambda r,m,v:m.update(siteName='Ironbark No.1'),
    lambda r,m,v:r.update(masterSheet='All Holes Final'),
    lambda r,m,v:r.pop('masterSheet'),
    lambda r,m,v:m['masterLocalConversion'].update(auditCopyHash='b'*64),
    lambda r,m,v:m['masterLocalConversion'].update(sourceFormat='.xlsx'),
])
def test_carborough_report_and_completion_must_agree_on_profile_and_conversion(mutation):
    parts=fixture('carborough');mutation(*parts)
    with pytest.raises(ValueError):parse(parts)


def test_original_xls_hash_drives_freshness_not_converted_xlsx_hash():
    parsed=parse(fixture('carborough'),{k:('c'*64 if k=='master' else 'a'*64) for k in SOURCES})
    assert parsed['records'][0]['status']=='Source changed — rerun'
    assert parsed['records'][1]['status']=='Passed'
    legacy=parse(fixture('carborough'),{k:'a'*64 for k in SOURCES},bound=False)
    assert all(r['status']==LEGACY for r in legacy['records'])


def test_carborough_gas_basis_cannot_silently_become_ironbark_highest_sample():
    parts=fixture('carborough');parts[0]['gas']['rows'][0]['expectedMetricLabel']='Highest sample'
    row=parse(parts,{k:'a'*64 for k in SOURCES})['records'][1]
    assert row['status']=='Review matching' and 'basis' in row['metrics']['detail']


def test_carborough_suffixes_and_site_snapshots_remain_distinct():
    parts=fixture('carborough')
    for group,count_key in [('collar','finalPickupBores'),('gas','registerBores')]:
        row=deepcopy(parts[0][group]['rows'][0]);row['bore']='CD1700CSTK'
        parts[0][group]['rows'].append(row);parts[0][group]['rowCount']=2;parts[1][group][count_key]=2
    cd=parse(parts,{k:'a'*64 for k in SOURCES})['records']
    assert {r['hole_id'] for r in cd}=={'CD1700C','CD1700CSTK'}
    ib=parse(hashes={k:'a'*64 for k in SOURCES})['records']
    for r in ib:r['hole_id']='CD1700C' # Identity still includes the explicitly recorded site.
    for r in cd:r['metrics']['audit_at']='2026-02-01T00:00:00+00:00'
    selected=select_latest_cad_records(ib+cd)
    assert len(selected)==6
    assert {r['metrics']['site'] for r in selected}=={'Ironbark No.1','Carborough Downs'}
    assert len(cad_collar_fields(ib+cd))==3


def test_source_invalidation_is_explicitly_site_scoped_and_defaults_to_ironbark():
    ib=parse(hashes={k:'a'*64 for k in SOURCES})['records']
    cd=parse(fixture('carborough'),{k:'a'*64 for k in SOURCES})['records']
    assert [r['metrics']['site'] for r in invalidate_cad_freshness(ib+cd,'master','b'*64)]==['Ironbark No.1']
    assert [r['metrics']['site'] for r in invalidate_cad_freshness(ib+cd,'master','b'*64,site='carborough')]==['Carborough Downs']


def test_read_overlay_selects_latest_dependency_per_site_across_project_aliases():
    rows=parse(hashes={k:'a'*64 for k in SOURCES})['records']+parse(fixture('carborough'),{k:'a'*64 for k in SOURCES})['records']
    cur=ReadOnlySources([
        dict(site='Ironbark',kind='boreholes',sha256='a'*64,created_at='2026-02-01T00:00:00Z',id=1),
        dict(site='Ironbark No.1',kind='boreholes',sha256='b'*64,created_at='2026-03-01T00:00:00Z',id=2),
        dict(site='CarboroughDowns',kind='gas',sha256='b'*64,created_at='2026-02-01T00:00:00Z',id=3),
        dict(site='CDOWNS',kind='gas',sha256='a'*64,created_at='2026-03-01T00:00:00Z',id=4),
    ])
    result=refresh_visible_cad(cur,rows,'company-a')
    assert [r['status'] for r in result]==['Source changed — rerun','Passed','Passed','Passed']
    assert all(r['status']=='Passed' for r in rows)
