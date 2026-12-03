from qaqc_site_audit import site_report, rehab_evidence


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
