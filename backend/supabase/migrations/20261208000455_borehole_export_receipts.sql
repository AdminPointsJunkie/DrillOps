-- Prepared workbook receipts are not upload confirmations.
CREATE TABLE IF NOT EXISTS public.borehole_library_export_receipts (
 id uuid PRIMARY KEY, import_id uuid NOT NULL, workspace_id uuid NOT NULL,
 business_project_id uuid NOT NULL, site_name text NOT NULL,
 prepared_at timestamptz NOT NULL DEFAULT now(), import_sha256 text NOT NULL,
 workbook_sha256 text NOT NULL CHECK(workbook_sha256 ~ '^[0-9a-f]{64}$'),
 snapshot_sha256 text NOT NULL CHECK(snapshot_sha256 ~ '^[0-9a-f]{64}$'),
 row_counts jsonb NOT NULL CHECK(jsonb_typeof(row_counts)='object'),
 FOREIGN KEY(import_id,workspace_id,business_project_id)
   REFERENCES public.borehole_library_imports(id,workspace_id,business_project_id)
);
CREATE INDEX IF NOT EXISTS borehole_library_export_latest
 ON public.borehole_library_export_receipts(workspace_id,site_name,prepared_at DESC);
ALTER TABLE public.borehole_library_export_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.borehole_library_export_receipts FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON public.borehole_library_export_receipts TO drillops_business;
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid='public.borehole_library_export_receipts'::regclass AND polname='export_receipts_read') THEN
 CREATE POLICY export_receipts_read ON public.borehole_library_export_receipts FOR SELECT TO drillops_business
 USING(business_private.library_allowed(workspace_id,business_project_id,false));
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid='public.borehole_library_export_receipts'::regclass AND polname='export_receipts_insert') THEN
 CREATE POLICY export_receipts_insert ON public.borehole_library_export_receipts FOR INSERT TO drillops_business
 WITH CHECK(business_private.library_allowed(workspace_id,business_project_id,false) AND EXISTS (
   SELECT 1 FROM public.borehole_library_imports i WHERE i.id=import_id
     AND i.workspace_id=borehole_library_export_receipts.workspace_id
     AND i.business_project_id=borehole_library_export_receipts.business_project_id
     AND i.site_name=borehole_library_export_receipts.site_name
     AND i.sha256=borehole_library_export_receipts.import_sha256 AND i.status='published'));
 END IF;
END $$;
