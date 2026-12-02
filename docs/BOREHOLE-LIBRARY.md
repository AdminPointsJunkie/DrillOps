# Borehole library

In Project, select a campaign and open **Borehole library**. Upload a 1Point `.xlsx` drillhole export, wait for validation, review worksheet counts and source projects, then publish. The selected campaign is the destination; the source Project field is retained separately. Historical rows are not filtered by campaign year.

Supported sheets: Borehole Header, Casing, Cementing, Drilling, Geologists, Lithology, Point Loads, Sample Dispatch, RMU & Defects. All populated values and source column names are retained. Source project, borehole and version identify a hole. Missing headers are explicitly flagged, with no invented coordinates. Source codes and coordinate datums are not translated. Formula/error cells, duplicate headers, unknown sheets, unheaded values and missing row identities fail validation.

The library is separate from operational planning. Publishing atomically switches the active complete snapshot. Previous snapshots remain available in history and can be republished. Reuploading an identical file reuses its validated snapshot. Do not upload a partial workbook to replace a full library unless that replacement is intended.

Limits: 60 MB compressed, 600 MB expanded, 500,000 populated rows. Parsing and inserts run in a background thread in bounded batches; the page polls saved progress. A failed import never replaces published data. A worker restart can interrupt processing; after 30 minutes without progress, reupload the workbook. Failed/interrupted imports are visible in history. Temporary uploads are removed when processing finishes.

Database tables: `borehole_library_imports`, `borehole_library_headers`, `borehole_library_records`. The migration must be applied before the backend release. The authenticated backend uses existing campaign RLS and explicit write checks; direct anon/authenticated Data API grants are absent. Composite foreign keys enforce consistent campaign scope. All detail queries are paginated and use the complete version identity.

Validation: backend parser/access tests, existing register and application access tests, UI regression (`node tests/test-borehole-library-ui.cjs`), full source workbook reconciliation, and transaction-only database RLS tests.
