import pytest
from borehole_qaqc import Audit
from borehole_qaqc_sizes import diameter
from test_borehole_qaqc import header,record,rules

def eos(**kw):
    return dict(dict(id=9,hole_num='CD1',metres_from=0,metres_to=10,diameter='96mm',code='Drill_Core',source_file='daily.pdf',date='2026-12-01',contractor='Driller'),**kw)

def run(activities=None,headers=None,**f):
    a=Audit(headers or [header()],activities=activities or [])
    a.record(record('Drilling',FromDepth=0,ToDepth=10,**f));return a.finish()

def test_explicit_units_only_for_eos_and_no_nominal_conversion():
    assert diameter('4\\"')==101.6
    assert diameter('96 mm')==96
    assert diameter('96') is None
    assert diameter('HQ3') is None
    assert diameter('96',True)==96
    assert diameter(False,True) is None

def test_complete_eos_proposal_keeps_source_and_does_not_infer_core_diameter():
    r=run([eos()]);f=next(f for f in r['findings'] if f['rule']=='missing_hole_size')
    assert f['evidence']['Proposed HoleSize (mm)']==96
    assert 'daily.pdf' in f['evidence']['EOS sources'][0]
    assert {'missing_core_size','missing_drill_size_name'}<=set(rules(r))

@pytest.mark.parametrize('activity,fields',[(eos(metres_to=5),{}),(eos(),{'Reamed':'True'}),(eos(diameter='96'),{})])
def test_partial_reamed_or_unknown_units_never_propose(activity,fields):
    r=run([activity],**fields)
    assert 'eos_size_partial' in rules(r)
    assert all('Proposed HoleSize (mm)' not in f['evidence'] for f in r['findings'])

def test_multiple_sizes_show_boundary_and_mismatch_without_proposal():
    r=run([eos(metres_to=5),eos(id=10,metres_from=5,diameter='150mm')],HoleSize=96)
    assert {'eos_size_boundary','eos_size_mismatch'}<=set(rules(r))
    assert all('Proposed HoleSize (mm)' not in f['evidence'] for f in r['findings'])

def test_core_size_is_not_compared_to_eos_hole_diameter():
    r=run([eos()],HoleSize=96,CoreSize=61,DrillSizeName='HQ3')
    assert not any(f['rule'].startswith('eos_size') for f in r['findings'])
    assert 'core_exceeds_hole_size' in rules(run(HoleSize=96,CoreSize=100))

def test_versions_are_ambiguous_but_unique_site_alias_is_allowed():
    r=run([eos()],headers=[header(),header(version='2')])
    assert all('Proposed HoleSize (mm)' not in f['evidence'] for f in r['findings'])
    r=run([eos(hole_num='SITE1')],headers=[header(SiteId='SITE1')])
    assert any('Proposed HoleSize (mm)' in f['evidence'] for f in r['findings'])

def test_no_eos_does_not_claim_agreement_and_missing_core_is_not_required_for_open_hole():
    r=run(HoleSize=150)
    assert 'missing_core_size' not in rules(r)
    assert '0 1Point intervals' in r['limitations'][-4]

def test_live_evidence_is_scoped_before_cache_and_changes_invalidate_it():
    from borehole_qaqc_api import load_report,_cache
    acts=[eos()];queries=[]
    class Cur:
        def __enter__(self):return self
        def __exit__(self,*a):pass
        def execute(self,sql,args):self.sql=sql;queries.append((sql,args))
        def fetchall(self):return list(acts) if 'FROM activities' in self.sql else [header()]
        def __iter__(self):return iter([record('Drilling',FromDepth=0,ToDepth=10,HoleSize=96)])
    class Conn:
        def cursor(self,**kw):return Cur()
    job=dict(id='size-cache-test',workspace_id='w',business_project_id='b',campaign_id='c',summary={'records':2},filename='test.xlsx',sha256='s',created_at='today',project_id=3)
    first=load_report(Conn(),job)
    assert queries[0][1]==('w','b','c')
    acts[0]=eos(diameter='150mm')
    second=load_report(Conn(),job)
    assert 'eos_size_mismatch' not in rules(first)
    assert 'eos_size_mismatch' in rules(second)
    acts.clear()
    third=load_report(Conn(),job)
    assert 'eos_size_mismatch' not in rules(third)
