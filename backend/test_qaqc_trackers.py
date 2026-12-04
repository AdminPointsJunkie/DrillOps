from datetime import date, timedelta
from qaqc_trackers import build_trackers, TRACKER_FIELDS
from qaqc_site_audit import site_report

TODAY = date(2026, 12, 4)


def header(hole='IB458', version='1', **fields):
    return dict(source_project='IB', borehole=hole, version=version, fields=fields)


def metrics(data):
    return {m['id']: m for m in data['metrics']}


def test_quality_counts_physical_holes_and_checks_values():
    fields=dict(Easting=0, Northing=1, Elevation=0, GeodeticDatum='GDA94',
                UtmZone=55, HeightDatum='AHD', StartDate='01/12/2026',
                CompleteDate='03/12/2026', BoreholeType='PC', BoreholePurpose3='GT')
    hs=[header(**fields), header(version='2', **fields),
        header('IB459', **{**fields, 'Easting':'NaN', 'UtmZone':61, 'CompleteDate':'2026-12-05'}),
        header('IB460')]
    result=metrics(build_trackers(hs, [], [], today=TODAY))
    for name in ('location','reference','dates'):
        m=result['quality-'+name]
        assert m['total']==3
        assert m['counts']==dict(complete=1, incomplete=1, unknown=1, earlier=0)
    assert result['quality-purpose']['counts']['complete']==2
    reversed_dates=metrics(build_trackers([header(**{**fields,'StartDate':'2026-12-04'})], [], [], today=TODAY))
    assert reversed_dates['quality-dates']['counts']['unknown']==1


def test_closeout_uses_linked_registers_and_explicit_saved_decisions():
    hs=[header(h) for h in ('IB458','IB459','IB460','IB461','IB462')]
    def master(h, value):
        return dict(kind='boreholes', hole_id=h, fields={'Added to BH Basemap':value})
    regs=[master('IB458','Y'), master('IB459',False), master('IB460','N/A'),master('IB461','X')]
    data=metrics(build_trackers(hs, [], regs, today=TODAY))
    m=data['closeout-basemap-updated']
    assert m['total']==3 and m['counts']==dict(complete=1,incomplete=1,unknown=1,earlier=0)
    assert {h['hole'] for h in m['holes']}=={'IB458','IB459','IB461'}
    cells=[dict(borehole=h,column_name='Basemap updated',value=v) for h,v in [('IB458',None),('IB461','Yes'),('IB462','Yes')]]
    edited=metrics(build_trackers(hs, [], regs, cells, today=TODAY))['closeout-basemap-updated']
    assert edited['total']==4 and edited['counts']['complete']==2 and edited['counts']['incomplete']==2
    assert all(not m['id'].startswith('closeout') for m in build_trackers(hs,[],[])['metrics'])


def test_sample_reconciliation_preserves_suffixes_and_deduplicates_versions():
    def row(hole, sample, sheet, version='1'):
        return dict(borehole=hole, fields={'SampleNo':sample}, sheet=sheet, version=version)
    rows=[row('IB458','S1','Lithology'),row('IB458','S1','Lithology','2'),
          row('IB458','s1','Sample Dispatch'),row('IB458','S1A','Lithology'),
          row('IB458C','S1','Sample Dispatch'),row('OTHER','S1','Lithology')]
    data=build_trackers([header(),header('IB458C')],rows,[])
    assert [g['count'] for g in data['reconciliation']]==[1,1,1]
    assert data['reconciliation'][1]['items']==[dict(hole='IB458',sample='S1A')]
    assert data['reconciliation'][2]['items']==[dict(hole='IB458C',sample='S1')]


def test_sample_batches_and_waiting_age_use_actual_dispatch_dates():
    def batch(key, status, days=None):
        sent=(TODAY-timedelta(days=days)).isoformat() if days is not None else None
        return dict(kind='samples',hole_id='IB458',source_key=key,sheet='Samples',
                    metrics={'batches':[dict(category='Geotech',status=status,sent_on=sent)]})
    rows=[batch('a','Collected'),batch('a','Results received',200),
          batch('b','Dispatched',30),batch('c','Dispatched',31),batch('d','Partial results',60),
          batch('e','Dispatched',61),batch('f','Dispatched',90),batch('g','Dispatched',91),
          batch('h','Dispatched'),batch('i','Dispatched',-1),batch('j','unsupported')]
    data=build_trackers([header()],[],rows,today=TODAY)
    workflow=data['workflow'][0]
    assert workflow['total']==10 and sum(s['count'] for s in workflow['stages'])==10
    assert workflow['stages'][3]['count']==1 and workflow['stages'][4]['count']==1
    assert [g['count'] for g in data['ages']]==[1,2,2,1,1,1]
    assert data['ages'][3]['items'][0]['days']==91


def test_trackers_follow_site_dates_history_removals_and_empty_populations():
    hs=[header(h,CompleteDate=d) for h,d in [('IB457','2026-06-01'),('EF001','2026-06-01'),
        ('IB458','2026-06-01'),('IB459','2025-06-01'),('IB460','2026-06-01')]]
    cells=[dict(borehole='IB460',column_name='__removed__',value=True)]
    data=site_report(hs,[],[],{},'period','2026-01-01','2026-12-03',True,collar_cells=cells)
    assert metrics(data)['quality-location']['holes']==[dict(hole='IB458',state='incomplete')]
    empty=metrics(build_trackers([],[],[]))['quality-location']
    assert empty['percent'] is None and empty['total']==0


def test_all_source_closeout_columns_are_available_and_na_is_not_missing():
    fields={source:'N/A' for source in TRACKER_FIELDS.values()}
    data=metrics(build_trackers([header()],[],[dict(kind='boreholes',hole_id='IB458',fields=fields)]))
    closeout=[m for m in data.values() if m['id'].startswith('closeout')]
    assert len(closeout)==6 and all(m['total']==0 and m['percent'] is None for m in closeout)


def test_hole_categories_filter_every_tracker_and_honour_saved_choices():
    hs=[header(h) for h in ('IB458','SIS11V','IB-SV01','IB-GR18','IB459')]
    regs=[dict(kind='boreholes',hole_id='IB459',fields={'Purpose':'SIS production'}),
          dict(kind='samples',hole_id='IB458',fields={},metrics={'batches':[
              dict(category='Spon Comb',status='Partial results',report_notes=['Draft'])]})]
    cells=[dict(borehole='SIS11V',column_name='Hole category',value='Exploration')]
    data=site_report(hs,[],regs,{},collar_cells=cells,category='without-sis')
    assert {r['hole'] for r in data['holes']}=={'IB458','SIS11V','IB-SV01','IB-GR18'}
    assert metrics(data)['quality-location']['total']==4
    assert data['category']=='without-sis'
    service=site_report(hs,[],regs,{},category='Service Hole')
    assert [r['hole'] for r in service['holes']]==['IB-SV01']
