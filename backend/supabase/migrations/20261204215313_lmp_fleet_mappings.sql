-- Fleet configuration is workspace-wide; source reports remain campaign-scoped.
CREATE TABLE public.eos_lmp_fleet (
 workspace_id uuid NOT NULL REFERENCES public.business_workspaces(id),
 call_sign text NOT NULL CHECK(call_sign ~ '^[A-Z0-9]{2,40}$'),
 description text NOT NULL DEFAULT '' CHECK(length(description)<=240),
 equipment_rate_id text NOT NULL DEFAULT '' CHECK(length(equipment_rate_id)<=40),
 labour_rate_id text NOT NULL DEFAULT '' CHECK(length(labour_rate_id)<=40),
 notes text NOT NULL DEFAULT '' CHECK(length(notes)<=4000),
 revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
 history jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(history)='array'),
 updated_by uuid NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(workspace_id,call_sign)
);
ALTER TABLE public.eos_lmp_fleet ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.eos_lmp_fleet FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.eos_lmp_fleet TO drillops_business;
CREATE POLICY lmp_fleet_read ON public.eos_lmp_fleet FOR SELECT TO drillops_business
 USING(workspace_id::text=current_setting('app.workspace_id',true)
 AND (current_setting('app.workspace_admin',true)='true'
 OR nullif(current_setting('app.read_projects',true),'') IS NOT NULL
 OR nullif(current_setting('app.read_campaigns',true),'') IS NOT NULL));
CREATE POLICY lmp_fleet_insert ON public.eos_lmp_fleet FOR INSERT TO drillops_business
 WITH CHECK(workspace_id::text=current_setting('app.workspace_id',true)
 AND current_setting('app.workspace_admin',true)='true');
CREATE POLICY lmp_fleet_update ON public.eos_lmp_fleet FOR UPDATE TO drillops_business
 USING(workspace_id::text=current_setting('app.workspace_id',true)
 AND current_setting('app.workspace_admin',true)='true')
 WITH CHECK(workspace_id::text=current_setting('app.workspace_id',true)
 AND current_setting('app.workspace_admin',true)='true');
