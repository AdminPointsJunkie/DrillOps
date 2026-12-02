CREATE TABLE public.borehole_library_cells (
 import_id uuid NOT NULL, workspace_id uuid NOT NULL, business_project_id uuid NOT NULL,
 sheet text NOT NULL, source_row integer NOT NULL CHECK(source_row>0), column_name text NOT NULL,
 value jsonb NOT NULL, revision integer NOT NULL DEFAULT 1 CHECK(revision>0), updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(import_id,sheet,source_row,column_name),
 FOREIGN KEY(import_id,workspace_id,business_project_id) REFERENCES public.borehole_library_imports(id,workspace_id,business_project_id),
 CHECK(column_name NOT IN ('Project','Borehole','Borehole Version')),
 CHECK(jsonb_typeof(value) IN ('string','number','boolean','null')));
ALTER TABLE public.borehole_library_cells ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.borehole_library_cells FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.borehole_library_cells TO drillops_business;
CREATE POLICY cells_read ON public.borehole_library_cells FOR SELECT TO drillops_business USING(business_private.library_allowed(workspace_id,business_project_id,false));
CREATE POLICY cells_insert ON public.borehole_library_cells FOR INSERT TO drillops_business WITH CHECK(business_private.library_allowed(workspace_id,business_project_id,true));
CREATE POLICY cells_update ON public.borehole_library_cells FOR UPDATE TO drillops_business USING(business_private.library_allowed(workspace_id,business_project_id,true)) WITH CHECK(business_private.library_allowed(workspace_id,business_project_id,true));
