-- Historical borehole archives are site libraries, never campaign planning records.
CREATE OR REPLACE FUNCTION business_private.library_allowed(w uuid,p uuid,write_access boolean)
RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT COALESCE(w::text=current_setting('app.workspace_id',true)
 AND (current_setting('app.workspace_admin',true)='true'
 OR p::text=ANY(string_to_array(current_setting(CASE WHEN write_access THEN 'app.write_projects' ELSE 'app.read_projects' END,true),','))),false);
$$;
REVOKE ALL ON FUNCTION business_private.library_allowed(uuid,uuid,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION business_private.library_allowed(uuid,uuid,boolean) TO drillops_business;
ALTER TABLE public.borehole_library_imports ADD COLUMN site_name text;
ALTER TABLE public.borehole_library_imports ADD COLUMN original_import_scope jsonb NOT NULL DEFAULT '{}';
UPDATE public.borehole_library_imports SET site_name='Carborough Downs'
 WHERE summary->'source_projects'='["CDOWNS"]'::jsonb;
ALTER TABLE public.borehole_library_imports ALTER COLUMN site_name SET NOT NULL;
ALTER TABLE public.borehole_library_imports ADD CONSTRAINT library_site_check CHECK(site_name IN ('New Burton','Broadlea','Ironbark No.1','Carborough Downs'));
DO $$ DECLARE r record; t text; BEGIN
 FOR r IN SELECT conrelid::regclass AS tbl,conname FROM pg_constraint
 WHERE contype='f' AND conrelid IN ('public.borehole_library_imports'::regclass,'public.borehole_library_headers'::regclass,'public.borehole_library_records'::regclass)
 AND pg_get_constraintdef(oid) LIKE '%campaign_id%' LOOP
  EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I',r.tbl,r.conname);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['borehole_library_imports','borehole_library_headers','borehole_library_records'] LOOP
  EXECUTE format('ALTER TABLE public.%I ALTER COLUMN campaign_id DROP NOT NULL',t);
 END LOOP;
END $$;
ALTER TABLE public.borehole_library_imports ALTER COLUMN project_id DROP NOT NULL;
UPDATE public.borehole_library_imports SET original_import_scope=jsonb_build_object('legacy_project_id',project_id,'campaign_id',campaign_id,'reason','Corrected historical site archive wrongly attached during import'),project_id=NULL,campaign_id=NULL;
UPDATE public.borehole_library_headers SET campaign_id=NULL;
UPDATE public.borehole_library_records SET campaign_id=NULL;
DROP INDEX public.borehole_library_one_active;
CREATE UNIQUE INDEX borehole_library_one_active_site ON public.borehole_library_imports(workspace_id,site_name) WHERE active;
CREATE UNIQUE INDEX borehole_library_workspace_identity ON public.borehole_library_imports(id,workspace_id,business_project_id);
ALTER TABLE public.borehole_library_headers ADD CONSTRAINT library_header_workspace_fk FOREIGN KEY(import_id,workspace_id,business_project_id) REFERENCES public.borehole_library_imports(id,workspace_id,business_project_id) ON DELETE CASCADE;
ALTER TABLE public.borehole_library_records ADD CONSTRAINT library_record_workspace_fk FOREIGN KEY(import_id,workspace_id,business_project_id) REFERENCES public.borehole_library_imports(id,workspace_id,business_project_id) ON DELETE CASCADE;
ALTER TABLE public.borehole_library_imports ADD CONSTRAINT library_no_legacy_campaign CHECK(project_id IS NULL);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['borehole_library_imports','borehole_library_headers','borehole_library_records'] LOOP
  EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT library_no_campaign CHECK(campaign_id IS NULL)',t);
  EXECUTE format('DROP POLICY library_read ON public.%I',t);
  EXECUTE format('DROP POLICY library_insert ON public.%I',t);
  EXECUTE format('DROP POLICY library_update ON public.%I',t);
  EXECUTE format('DROP POLICY library_delete ON public.%I',t);
  EXECUTE format('CREATE POLICY library_read ON public.%I FOR SELECT TO drillops_business USING(business_private.library_allowed(workspace_id,business_project_id,false))',t);
  EXECUTE format('CREATE POLICY library_insert ON public.%I FOR INSERT TO drillops_business WITH CHECK(business_private.library_allowed(workspace_id,business_project_id,true))',t);
  EXECUTE format('CREATE POLICY library_update ON public.%I FOR UPDATE TO drillops_business USING(business_private.library_allowed(workspace_id,business_project_id,true)) WITH CHECK(business_private.library_allowed(workspace_id,business_project_id,true))',t);
  EXECUTE format('CREATE POLICY library_delete ON public.%I FOR DELETE TO drillops_business USING(business_private.library_allowed(workspace_id,business_project_id,true))',t);
 END LOOP;
END $$;
