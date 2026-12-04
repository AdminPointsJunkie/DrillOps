import copy
from decimal import Decimal

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import lmp_api
from business_platform import BusinessScope,current_business_scope
from lmp_activities import ACTIVITY_CODES,suggestion
from lmp_model import draft,validate,summary
from test_lmp import raw,priced,rate
from test_lmp_staging import fixture_page,Store,client_for,P1,P2


def record(doc,pid='a'):
    return {'id':pid,'document':doc}


def test_existing_rows_and_raw_ocr_remain_unclassified_until_explicitly_selected():
    source=raw();before=copy.deepcopy(source)
    document=draft(source);row=document['rows'][0]
    assert source==before and row['activity_code']==''
    assert row['suggested_activity_code']=='EXCAVATE' and not row['reviewed'] and not row['imported']
    row.pop('activity_code')
    assert validate(document)['rows'][0]['activity_code']==''
    document=priced();before=copy.deepcopy(document)
    document['rows'][0]['activity_code']=' travel '
    result=validate(document)['rows'][0]
    assert result['activity_code']=='TRAVEL' and result['activity_category']=='travel'
    assert result['suggested_activity_code']=='' and result['cost']=='595.50'
    for key in ['task','labour_rate_id','equipment_rate_id','equipment_quantity','labour_hours','reviewed','imported']:
        assert result[key]==before['rows'][0][key]


@pytest.mark.parametrize('code',['INVENTED',True,False,None,123,[],{}])
def test_invalid_activity_codes_are_rejected(code):
    doc=priced();doc['rows'][0]['activity_code']=code
    with pytest.raises(ValueError,match='activity'): validate(doc)


@pytest.mark.parametrize('task,code',[
    ('Pre start','PRESTART'),('Safety meeting','SAFE'),('Travel between sites','TRAVEL'),
    ('Excavate sumps MG11-IV','EXCAVATE'),('Dust suppression at Ironbark','DUST'),
    ('Deliver water to rig 24','WATER'),('Fill water truck at quarry','WATER_LOAD'),
    ('Sign in','ADMIN'),('Maintenance','MAINT'),('Standby','STANDBY'),
    ('Prestart + paperwork + travel',''),('Prestart fuel LV sign in travel',''),
    ('Mobilise excavator then excavate sump',''),('Vacuum sump for rehabilitation',''),
    ('Water delivery- Drill Rig24(next site preparation)',''),('Not travelling',''),
    ('Dust suppression and repair pump',''),('Unclear handwritten job',''),
])
def test_suggestions_are_conservative(task,code):
    assert suggestion(task)==code


def test_hours_require_review_but_not_a_resolved_billing_rate():
    doc=draft(raw());doc['rows'][0]['activity_code']='ACTIVE'
    assert validate(doc)['rows'][0]['activity_hours'] is None
    doc['rows'][0]['reviewed']=True
    row=validate(doc)['rows'][0]
    assert row['activity_hours']=='3.5000' and row['cost'] is None
    doc['rows'][0]['activity_hours']='500'
    assert validate(doc)['rows'][0]['activity_hours']=='3.5000'


@pytest.mark.parametrize('placeholder',['','-','—','"','“','″','〃','ditto','N/A','?'])
def test_unknown_operator_is_not_a_confirmed_identity(placeholder):
    doc=priced();doc['operator']='';doc['rows'][0]['operator']=placeholder
    row=validate(doc)['rows'][0]
    assert row['activity_hours'] is None and 'Operator' in row['activity_hours_issue']
    assert row['cost'] is None


def test_imported_only_summary_keeps_unclassified_and_missing_hours_separate():
    doc=priced();row=doc['rows'][0];row.update(imported=True,activity_code='EXCAVATE')
    staged=copy.deepcopy(row);staged.update(imported=False,activity_code='TRAVEL')
    doc['rows'].append(staged)
    unknown=priced();unknown['date']='';unknown['rows'][0].update(imported=True,activity_code='')
    result=summary([record(doc),record(unknown,'b')],'week',True)
    groups={group['code']:group for group in result['activity_summary']}
    assert set(groups)=={'','EXCAVATE'}
    assert groups['EXCAVATE']==dict(code='EXCAVATE',label='Excavation / sump construction',category='productive',
        activities=1,interval_hours='3.5000',unknown_duration_rows=0,reviewed_cost='595.50',unresolved_rows=0)
    assert groups['']['unknown_duration_rows']==1 and groups['']['unresolved_rows']==1
    assert result['rows'][0]['row_number']==1 and result['rows'][0]['activity_hours']=='3.5000'
    assert {item['period'] for item in result['period_activity_summary']}=={'2026-11-30','Undated'}


@pytest.mark.parametrize('period,expected',[('day',['2026-12-03','2026-12-04']),('week',['2026-11-30']),('month',['2026-12'])])
def test_activity_totals_follow_selected_calendar_period(period,expected):
    first=priced();second=priced();second['date']='2026-12-04'
    for doc in [first,second]: doc['rows'][0].update(imported=True,activity_code='EXCAVATE')
    result=summary([record(first),record(second,'b')],period,True)
    assert [item['period'] for item in result['period_activity_summary']]==expected
    assert sum(Decimal(item['interval_hours']) for item in result['period_activity_summary'])==7


def test_nonchargeable_overlap_and_equipment_aliases_do_not_double_count_time():
    first=priced();second=priced()
    first['rows'][0].update(imported=True,chargeable=False,activity_code='SAFE',equipment_id='LMP 140')
    second['operator']='Person B';second['rows'][0].update(imported=True,activity_code='ACTIVE',equipment_id='lmp-140')
    result=summary([record(first),record(second,'b')],imported_only=True)
    assert all(row['activity_hours'] is None for row in result['rows'])
    assert all('equipment' in row['activity_hours_issue'] for row in result['rows'])
    assert sum(group['unknown_duration_rows'] for group in result['activity_summary'])==2
    # A transcription placeholder must not create a fictitious shared equipment identity.
    for doc in [first,second]: doc['rows'][0].update(equipment_id='"',chargeable=False)
    assert all(row['activity_hours']=='3.5000' for row in summary([record(first),record(second,'b')])['rows'])


def test_equipment_aliases_also_block_duplicate_costs_and_daily_quantities():
    first=priced();second=priced();second['operator']='Person B'
    first['rows'][0]['equipment_id']='LMP 140';second['rows'][0]['equipment_id']='lmp-140'
    assert all(row['cost'] is None for row in summary([record(first),record(second,'b')])['rows'])
    combined=copy.deepcopy(first);combined['rows'].append({**second['rows'][0],'operator':'Person B'})
    assert validate(combined)['unresolved_rows']==2
    # Non-overlapping intervals still cannot bill the same day-rate item twice.
    daily=next(r for r in lmp_api.RATES if r['unit']=='day' and r['group']!='Labour')
    for doc in [first,second]: doc['rows'][0].update(equipment_rate_id=daily['id'],equipment_quantity='1')
    second['rows'][0].update(start='11:00',end='14:30')
    rows=summary([record(first),record(second,'b')])['rows']
    assert all('Daily equipment quantity exceeds one across reports' in row['issues'] for row in rows)


def test_activity_edit_is_audited_and_invalid_bulk_edit_is_atomic(monkeypatch):
    page=fixture_page();store=Store([page,fixture_page(P2)]);client=client_for(monkeypatch,store)
    document=copy.deepcopy(page['document']);document['rows'][0]['activity_code']='EXCAVATE'
    payload={'pages':[{'id':P1,'revision':1,'document':document}]}
    response=client.post('/eos/lmp/staging/save',json=payload)
    assert response.status_code==200
    assert store.rows[P1]['document']['rows'][0]['activity_code']=='EXCAVATE'
    assert store.rows[P1]['history'][0]['document']['rows'][0]['activity_code']==''
    assert not store.rows[P1]['document']['rows'][0]['imported']
    payload['pages'][0]['revision']=2
    payload['pages'].append({'id':P2,'revision':1,'document':copy.deepcopy(document)})
    payload['pages'][1]['document']['rows'][0]['activity_code']='BOGUS'
    writes=store.writes
    assert client.post('/eos/lmp/staging/save',json=payload).status_code==400
    assert store.writes==writes and store.rows[P1]['revision']==2


def test_catalog_exposes_activity_codes_separately_from_sor(monkeypatch):
    class DB:
        def __enter__(self): return self
        def __exit__(self,*args): pass
        def cursor(self): return self
    monkeypatch.setattr(lmp_api,'fleet_rows',lambda cur,workspace_id:[])
    app=FastAPI();app.include_router(lmp_api.create_lmp_router(DB,None))
    @app.middleware('http')
    async def scope(request,call_next):
        token=current_business_scope.set(BusinessScope('w','p','c',write_campaigns=('c',)))
        try: return await call_next(request)
        finally: current_business_scope.reset(token)
    response=TestClient(app).get('/eos/lmp/catalog')
    assert response.status_code==200 and response.json()['activity_codes']==ACTIVITY_CODES
    assert len(response.json()['rates'])==52 and all('rate' not in code for code in ACTIVITY_CODES)
