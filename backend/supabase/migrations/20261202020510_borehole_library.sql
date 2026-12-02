-- Each published import is an immutable, complete source snapshot.
CREATE UNIQUE INDEX IF NOT EXISTS projects_library_scope_identity ON public.projects(id,workspace_id,business_project_id,campaign_id);
CREATE TABLE public.borehole_library_imports (
 id uuid PRIMARY KEY,
 project_id integer NOT NULL REFERENCES public.projects(id),
 workspace_id uuid NOT NULL,
 business_project_id uuid NOT NULL,
 campaign_id uuid NOT NULL,
 filename text NOT NULL,
 sha256 text NOT NULL,
 status text NOT NULL CHECK(status IN ('processing','ready','published','failed')),
 active boolean NOT NULL DEFAULT false,
 summary jsonb NOT NULL DEFAULT '{}',
 progress text NOT NULL DEFAULT '',
 error text,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(id,workspace_id,business_project_id,campaign_id),
 FOREIGN KEY(project_id,workspace_id,business_project_id,campaign_id)
 REFERENCES public.projects(id,workspace_id,business_project_id,campaign_id),
 FOREIGN KEY(workspace_id,business_project_id,campaign_id)
 REFERENCES public.business_campaigns(workspace_id,project_id,id),
 CHECK(NOT active OR status='published')
);
CREATE UNIQUE INDEX borehole_library_one_active ON public.borehole_library_imports(project_id) WHERE active;
CREATE INDEX borehole_library_import_history ON public.borehole_library_imports(project_id,created_at DESC);
CREATE TABLE public.borehole_library_headers (
 import_id uuid NOT NULL,
 workspace_id uuid NOT NULL,
 business_project_id uuid NOT NULL,
 campaign_id uuid NOT NULL,
 source_project text NOT NULL,
 borehole text NOT NULL,
 version text NOT NULL,
 source_row integer NOT NULL,
 fields jsonb NOT NULL CHECK(jsonb_typeof(fields)='object'),
 PRIMARY KEY(import_id,source_project,borehole,version),
 FOREIGN KEY(import_id,workspace_id,business_project_id,campaign_id)
 REFERENCES public.borehole_library_imports(id,workspace_id,business_project_id,campaign_id) ON DELETE CASCADE
);
CREATE TABLE public.borehole_library_records (
 import_id uuid NOT NULL,
 workspace_id uuid NOT NULL,
 business_project_id uuid NOT NULL,
 campaign_id uuid NOT NULL,
 source_project text NOT NULL,
 borehole text NOT NULL,
 version text NOT NULL,
 sheet text NOT NULL,
 source_row integer NOT NULL,
 from_depth double precision,
 to_depth double precision,
 fields jsonb NOT NULL CHECK(jsonb_typeof(fields)='object'),
 PRIMARY KEY(import_id,sheet,source_row),
 FOREIGN KEY(import_id,workspace_id,business_project_id,campaign_id)
 REFERENCES public.borehole_library_imports(id,workspace_id,business_project_id,campaign_id) ON DELETE CASCADE,
 FOREIGN KEY(import_id,source_project,borehole,version)
 REFERENCES public.borehole_library_headers(import_id,source_project,borehole,version)
);
CREATE INDEX borehole_library_hole_details ON public.borehole_library_records(import_id,source_project,borehole,version,sheet,source_row);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['borehole_library_imports','borehole_library_headers','borehole_library_records'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,anon,authenticated',t);
  EXECUTE format('GRANT SELECT,INSERT,UPDATE,DELETE ON public.%I TO drillops_business',t);
  EXECUTE format('CREATE POLICY library_read ON public.%I FOR SELECT TO drillops_business USING(business_private.allowed(workspace_id,business_project_id,campaign_id,false,false))',t);
  EXECUTE format('CREATE POLICY library_insert ON public.%I FOR INSERT TO drillops_business WITH CHECK(business_private.allowed(workspace_id,business_project_id,campaign_id,true,false))',t);
  EXECUTE format('CREATE POLICY library_update ON public.%I FOR UPDATE TO drillops_business USING(business_private.allowed(workspace_id,business_project_id,campaign_id,true,false)) WITH CHECK(business_private.allowed(workspace_id,business_project_id,campaign_id,true,false))',t);
  EXECUTE format('CREATE POLICY library_delete ON public.%I FOR DELETE TO drillops_business USING(business_private.allowed(workspace_id,business_project_id,campaign_id,true,false))',t);
 END LOOP;
END $$;
