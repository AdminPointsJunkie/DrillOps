from qaqc_site_audit import site_report, rehab_evidence, historical_hole, borehole_correction_status


def test_borehole_correction_default_and_custom_statuses():
    for status in ('R', ' raw ', 'Raw (R)'):
        assert borehole_correction_status(status) == (False, 'Raw (R)')
    for status in ('A', ' adjusted ', 'Adjusted (A)'):
        assert borehole_correction_status(status) == (True, 'Adjusted (A)')
    for status in ('F', ' final ', 'Final (F)'):
        assert borehole_correction_status(status) == (True, 'Final (F)')
    for status in (None, '', ' ', 'Reviewed', 'Corrected', 'Approved', 'False', 'RF'):
        assert borehole_correction_status(status)[0] is None


def test_borehole_corrected_counts_details_and_geophysics_are_separate():
    statuses = ['R', 'A', 'F', '', 'Custom <status>']
    headers = [dict(source_project='X', borehole=f'H{i}', version='1', fields={'DataStatus':s})
               for i,s in enumerate(statuses)]
    master = dict(kind='boreholes', hole_id='H0', fields={'Geophys Corrected':'Yes'})
    data = site_report(headers, [], [master], {})
    metrics = {m['id']:m for m in data['metrics']}
    corrected = metrics['borehole-corrected']
    assert corrected['counts'] == dict(complete=2, incomplete=1, unknown=2, earlier=0)
    assert corrected['total'] == 5 and corrected['percent'] == 40
    assert len(corrected['holes']) == 5
    assert 'Raw (R)' in corrected['holes'][0]['detail']
    assert 'Custom <status> (custom / unmapped)' in corrected['holes'][4]['detail']
    assert metrics['corrected']['counts']['complete'] == 1
    assert metrics['logged']['counts']['complete'] == 1  # A/F alone does not prove geophysical logging.
    assert data['holes'][0]['statuses']['borehole-corrected'] == 'incomplete'


def test_borehole_corrected_respects_population_and_version():
    def header(hole, status, version='1', date='01/06/2026'):
        return dict(source_project='X', borehole=hole, version=version,
                    fields={'DataStatus':status, 'CompleteDate':date, 'BoreholeType':'PC'})
    headers = [header('IB457', 'F'), header('IB458', 'R'), header('IB458', 'F', '2'),
               header('IB459', 'A', date='01/06/2025'), header('IB460', 'F')]
    data = site_report(headers, [], [], {}, 'period', '2026-01-01', '2026-12-03',
                       exclude_historical=True, category='Exploration',
                       collar_cells=[dict(borehole='IB460', column_name='__removed__', value=True)])
    corrected = next(m for m in data['metrics'] if m['id']=='borehole-corrected')
    assert corrected['total'] == 2 and corrected['percent'] == 50
    assert [(h['hole'], h['version']) for h in corrected['holes']] == [('IB458','1'), ('IB458','2')]
    empty = site_report([], [], [], {})
    metric = next(m for m in empty['metrics'] if m['id']=='borehole-corrected')
    assert metric['total'] == 0 and metric['percent'] is None


def test_historical_boundaries_and_suffixes():
    for hole in ('IB457','ib457c','IB-0457CR','CD1699','CD1699C','EF1',' ef-001c ','EF99999','EFA','BC0023',' bc0315r '):
        assert historical_hole(hole),hole
    for hole in ('IB458','IB458C','IB459','CD1700','CD1700CR','CD1701','IB-GR18','OTHER123','IB458/invalid','XEF001'):
        assert not historical_hole(hole),hole


def test_historical_filter_removes_holes_and_their_sample_records_from_every_statistic():
    def header(name): return dict(source_project='X',borehole=name,version='1',fields={'CompleteDate':'01/06/2026'})
    headers=[header(n) for n in ('IB457C','IB458C','CD1699','CD1700','OTHER123','EF001','EF999C')]
    records=[{**h,'sheet':'Lithology','source_row':i,'fields':{'SampleNo':'S'+str(i),'SamplePurpose':'GT'}} for i,h in enumerate(headers)]
    regs=[dict(kind='gas',hole_id=h['borehole'],year='2026',metrics={'maximum':1}) for h in headers]
    filtered=site_report(headers,records,regs,{},'period','2026-01-01','2026-12-03',exclude_historical=True)
    assert filtered['historical_removed']==4
    assert 'all EF holes' in filtered['historical_note']
    assert {h['hole'] for h in filtered['holes']}=={'IB458C','CD1700','OTHER123'}
    assert all(m['total']==(0 if m['id'] in ('pointload','geotech','photos') else 3) for m in filtered['metrics'] if m['page']<3)
    assert next(m for m in filtered['metrics'] if m['id']=='Gas-2')['total']==3
    assert filtered['coverage'][0]['samples']==3
    unfiltered=site_report(headers,records,regs,{},exclude_historical=False)
    assert len(unfiltered['holes'])==7 and unfiltered['coverage'][0]['samples']==7
    assert unfiltered['historical_removed']==0


def test_known_rehab_statuses_are_not_unknown():
    for status in ('Ready','Waiting','Not rehabilitated','Collar outstanding - last checked Oct 2024','Yes - Sumps only','PVC Casing Only - last checked Oct 24'):
        assert rehab_evidence(status)[0] is False
    assert rehab_evidence('Complete, BH open - Water monitoring')[0] is True
    assert rehab_evidence('DO NOT REHAB')=='excluded'
    assert rehab_evidence('Not applicable')=='excluded'
    assert rehab_evidence(None)==(None,None)


def test_current_site_records_join_across_campaign_years_and_keep_undated_status():
    h=dict(source_project='IRONBARK',borehole='IB652C',version='10',fields={'CompleteDate':'05/06/2026','GeotechLog':'False','CorePhotos':'True','RehabStatus':'Complete','DataStatus':'A'})
    record={**h,'sheet':'RMU & Defects','source_row':1,'fields':{'DefectType':'J'}}
    master=dict(kind='boreholes',hole_id='IB652C',year='2025',fields={'Geophys Corrected':'Yes','Cement Status':'Grout came to surface'})
    data=site_report([h],[record],[master],{'name':'Ironbark'},'period','2026-01-01','2026-12-03')
    m={r['id']:r for r in data['metrics']}
    for k in ['prepped','cemented','rehabbed','drilled','logged','corrected','geotech','photos','approved']:
        assert m[k]['counts']['complete']==1,k
    assert m['pegged']['counts']['incomplete']==1
    assert m['survey']['counts']['incomplete']==1
    assert m['corrected']['counts']['unknown']==0
    assert data['labels']['incomplete']=='Not recorded'


def test_date_filter_selects_holes_not_milestone_dates_and_does_not_add_unrelated_holes():
    h=dict(source_project='X',borehole='A',version='1',fields={'CompleteDate':'01/06/2026','SurveyDate':'01/07/2026'})
    older={**h,'borehole':'B','fields':{'CompleteDate':'01/06/2025'}}
    master=dict(kind='boreholes',hole_id='UNRELATED',year='2026',fields={'Geophys Corrected':'Yes'})
    data=site_report([h,older],[],[master],{},'period','2026-06-01','2026-06-30')
    m={r['id']:r for r in data['metrics']}
    assert m['survey']['total']==1
    assert m['survey']['counts']['complete']==1
    assert m['corrected']['counts']['incomplete']==1


def test_sample_dispatch_deduplication_and_missing_matches():
    h=dict(source_project='X',borehole='A',version='1',fields={'CompleteDate':'01/06/2026'})
    def row(sheet,no):return {**h,'sheet':sheet,'source_row':1,'fields':{'SampleNo':no,'SamplePurpose':'GT'}}
    data=site_report([h],[row('Lithology','S1'),row('Lithology','S1'),row('Lithology','S2'),row('Sample Dispatch','S1')],[],{})
    m=next(r for r in data['metrics'] if r['id']=='dispatch-GT')
    assert m['total']==2 and m['percent']==50
    assert m['counts']['incomplete']==1 and m['counts']['unknown']==0


def test_core_metrics_exclude_chip_holes_but_retain_actual_samples_and_gas():
    def header(name, **fields):
        return dict(source_project='X',borehole=name,version='1',fields={'CompleteDate':'01/06/2026',**fields})
    # A C suffix does not establish coring. A partial-core type does, even if
    # its detailed drilling data has not been entered yet.
    headers=[header('CHIPC',BoreholeType='OC'),header('PART',BoreholeType='PC'),
             header('FULL',BoreholeType='FC'),header('CORE',BoreholeType='C'),
             header('RECOVERY'),header('POINTS'),header('ZERO'),header('NO-TYPE')]
    def record(index, sheet, **fields):
        return {**headers[index],'sheet':sheet,'source_row':index+1,'fields':fields}
    records=[record(4,'Drilling',RecovLength='0.5'),record(5,'Point Loads',Load='10'),
             record(6,'Drilling',CoreSize='0',RecovLength='0'),
             record(0,'Lithology',SampleNo='S1',SamplePurpose='CHIP')]
    registers=[dict(kind='gas',hole_id='CHIPC',metrics={'maximum':1})]
    data=site_report(headers,records,registers,{})
    metrics={m['id']:m for m in data['metrics']}
    for metric in ('pointload','geotech','photos'):
        assert metrics[metric]['total']==5
        assert metrics[metric]['unit']=='cored borehole versions'
        assert metrics[metric]['counts']['unknown']==0
        assert sum(metrics[metric]['counts'].values())==5
    assert metrics['pointload']['counts']['complete']==1
    assert metrics['pointload']['counts']['incomplete']==4
    assert metrics['drilled']['total']==8
    assert metrics['Gas-2']['total']==1
    assert data['coverage'][0]['samples']==1
    details={h['hole']:h['statuses'] for h in data['holes']}
    assert all(details[h]['pointload']=='not_applicable' for h in ('CHIPC','ZERO','NO-TYPE'))
    assert details['PART']['pointload']=='incomplete'


def test_core_population_honours_dates_history_and_record_version():
    def header(name,date='01/06/2026',version='1'):
        return dict(source_project='X',borehole=name,version=version,fields={'CompleteDate':date,'BoreholeType':'PC'})
    headers=[header('IB457C'),header('EF001'),header('IB458C'),header('IB459C','01/06/2025'),header('IB458C',version='2')]
    record={**headers[2],'sheet':'Point Loads','source_row':1,'fields':{}}
    data=site_report(headers,[record],[],{},'period','2026-01-01','2026-12-03',exclude_historical=True)
    metric=next(m for m in data['metrics'] if m['id']=='pointload')
    assert metric['total']==2 and metric['percent']==50
    assert data['historical_removed']==2
