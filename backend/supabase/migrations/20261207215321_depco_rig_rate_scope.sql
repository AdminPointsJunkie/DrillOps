-- Rates belong to the actual rig across the company workspace. Project/program
-- labels remain historical metadata and must not determine a DEPCO schedule.
ALTER TABLE public.shared_rate_schedules
 ADD COLUMN rig_no text NOT NULL DEFAULT '',
 ADD COLUMN rig_model text NOT NULL DEFAULT '',
 ADD COLUMN status text NOT NULL DEFAULT 'Needs Review',
 ADD COLUMN start_date date,
 ADD COLUMN end_date date;

ALTER TABLE public.shared_rate_schedules
 DROP CONSTRAINT shared_rate_schedules_workspace_id_contractor_program_key,
 ADD CONSTRAINT shared_schedule_status CHECK(status IN ('Active','Needs Review','Draft','Ended')),
 ADD CONSTRAINT shared_schedule_valid_dates CHECK(end_date IS NULL OR start_date IS NULL OR end_date>=start_date),
 ADD CONSTRAINT depco_active_schedule_has_rig CHECK(
   contractor <> 'DEPCO Drilling' OR status <> 'Active' OR (rig_no ~ '^DR[0-9]+$' AND rig_model<>''));
CREATE UNIQUE INDEX shared_schedule_active_rig
 ON public.shared_rate_schedules(workspace_id,contractor,rig_no)
 WHERE rig_no <> '' AND status='Active';
CREATE UNIQUE INDEX shared_schedule_legacy_program
 ON public.shared_rate_schedules(workspace_id,contractor,program)
 WHERE rig_no='';

-- Explicit source-backed binding confirmed by the workspace owner. Do not infer
-- another rig/model from a project or from the copied Gas Riser schedule.
UPDATE public.shared_rate_schedules
 SET rig_no='DR17',rig_model='UDR650',status='Active',
     name='DEPCO Rig 17 (UDR 650) — Schedule of Rates',updated_at=now()
 WHERE workspace_id='a7ecd88b-8ba9-4c5f-80c8-872fcc50f34f'::uuid
   AND contractor='DEPCO Drilling'
   AND source_reference='DR17_EXP_15.09.26-10.11.26_CLAIM 1.xlsx | Validation Sheet';

CREATE OR REPLACE FUNCTION business_private.link_shared_rate_schedule() RETURNS trigger
 LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE schedule_id bigint;
BEGIN
 -- Retain existing links as historical metadata. DEPCO pricing reads the
 -- workspace rig schedule directly, never through these campaign contracts.
 IF NEW.contractor='DEPCO Drilling' THEN RETURN NEW; END IF;
 SELECT s.id INTO schedule_id FROM public.shared_rate_schedules s
 JOIN public.projects p ON p.workspace_id=s.workspace_id AND p.program=s.program
 WHERE p.id=NEW.project_id AND s.contractor=NEW.contractor AND s.rig_no='';
 NEW.rate_schedule_id := schedule_id;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION business_private.link_shared_rate_schedule() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION business_private.link_shared_rate_schedule() TO drillops_business;

COMMENT ON COLUMN public.shared_rate_schedules.rig_no IS
 'Actual canonical rig identifier. DEPCO schedules apply across the owning workspace, independent of project/program/campaign.';
-- Existing workspace catalogue RLS, grants and composite foreign keys are kept.
