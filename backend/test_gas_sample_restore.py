from gas_sample_restore import propose_samples

COLS=['Project','Borehole','Borehole Version','SampleNo','SampFromDepth','SampToDepth','SamplePurpose','LabName','DispatchDate','Comments']
HEADER=dict(source_project='IRONBARK',borehole='IB652C',version='10',source_row=2,fields={'Borehole':'IB652C'})
GAS=dict(hole_id='IB652C',identifier='GG123',filename='gas.xlsx',sheet='Gas Results IB1',source_row=3,
         metrics=dict(sample_id='GG123',client_sample_id='GM123',from_m=100,to_m=101,gas_content_sample_ash=0))


def test_sample_added_with_provenance_without_inventing_dispatch_date_or_purpose():
    result=propose_samples([GAS],[HEADER],[],COLS)
    assert len(result['rows'])==1
    fields=result['rows'][0]['fields']
    assert fields['SampleNo']=='GM123' and fields['LabName']=='GeoGAS'
    assert 'GG123' in fields['Comments'] and 'gas.xlsx' in fields['Comments']
    assert 'DispatchDate' not in fields and 'SamplePurpose' not in fields
    existing=[dict(result['rows'][0],sheet='Sample Dispatch')]
    again=propose_samples([GAS],[HEADER],existing,COLS)
    assert again['already_present']==1 and not again['rows']


def test_ambiguous_version_redrill_missing_client_and_conflicting_depths_not_added():
    for headers,gas,existing in [
        ([HEADER,{**HEADER,'version':'11'}],[GAS],[]),
        ([{**HEADER,'borehole':'IB652CR'}],[GAS],[]),
        ([HEADER],[{**GAS,'metrics':{**GAS['metrics'],'client_sample_id':''}}],[]),
        ([HEADER],[GAS],[{**HEADER,'sheet':'Lithology','fields':{'SampleNo':'GM123','FromDepth':102,'ToDepth':103}}]),
        ([HEADER],[GAS,{**GAS,'metrics':{**GAS['metrics'],'sample_id':'GG999'}}],[]),
    ]:
        result=propose_samples(gas,headers,existing,COLS)
        assert not result['rows'] and result['findings']


def test_existing_lithology_resolves_version_and_preserves_known_purpose():
    existing=[{**HEADER,'sheet':'Lithology','fields':{'SampleNo':'GM123','FromDepth':100,'ToDepth':101,'SamplePurpose':'MD'}}]
    result=propose_samples([GAS],[HEADER,{**HEADER,'version':'11'}],existing,COLS)
    assert result['rows'][0]['version']=='10' and result['rows'][0]['fields']['SamplePurpose']=='MD'
