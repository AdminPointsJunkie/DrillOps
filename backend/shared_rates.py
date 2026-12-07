"""Resolve a contract's single shared schedule without copying its rate rows."""
from fastapi import HTTPException


def rates_for_contract(cur, contract, *, for_review=False):
    """Inspect shared rates, or resolve non-DEPCO project-contract pricing.

    DEPCO pricing requires an actual rig and must use depco_rates.contract_rates.
    A project contract, including a legacy copied schedule, cannot establish
    which rig performed the work. Explicit review retains historical evidence.
    """
    def require_rig_resolver(contractor):
        if str(contractor or '').strip().lower() == 'depco drilling' and not for_review:
            raise HTTPException(409, 'DEPCO pricing requires the report rig and its verified workspace rate schedule; project contracts cannot select a rig schedule.')

    require_rig_resolver(contract.get('contractor'))
    if contract.get('rate_schedule_id'):
        cur.execute('SELECT rates, contractor, name, rig_no, rig_model, status, start_date, end_date FROM shared_rate_schedules WHERE id=%s AND workspace_id=%s',
                    (contract['rate_schedule_id'], contract['workspace_id']))
        schedule = cur.fetchone()
        if not schedule:
            raise HTTPException(409, 'The linked rate schedule is unavailable')
        require_rig_resolver(schedule.get('contractor'))
        metadata = dict(shared_schedule=True, schedule_name=schedule.get('name'),
                        schedule_status=schedule.get('status'), schedule_rig_no=schedule.get('rig_no'),
                        schedule_rig_model=schedule.get('rig_model'),
                        schedule_start_date=schedule.get('start_date'), schedule_end_date=schedule.get('end_date'))
        if for_review:
            metadata['review_only'] = True
        return [dict(row, id=-(index + 1), contract_id=contract['id'], **metadata)
                for index, row in enumerate(schedule['rates'])]
    cur.execute('SELECT * FROM cost_contract_rates WHERE contract_id=%s ORDER BY sort_order, id', (contract['id'],))
    return [dict(row, **({'review_only': True} if for_review else {})) for row in cur.fetchall()]


def require_individual_schedule(cur, contract_id):
    cur.execute('SELECT rate_schedule_id FROM cost_contracts WHERE id=%s', (contract_id,))
    contract = cur.fetchone()
    if not contract:
        raise HTTPException(404, 'Cost contract not found')
    if contract.get('rate_schedule_id'):
        raise HTTPException(409, 'This contract uses a shared rate schedule; duplicate rate lists cannot be added')
