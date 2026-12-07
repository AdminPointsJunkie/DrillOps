"""Keep DEPCO historical rate inspection separate from actual-rig pricing."""
from unittest.mock import MagicMock
import pytest
from fastapi import HTTPException
from shared_rates import rates_for_contract, require_individual_schedule


def contract(**changes):
    return {'id': 3, 'workspace_id': 'workspace-a', 'contractor': 'DEPCO Drilling',
            'rate_schedule_id': 2, **changes}


@pytest.mark.parametrize('schedule_id',[None,2,3])
def test_depco_project_contracts_cannot_price_without_actual_rig(schedule_id):
    cur=MagicMock()
    with pytest.raises(HTTPException) as error:
        rates_for_contract(cur,contract(rate_schedule_id=schedule_id))
    assert error.value.status_code==409
    assert 'report rig' in error.value.detail
    cur.execute.assert_not_called()


@pytest.mark.parametrize('status,rig',[('Active','DR17'),('Needs Review',None)])
def test_review_retains_original_rates_and_exposes_verified_or_unverified_metadata(status,rig):
    original={'name':'Active work','charge':630,'status':'Active'}
    cur=MagicMock();cur.fetchone.return_value={
        'rates':[original], 'contractor':'DEPCO Drilling','name':'Source schedule',
        'status':status,'rig_no':rig,'rig_model':'UDR650' if rig else None,
        'start_date':None,'end_date':None}
    rows=rates_for_contract(cur,contract(),for_review=True)
    assert rows[0]['charge']==630 and rows[0]['status']=='Active'
    assert rows[0]['schedule_status']==status and rows[0]['schedule_rig_no']==rig
    assert rows[0]['review_only'] is True
    assert original=={'name':'Active work','charge':630,'status':'Active'}
    assert cur.execute.call_args.args[1]==(2,'workspace-a')
    assert 'workspace_id=%s' in cur.execute.call_args.args[0]


def test_depco_link_cannot_bypass_guard_with_missing_or_wrong_contract_contractor():
    cur=MagicMock();cur.fetchone.return_value={'rates':[], 'contractor':'DEPCO Drilling'}
    with pytest.raises(HTTPException) as error:
        rates_for_contract(cur,contract(contractor='Other contractor'))
    assert error.value.status_code==409


def test_missing_schedule_never_falls_back_even_for_review():
    cur=MagicMock();cur.fetchone.return_value=None
    with pytest.raises(HTTPException):rates_for_contract(cur,contract(),for_review=True)
    assert cur.execute.call_count==1


def test_non_depco_individual_pricing_is_unchanged():
    cur=MagicMock();cur.fetchall.return_value=[{'charge':25,'status':'Active'}]
    assert rates_for_contract(cur,contract(contractor='Other',rate_schedule_id=None))==[{'charge':25,'status':'Active'}]


def test_linked_contract_import_cannot_add_duplicate_rates_even_if_schedule_is_unverified():
    cur=MagicMock();cur.fetchone.return_value={'rate_schedule_id':3}
    with pytest.raises(HTTPException) as error:require_individual_schedule(cur,3)
    assert error.value.status_code==409
    assert len(cur.execute.call_args_list)==1
    assert not any('INSERT' in call.args[0] or 'UPDATE' in call.args[0] for call in cur.execute.call_args_list)
