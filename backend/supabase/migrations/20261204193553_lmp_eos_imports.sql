-- Originals and OCR remain immutable; reviewed documents have revision history.
CREATE TABLE public.eos_lmp_imports (
 id uuid PRIMARY KEY, workspace_id uuid NOT NULL, business_project_id uuid NOT NULL,
 campaign_id uuid NOT NULL, filename text NOT NULL, sha256 text NOT NULL,
 source_pdf bytea NOT NULL, page_count integer NOT NULL CHECK(page_count BETWEEN 1 AND 100),
 created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(workspace_id,business_project_id,campaign_id,sha256),
 FOREIGN KEY(workspace_id,business_project_id,campaign_id)
 REFERENCES public.business_campaigns(workspace_id,project_id,id)
);
CREATE TABLE public.eos_lmp_pages (
 id uuid PRIMARY KEY, import_id uuid NOT NULL REFERENCES public.eos_lmp_imports(id),
 workspace_id uuid NOT NULL, business_project_id uuid NOT NULL, campaign_id uuid NOT NULL,
 page_number integer NOT NULL CHECK(page_number>0),
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','extracting','ready','blank','other','failed')),
 raw_ocr jsonb, document jsonb, revision integer NOT NULL DEFAULT 1,
 history jsonb NOT NULL DEFAULT '[]', error text NOT NULL DEFAULT '',
 updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(import_id,page_number),
 FOREIGN KEY(workspace_id,business_project_id,campaign_id)
 REFERENCES public.business_campaigns(workspace_id,project_id,id)
);
CREATE INDEX eos_lmp_pages_scope ON public.eos_lmp_pages(workspace_id,business_project_id,campaign_id);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['eos_lmp_imports','eos_lmp_pages'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON public.%I FROM anon,authenticated',t);
  EXECUTE format('GRANT SELECT,INSERT,UPDATE ON public.%I TO drillops_business',t);
  EXECUTE format('CREATE POLICY lmp_read ON public.%I FOR SELECT TO drillops_business USING(business_private.allowed(workspace_id,business_project_id,campaign_id,false))',t);
  EXECUTE format('CREATE POLICY lmp_insert ON public.%I FOR INSERT TO drillops_business WITH CHECK(business_private.allowed(workspace_id,business_project_id,campaign_id,true))',t);
  EXECUTE format('CREATE POLICY lmp_update ON public.%I FOR UPDATE TO drillops_business USING(business_private.allowed(workspace_id,business_project_id,campaign_id,true)) WITH CHECK(business_private.allowed(workspace_id,business_project_id,campaign_id,true))',t);
 END LOOP;
END $$;
