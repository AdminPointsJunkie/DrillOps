-- Current collar decisions are independent of source uploads and campaign labels.
CREATE TABLE public.borehole_collar_cells (
 workspace_id uuid NOT NULL,
 business_project_id uuid NOT NULL,
 site_name text NOT NULL,
 borehole text NOT NULL,
 column_name text NOT NULL,
 value jsonb NOT NULL CHECK(jsonb_typeof(value) IN ('string','number','boolean','null')),
 basis jsonb NOT NULL CHECK(jsonb_typeof(basis)='array'),
 revision integer NOT NULL CHECK(revision>0),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(workspace_id,site_name,borehole,column_name),
 FOREIGN KEY(business_project_id,workspace_id) REFERENCES public.business_projects(id,workspace_id),
 CHECK(column_name NOT IN ('Borehole','Site','Campaign','Status','1Point versions','Sources','Checks','Project','Borehole Version')),
 CHECK(borehole=upper(trim(borehole)) AND borehole<>'')
);
CREATE INDEX borehole_collar_cells_project ON public.borehole_collar_cells(business_project_id,workspace_id);
ALTER TABLE public.borehole_collar_cells ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.borehole_collar_cells FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.borehole_collar_cells TO drillops_business;
CREATE POLICY collar_cells_read ON public.borehole_collar_cells FOR SELECT TO drillops_business
 USING(business_private.library_allowed(workspace_id,business_project_id,false));
CREATE POLICY collar_cells_insert ON public.borehole_collar_cells FOR INSERT TO drillops_business
 WITH CHECK(business_private.library_allowed(workspace_id,business_project_id,true));
CREATE POLICY collar_cells_update ON public.borehole_collar_cells FOR UPDATE TO drillops_business
 USING(business_private.library_allowed(workspace_id,business_project_id,true))
 WITH CHECK(business_private.library_allowed(workspace_id,business_project_id,true));
