"""Company-scoped evidence that a 1Point workbook was prepared, not uploaded."""
from hashlib import sha256
from uuid import uuid4
from psycopg2.extras import Json


SCHEMA = """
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
"""


def ensure_export_receipt_schema(get_conn):
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(SCHEMA)


def record_export_prepared(cur, job, output, counts, snapshot_sha256):
    digest = sha256()
    output.seek(0)
    while chunk := output.read(65536):
        digest.update(chunk)
    output.seek(0)
    receipt_id = str(uuid4())
    # Ownership comes from the RLS-visible import, never from client arguments.
    cur.execute("""INSERT INTO borehole_library_export_receipts
        (id,import_id,workspace_id,business_project_id,site_name,import_sha256,workbook_sha256,snapshot_sha256,row_counts)
        SELECT %s,i.id,i.workspace_id,i.business_project_id,i.site_name,i.sha256,%s,%s,%s
        FROM borehole_library_imports i WHERE i.id=%s AND i.status='published'
        RETURNING id,prepared_at""", (receipt_id,digest.hexdigest(),snapshot_sha256,Json(counts),str(job['id'])))
    receipt = cur.fetchone()
    if not receipt:
        raise ValueError('The library is no longer accessible. Prepare the workbook again.')
    return receipt
