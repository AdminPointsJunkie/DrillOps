-- Mixed-site LMP evidence belongs to the contractor, not an invented campaign.
-- Unassigned records remain subject to the existing RLS: workspace admins only,
-- visible with no selected project/campaign. Actual campaign grants are unchanged.
ALTER TABLE public.eos_lmp_imports
 ALTER COLUMN business_project_id DROP NOT NULL,
 ALTER COLUMN campaign_id DROP NOT NULL,
 ADD CONSTRAINT eos_lmp_imports_scope_pair CHECK ((business_project_id IS NULL) = (campaign_id IS NULL)),
 ADD CONSTRAINT eos_lmp_imports_workspace_fkey FOREIGN KEY(workspace_id) REFERENCES public.business_workspaces(id),
 DROP CONSTRAINT eos_lmp_imports_workspace_id_business_project_id_campaign_i_key,
 ADD CONSTRAINT eos_lmp_imports_workspace_id_business_project_id_campaign_i_key
 UNIQUE NULLS NOT DISTINCT (workspace_id,business_project_id,campaign_id,sha256);
ALTER TABLE public.eos_lmp_pages
 ALTER COLUMN business_project_id DROP NOT NULL,
 ALTER COLUMN campaign_id DROP NOT NULL,
 ADD CONSTRAINT eos_lmp_pages_scope_pair CHECK ((business_project_id IS NULL) = (campaign_id IS NULL)),
 ADD CONSTRAINT eos_lmp_pages_workspace_fkey FOREIGN KEY(workspace_id) REFERENCES public.business_workspaces(id);

-- Private recovery record, never exposed to app clients. Original PDF bytes stay
-- in eos_lmp_imports; their hash and all other fields are checked before/after.
CREATE TABLE business_private.retired_lmp_campaigns (
 campaign_id uuid PRIMARY KEY, workspace_id uuid NOT NULL,
 snapshot jsonb NOT NULL, retired_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON business_private.retired_lmp_campaigns FROM PUBLIC,anon,authenticated,drillops_business;

DO $$
DECLARE target record; ref record; n bigint; matches integer;
 before_imports jsonb; before_pages jsonb; after_imports jsonb; after_pages jsonb;
BEGIN
 SELECT count(*) INTO matches FROM public.business_campaigns c
 JOIN public.business_projects p ON p.id=c.project_id
 JOIN public.business_workspaces w ON w.id=c.workspace_id
 WHERE lower(w.name)='argo nr' AND p.name='Earthworks' AND c.name='LMP Combined 2026';
 IF matches=0 THEN RETURN; END IF;
 IF matches<>1 THEN RAISE EXCEPTION 'Ambiguous LMP import container; no records changed'; END IF;
 SELECT c.id AS campaign_id,c.project_id,c.workspace_id,c.legacy_project_id
 INTO STRICT target FROM public.business_campaigns c
 JOIN public.business_projects p ON p.id=c.project_id
 JOIN public.business_workspaces w ON w.id=c.workspace_id
 WHERE lower(w.name)='argo nr' AND p.name='Earthworks' AND c.name='LMP Combined 2026'
 FOR UPDATE OF c,p;
 PERFORM 1 FROM public.projects WHERE id=target.legacy_project_id FOR UPDATE;
 LOCK TABLE public.eos_lmp_imports,public.eos_lmp_pages IN SHARE ROW EXCLUSIVE MODE;
 IF EXISTS(SELECT 1 FROM public.business_campaigns WHERE project_id=target.project_id AND id<>target.campaign_id)
 OR EXISTS(SELECT 1 FROM public.business_shares WHERE project_id=target.project_id OR campaign_id=target.campaign_id)
 THEN RAISE EXCEPTION 'LMP container has other campaigns or access grants; preserve and review them first'; END IF;

 -- Fail before deleting any hierarchy row if another dataset references it.
 -- This also covers legacy ON DELETE CASCADE relationships, which must not fire.
 FOR ref IN
  SELECT cols.table_name,cols.column_name FROM information_schema.columns cols
  JOIN information_schema.tables t USING(table_catalog,table_schema,table_name)
  WHERE cols.table_schema='public' AND t.table_type='BASE TABLE'
  AND cols.table_name NOT IN ('eos_lmp_imports','eos_lmp_pages','projects','business_campaigns')
  AND (cols.column_name IN ('business_project_id','campaign_id') OR
   (cols.column_name IN ('project_id','allocated_project_id','legacy_project_id') AND cols.data_type IN ('integer','bigint')))
 LOOP
  EXECUTE format('SELECT count(*) FROM public.%I WHERE %I=%L',ref.table_name,ref.column_name,
   CASE WHEN ref.column_name='business_project_id' THEN target.project_id::text
        WHEN ref.column_name='campaign_id' THEN target.campaign_id::text ELSE target.legacy_project_id::text END) INTO n;
  IF n>0 THEN RAISE EXCEPTION 'Referenced by %.% (% rows); no records changed',ref.table_name,ref.column_name,n; END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM public.projects WHERE business_project_id=target.project_id AND id<>target.legacy_project_id)
 THEN RAISE EXCEPTION 'Other legacy projects use this project; no records changed'; END IF;

 SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.id),'[]') INTO before_imports FROM
  (SELECT id,workspace_id,filename,sha256,page_count,created_by,created_at,md5(source_pdf) AS pdf_md5
   FROM public.eos_lmp_imports WHERE campaign_id=target.campaign_id) x;
 SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.id),'[]') INTO before_pages
 FROM public.eos_lmp_pages p WHERE p.campaign_id=target.campaign_id;
 INSERT INTO business_private.retired_lmp_campaigns(campaign_id,workspace_id,snapshot)
 VALUES(target.campaign_id,target.workspace_id,jsonb_build_object(
  'project',(SELECT to_jsonb(p) FROM public.business_projects p WHERE id=target.project_id),
  'campaign',(SELECT to_jsonb(c) FROM public.business_campaigns c WHERE id=target.campaign_id),
  'legacy_project',(SELECT to_jsonb(p) FROM public.projects p WHERE id=target.legacy_project_id),
  'imports',before_imports,'pages',before_pages,
  'reason','LMP is a company contractor; mixed-site sources have no verified campaign assignment'));

 UPDATE public.eos_lmp_pages SET business_project_id=NULL,campaign_id=NULL WHERE campaign_id=target.campaign_id;
 UPDATE public.eos_lmp_imports SET business_project_id=NULL,campaign_id=NULL WHERE campaign_id=target.campaign_id;
 -- Break the legacy/hierarchy reference cycle without touching any report.
 UPDATE public.business_campaigns SET legacy_project_id=NULL WHERE id=target.campaign_id;
 DELETE FROM public.projects WHERE id=target.legacy_project_id;
 DELETE FROM public.business_campaigns WHERE id=target.campaign_id;
 DELETE FROM public.business_projects WHERE id=target.project_id;

 SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.id),'[]') INTO after_imports FROM
  (SELECT id,workspace_id,filename,sha256,page_count,created_by,created_at,md5(source_pdf) AS pdf_md5
   FROM public.eos_lmp_imports WHERE id IN (SELECT (x->>'id')::uuid FROM jsonb_array_elements(before_imports) x)) x;
 SELECT coalesce(jsonb_agg(to_jsonb(p)-'business_project_id'-'campaign_id' ORDER BY p.id),'[]') INTO after_pages
 FROM public.eos_lmp_pages p WHERE p.id IN (SELECT (x->>'id')::uuid FROM jsonb_array_elements(before_pages) x);
 IF before_imports<>after_imports OR after_pages<>(
  SELECT coalesce(jsonb_agg(x-'business_project_id'-'campaign_id' ORDER BY x->>'id'),'[]') FROM jsonb_array_elements(before_pages) x)
 THEN RAISE EXCEPTION 'LMP preservation check failed; rolling back the entire change'; END IF;
END $$;
