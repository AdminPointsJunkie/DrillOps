"""Print guarded activation SQL for the owner-approved DR28 Package A schedule.

Run from any directory: python scripts/prepare_depco_dr28.py
Execute its output against the DrillOps database after deploying the matcher.
The source schedule and all existing reports remain unchanged.
"""
import json
from pathlib import Path


def activation_sql():
    record = json.loads((Path(__file__).resolve().parents[1] / 'backend/data/depco_dr28_package_a.json').read_text(encoding='utf-8'))
    payload = json.dumps(record, ensure_ascii=False).replace("'", "''")
    return """BEGIN;
SET LOCAL statement_timeout = '15s';
DO $activate$
DECLARE
  approved jsonb := '%s'::jsonb;
  original public.shared_rate_schedules%%ROWTYPE;
  existing public.shared_rate_schedules%%ROWTYPE;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('depco-dr28-package-a-activation'));
  SELECT * INTO STRICT original FROM public.shared_rate_schedules
    WHERE id=(approved->>'source_schedule_id')::bigint
      AND workspace_id=(approved->>'workspace_id')::uuid FOR UPDATE;
  IF original.contractor<>approved->>'contractor'
     OR md5(original.rates::text)<>approved->>'source_rates_md5' THEN
    RAISE EXCEPTION 'Package A source changed; review before activation';
  END IF;
  SELECT * INTO existing FROM public.shared_rate_schedules
    WHERE workspace_id=original.workspace_id AND contractor=original.contractor
      AND program=approved->>'program';
  IF FOUND THEN
    IF existing.rates=approved->'rates' AND existing.rig_no='DR28'
       AND existing.rig_model='UDR1200' AND existing.status='Active'
       AND existing.start_date='2026-09-01'::date THEN RETURN; END IF;
    RAISE EXCEPTION 'DR28 target already exists with different settings';
  END IF;
  IF EXISTS (SELECT 1 FROM public.shared_rate_schedules
    WHERE workspace_id=original.workspace_id AND contractor=original.contractor
      AND upper(trim(rig_no))='DR28' AND status='Active') THEN
    RAISE EXCEPTION 'DR28 already has an active schedule';
  END IF;
  INSERT INTO public.shared_rate_schedules
    (workspace_id,contractor,program,name,source_reference,rates,rig_no,rig_model,status,start_date,end_date)
  VALUES (original.workspace_id,original.contractor,approved->>'program',approved->>'name',
    approved->>'source_reference',approved->'rates','DR28','UDR1200','Active','2026-09-01',NULL);
END $activate$;
COMMIT;
SELECT id,name,rig_no,rig_model,status,start_date,jsonb_array_length(rates) AS rates
FROM public.shared_rate_schedules
WHERE workspace_id='a7ecd88b-8ba9-4c5f-80c8-872fcc50f34f' AND contractor='DEPCO Drilling' AND rig_no='DR28';
""" % payload


if __name__ == '__main__':
    print(activation_sql())
