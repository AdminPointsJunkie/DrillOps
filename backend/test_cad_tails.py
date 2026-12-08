"""Coal seam inputs and geometry remain a separate, provenance-bound CAD result."""
from copy import deepcopy
import json
import pytest

from cad_audit import (parse_audit, cad_metrics, cad_collar_fields, select_latest_cad_records,
                       SOURCES, TAIL_FIELDS, CAD_COLUMNS)
from cad_audit import tail_set_checksum
from test_cad_audit import fixture, bundle, parse


def tail_fixture():
    report,meta,verified=fixture()
    name='IB458C_Borehole Tail Data.xlsx';role='tailWorkbook001'
    folder='H:/7. Tech Services/12. Exploration/0. 2026/9_Borehole QAQC/AutoCAd Audit/Borehole Tails'
    copy=meta['report'].rsplit('/',1)[0]+'/source-copies/'+name
    report['inputs'][role]=dict(path=copy,sha256='f'*64)
    meta['sources'].append(dict(Role=role,Source=folder+'/'+name,Copy=copy,CopyHash='f'*64,SourceHashBefore='f'*64,HashVerified=True))
    snapshot=dict(path=folder,files=[dict(name=name,role=role)])
    report['tailWorkbookSet']=deepcopy(snapshot);meta['tailWorkbookSet']=deepcopy(snapshot)
    expected=dict(seamRoofRL=120.12,seamRoofDepth=200.88,thickness=8.32,roofInterceptX=620005.123,roofInterceptY=7590002.123,roofInterceptZ=120.123)
    checks=[dict(field=k,expected=v,cad=v,status='PASS',decimals=TAIL_FIELDS[k],cadHandle='B1',cadLayer='Borehole Leichhardt Roof Intercept') for k,v in expected.items()]
    row=dict(bore='IB458C',seam='LHD',status='PASS',sourceRole=role,sourceRoles=[role],sourceFile=copy,
             expected=expected,cad=deepcopy(expected),checks=checks,issues=[])
    report['tails']=dict(supported=True,seam='LHD',rows=[row],rowCount=1,workbookErrors=[],inputWorkbookCount=1)
    meta['tails']=dict(rowCount=1,inputWorkbookCount=1,workbookErrorCount=0)
    verified['sheets'].extend(dict(name=n) for n in ('Tail All','Tail Exceptions','Tail Details','Tail Inputs'))
    return report,meta,verified


def tail_bundle(parts=None):
    parts=parts or tail_fixture();raw,manifest=bundle(parts)
    manifest['engine']['version']='1.2.1'
    manifest['tail_workbook_set']=deepcopy(parts[0]['tailWorkbookSet'])
    return raw,manifest


def tail_parse(parts=None,hashes=None):
    parts=parts or tail_fixture();raw,manifest=tail_bundle(parts)
    hashes={**{k:'a'*64 for k in SOURCES},'tailWorkbook001':'f'*64,'tailWorkbookSet':tail_set_checksum(parts[0]['tailWorkbookSet'])} if hashes is None else hashes
    return parse_audit(*raw,hashes,json.dumps(manifest).encode())


def tail_row(parsed):return next(r for r in parsed['records'] if r['metrics']['group']=='tails')


def test_tail_geometry_is_preserved_without_overwriting_the_collar():
    from borehole_collars import assemble_collars, READONLY
    from test_borehole_collars import header
    parsed=tail_parse();row=tail_row(parsed)
    assert row['status']=='Passed' and row['hole_id']=='IB458C'
    assert row['fields']['Expected roof intercept X']==620005.123
    assert row['fields']['CAD roof intercept Z']==120.123
    assert row['metrics']['evidence']['checks'][0]['cadHandle']=='B1'
    assert row['metrics']['source_hashes']=={'baseDwg':'a'*64,'tailWorkbook001':'f'*64,'tailWorkbookSet':tail_set_checksum(tail_fixture()[0]['tailWorkbookSet'])}
    fields=assemble_collars([header('IB458C',Easting=620000,Northing=7590000,Elevation=321)],[],parsed['records'],[])[0]['fields']
    assert fields['Easting']==620000 and fields['Elevation (m)']==321
    assert fields['CAD tails QAQC']=='Passed' and fields['CAD tails audit date']=='2026-01-01'
    assert 'CAD tails findings' in fields and set(CAD_COLUMNS)<=READONLY
    counts=cad_metrics(parsed['records'])[-1]['counts']
    assert {k:counts[k] for k in ('complete','incomplete','unknown')}==dict(complete=1,incomplete=0,unknown=0)


@pytest.mark.parametrize('field,delta',[('seamRoofRL',0.01),('seamRoofDepth',0.01),('thickness',0.01),('roofInterceptX',0.001),('roofInterceptY',0.001),('roofInterceptZ',0.001)])
def test_backend_recalculates_each_tail_value_even_if_engine_claims_pass(field,delta):
    parts=tail_fixture();row=parts[0]['tails']['rows'][0]
    row['cad'][field]+=delta
    next(c for c in row['checks'] if c['field']==field)['cad']=row['cad'][field]
    result=tail_row(tail_parse(parts))
    assert result['status']=='Exceptions' and result['metrics']['evidence']['status']=='PASS'


@pytest.mark.parametrize('layer',[
    'Borehole Leichhardt Roof Intercept','Borehole Leichardt Roof Intercept',
    'New Borehole Leichardt Roof Intercept',' new  borehole leichhardt roof intercept ',
])
def test_verified_roof_intercept_layer_aliases_preserve_actual_plotted_point_evidence(layer):
    parts=tail_fixture()
    for check in parts[0]['tails']['rows'][0]['checks']:
        if check['field'].startswith('roofIntercept'):check['cadLayer']=layer
    row=tail_row(tail_parse(parts))
    assert row['status']=='Passed'
    assert [c['cadLayer'] for c in row['metrics']['evidence']['checks'] if c['field'].startswith('roofIntercept')]==[layer]*3


@pytest.mark.parametrize('layer',[
    'Survey POINTS','Borehole Leichhardt Roof Intercept backup','Other Borehole Leichardt Roof Intercept',
    'Borehole Vermont Roof Intercept','',None,
])
def test_unrelated_point_layers_cannot_pass_as_coal_seam_intersections(layer):
    parts=tail_fixture()
    for check in parts[0]['tails']['rows'][0]['checks']:
        if check['field'].startswith('roofIntercept'):check['cadLayer']=layer
    row=tail_row(tail_parse(parts))
    assert row['status']=='Review matching' and 'recognized' in row['metrics']['detail']


def test_intercept_xyz_cannot_be_assembled_from_different_cad_points():
    parts=tail_fixture();parts[0]['tails']['rows'][0]['checks'][-1]['cadHandle']='ANOTHER_POINT'
    row=tail_row(tail_parse(parts))
    assert row['status']=='Review matching' and 'same plotted CAD POINT' in row['metrics']['detail']


@pytest.mark.parametrize('version',['1.2.0','1.1.1','1.2.1-beta','unknown'])
def test_earlier_or_unverified_layer_coverage_requires_rerun_without_losing_other_groups(version):
    from cad_audit import TAIL_LAYER_RERUN
    raw,manifest=tail_bundle();manifest['engine']['version']=version
    hashes={**{k:'a'*64 for k in SOURCES},'tailWorkbook001':'f'*64,'tailWorkbookSet':tail_set_checksum(tail_fixture()[0]['tailWorkbookSet'])}
    parsed=parse_audit(*raw,hashes,json.dumps(manifest).encode())
    row=tail_row(parsed)
    assert row['status']=='Review matching' and not row['metrics']['tail_layer_coverage_verified']
    assert row['metrics']['evidence']['status']=='PASS' and TAIL_LAYER_RERUN in row['metrics']['detail']
    assert TAIL_LAYER_RERUN in parsed['warnings']
    assert all(r['status']=='Passed' for r in parsed['records'] if r['metrics']['group']!='tails')


def test_new_coverage_marker_keeps_current_results_and_old_saved_rows_review_on_read():
    from cad_audit import TAIL_LAYER_RERUN
    parsed=tail_parse();row=tail_row(parsed)
    assert row['status']=='Passed' and row['metrics']['tail_layer_coverage_verified'] is True
    assert row['metrics']['engine_version']=='1.2.1'
    row['metrics'].pop('engine_version');row['metrics'].pop('tail_layer_coverage_verified')
    before=deepcopy(parsed['records'])
    selected=select_latest_cad_records(parsed['records'])
    tail=next(r for r in selected if r['metrics']['group']=='tails')
    assert tail['status']=='Review matching' and tail['metrics']['state']=='unknown'
    assert TAIL_LAYER_RERUN in tail['fields']['Findings']
    assert all(r['status']=='Passed' for r in selected if r['metrics']['group']!='tails')
    assert parsed['records']==before


@pytest.mark.parametrize('mutation',[
    lambda row:row['checks'][0].update(status='FUTURE_STATUS'),
    lambda row:row['checks'][0].update(cad=None),
    lambda row:row['checks'][0].update(expected=111),
    lambda row:row['checks'][0].update(decimals=3),
    lambda row:row['checks'].pop(),
    lambda row:row['issues'].append(dict(severity='Medium',issue='Multiple equally close intercept points')),
    lambda row:row.update(status='REVIEW'),
])
def test_ambiguous_missing_or_new_check_evidence_cannot_pass(mutation):
    parts=tail_fixture();mutation(parts[0]['tails']['rows'][0])
    assert tail_row(tail_parse(parts))['metrics']['state']=='unknown'


def test_confirmed_failure_with_other_ambiguous_checks_remains_an_exception():
    parts=tail_fixture();row=parts[0]['tails']['rows'][0]
    row.update(status='FAIL')
    row['checks'][0].update(status='REVIEW',issue='Multiple exact bore-ID labels')
    row['checks'][-1].update(status='FAIL',issue='No roof intersection POINT',cad=None)
    row['cad']['roofInterceptZ']=None
    result=tail_row(tail_parse(parts))
    assert result['status']=='Exceptions'
    assert result['metrics']['evidence']['checks'][0]['status']=='REVIEW'


def test_latest_workbook_hash_or_missing_recheck_invalidates_tail_results_only():
    for current,status in [('e'*64,'Source changed — rerun'),(None,'Sources not rechecked')]:
        hashes={k:'a'*64 for k in SOURCES}
        if current:hashes['tailWorkbook001']=current
        parsed=tail_parse(hashes=hashes)
        assert tail_row(parsed)['status']==status
        assert all(r['status']=='Passed' for r in parsed['records'] if r['metrics']['group']!='tails')


def test_current_folder_membership_is_required_even_when_all_workbook_hashes_match():
    hashes={**{k:'a'*64 for k in SOURCES},'tailWorkbook001':'f'*64}
    assert tail_row(tail_parse(hashes=hashes))['status']=='Sources not rechecked'
    hashes['tailWorkbookSet']='b'*64
    assert tail_row(tail_parse(hashes=hashes))['status']=='Source changed — rerun'


@pytest.mark.parametrize('mutation',[
    lambda r,m,v:r['inputs']['tailWorkbook001'].update(sha256='a'*64),
    lambda r,m,v:m['sources'][-1].update(Source='H:/other/IB458C_Borehole Tail Data.xlsx'),
    lambda r,m,v:m['sources'][-1].update(SourceHashBefore='a'*64),
    lambda r,m,v:m['sources'][-1].update(Copy='C:/old/source-copies/IB458C_Borehole Tail Data.xlsx'),
    lambda r,m,v:r['tails']['rows'][0].update(sourceFile='C:/other/IB458C_Borehole Tail Data.xlsx'),
    lambda r,m,v:m['tailWorkbookSet']['files'].clear(),
    lambda r,m,v:r['tails'].update(rowCount=2),
    lambda r,m,v:r['tails']['rows'][0].update(bore='CD1700C'),
    lambda r,m,v:v['sheets'].pop(),
])
def test_tail_original_copy_geometry_and_snapshot_provenance_are_all_bound(mutation):
    parts=tail_fixture();mutation(*parts)
    with pytest.raises(ValueError):tail_parse(parts)


def test_manifest_cannot_swap_folder_membership_after_audit():
    raw,manifest=tail_bundle();manifest['tail_workbook_set']['files'][0]['name']='different.xlsx'
    with pytest.raises(ValueError,match='workbook set'):parse_audit(*raw,{},json.dumps(manifest).encode())


def test_invalid_workbooks_remain_visible_and_empty_snapshots_clear_old_tail_population():
    parts=tail_fixture();row=parts[0]['tails']['rows'][0]
    row.update(status='REVIEW',expected={},cad={},checks=[],issues=[dict(severity='Medium',issue='Required LHD rows missing')])
    error=dict(sourceRole=row['sourceRole'],sourceFile=row['sourceFile'],bore=row['bore'],error='Required LHD rows missing')
    parts[0]['tails']['workbookErrors']=[error];parts[1]['tails']['workbookErrorCount']=1
    parsed=tail_parse(parts)
    assert tail_row(parsed)['status']=='Review matching' and 'Required LHD rows missing' in parsed['warnings'][0]
    # A workbook whose hole cannot be identified still appears in input warnings;
    # it must not create a false borehole or preserve yesterday's tail result.
    parts[0]['tails'].update(rows=[],rowCount=0);parts[1]['tails']['rowCount']=0
    parts[0]['generatedAt']='2026-02-01T01:00:00Z';parts[1]['generatedAt']='2026-02-01T01:01:00Z'
    newer=tail_parse(parts)
    assert len(newer['records'])==2 and newer['warnings']
    assert 'tails' in newer['records'][0]['metrics']['run_groups']
    assert not any(r['metrics']['group']=='tails' for r in select_latest_cad_records(parsed['records']+newer['records']))


def test_no_tail_workbooks_still_reports_a_bound_empty_folder_finding():
    parts=tail_fixture();r,m,_=parts
    r['inputs'].pop('tailWorkbook001');m['sources'].pop()
    r['tailWorkbookSet']['files']=[];m['tailWorkbookSet']['files']=[]
    r['tails'].update(rows=[],rowCount=0,inputWorkbookCount=0,workbookErrors=[dict(sourceRole=None,sourceFile=None,error='No XLSX workbooks found')])
    m['tails'].update(rowCount=0,inputWorkbookCount=0,workbookErrorCount=1)
    parsed=tail_parse(parts,{**{k:'a'*64 for k in SOURCES},'tailWorkbookSet':tail_set_checksum(r['tailWorkbookSet'])})
    assert parsed['warnings']==['Tail input review — workbook folder: No XLSX workbooks found']
    assert not any(r['metrics']['group']=='tails' for r in parsed['records'])


def test_legacy_and_unconfigured_carborough_never_claim_tail_coverage():
    old=parse(hashes={k:'a'*64 for k in SOURCES})
    assert all('tails' not in r['metrics']['run_groups'] for r in old['records'])
    assert 'CAD tails QAQC' not in cad_collar_fields(old['records'])[0]['fields']
    cd=fixture('carborough');cd[0]['tails']=dict(supported=False,seam=None,rows=[],workbookErrors=[],inputWorkbookCount=0)
    result=parse(cd)
    assert not any(m['id']=='cad-tails' for m in cad_metrics(result['records']))
    cd[0]['tails']=deepcopy(tail_fixture()[0]['tails'])
    with pytest.raises(ValueError,match='only for Ironbark'):parse(cd)


def test_tail_ring_uses_selected_borehole_dates_and_preserves_suffix_identity():
    from qaqc_site_audit import site_report
    from test_borehole_collars import header
    records=tail_parse()['records']
    headers=[header('IB458C',CompleteDate='01/06/2026'),header('IB458',CompleteDate='01/07/2026')]
    result=site_report(headers,[],records,{},'period','2026-06-01','2026-06-30',site='Ironbark No.1')
    ring=next(m for m in result['metrics'] if m['id']=='cad-tails')
    assert ring['total']==1 and ring['holes'][0]['hole']=='IB458C'
    result=site_report(headers,[],records,{},'period','2026-07-01','2026-07-31',site='Ironbark No.1')
    assert not any(m['id']=='cad-tails' for m in result['metrics'])
