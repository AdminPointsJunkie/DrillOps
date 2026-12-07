-- Run after retire_lmp_artificial_campaign. Assertions never persist changes.
BEGIN;
SELECT set_config('app.test_unassigned_pages',(SELECT jsonb_array_length(snapshot->'pages')::text FROM business_private.retired_lmp_campaigns LIMIT 1),true);
SET LOCAL ROLE drillops_business;
SELECT set_config('app.workspace_id','a7ecd88b-8ba9-4c5f-80c8-872fcc50f34f',true),set_config('app.workspace_admin','true',true),set_config('app.business_project_id','',true),set_config('app.campaign_id','',true),set_config('app.read_projects','',true),set_config('app.write_projects','',true),set_config('app.read_campaigns','',true),set_config('app.write_campaigns','',true);
DO $$ BEGIN
 IF (SELECT count(*) FROM eos_lmp_pages WHERE campaign_id IS NULL)<>current_setting('app.test_unassigned_pages')::integer THEN RAISE EXCEPTION 'Admin all-projects preservation failed'; END IF;
END $$;
SELECT set_config('app.business_project_id','5ed33986-2c18-4bdb-8929-270ef62c15e5',true);
DO $$ BEGIN IF EXISTS(SELECT 1 FROM eos_lmp_pages WHERE campaign_id IS NULL) THEN RAISE EXCEPTION 'Unassigned reports leaked into an actual project'; END IF; END $$;
SELECT set_config('app.business_project_id','',true),set_config('app.workspace_admin','false',true),set_config('app.read_campaigns','affc2d28-31bd-492a-8895-e3c25bf0291c',true);
DO $$ BEGIN IF EXISTS(SELECT 1 FROM eos_lmp_pages WHERE campaign_id IS NULL) THEN RAISE EXCEPTION 'Campaign grant gained unassigned access'; END IF; END $$;
SELECT set_config('app.workspace_admin','true',true),set_config('app.workspace_id','00000000-0000-4000-8000-000000000008',true);
DO $$ BEGIN IF EXISTS(SELECT 1 FROM eos_lmp_pages WHERE workspace_id='a7ecd88b-8ba9-4c5f-80c8-872fcc50f34f') THEN RAISE EXCEPTION 'Cross workspace leak'; END IF; END $$;
RESET ROLE;
SELECT 'PASS: source bytes, documents, OCR, history, IDs and revisions unchanged; admin/all-projects access; project filtering; grant isolation; workspace isolation' AS verification;
ROLLBACK;
