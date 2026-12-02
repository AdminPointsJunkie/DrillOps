# Borehole library

In Project, select a campaign and open **Borehole library**. Upload a 1Point `.xlsx` drillhole export, wait for validation, review worksheet counts and source projects, then publish. The selected campaign is the destination; the source Project field is retained separately. Historical rows are not filtered by campaign year.

Supported sheets: Borehole Header, Casing, Cementing, Drilling, Geologists, Lithology, Point Loads, Sample Dispatch, RMU & Defects. All populated values and source column names are retained. Source project, borehole and version identify a hole. Missing headers are explicitly flagged, with no invented coordinates. Source codes and coordinate datums are not translated. Formula/error cells, duplicate headers, unknown sheets, unheaded values and missing row identities fail validation.

The library is separate from operational planning. Publishing atomically switches the active complete snapshot. Previous snapshots remain available in history and can be republished. Reuploading an identical file reuses its validated snapshot. Do not upload a partial workbook to replace a full library unless that replacement is intended.

Limits: 60 MB compressed, 600 MB expanded, 500,000 populated rows. Parsing and inserts run in a background thread in bounded batches; the page polls saved progress. A failed import never replaces published data. A worker restart can interrupt processing; after 30 minutes without progress, reupload the workbook. Failed/interrupted imports are visible in history. Temporary uploads are removed when processing finishes.

Database tables: `borehole_library_imports`, `borehole_library_headers`, `borehole_library_records`. The migration must be applied before the backend release. The authenticated backend uses existing campaign RLS and explicit write checks; direct anon/authenticated Data API grants are absent. Composite foreign keys enforce consistent campaign scope. All detail queries are paginated and use the complete version identity.

Validation: backend parser/access tests, existing register and application access tests, UI regression (`node tests/test-borehole-library-ui.cjs`), full source workbook reconciliation, and transaction-only database RLS tests.

## QA/QC report

Open **Project → QA/QC report** after publishing a workbook. The report runs read-only data-integrity checks against the complete published snapshot. Filters select findings by severity, check, worksheet and borehole/source/version. Summary totals, coverage and the check inventory always describe the complete snapshot, with filtered finding counts shown separately.

Each finding includes the exact source workbook row, borehole version, triggering values and a suggested action. Errors and review items are distinct; optional missing sheets are informational coverage. Review findings do not authorize correction. No automatic findings is not geological sign-off or laboratory QA/QC certification. Source datum codes, survey accuracy, assay standards, blanks, analytical duplicates and laboratory precision are not independently assessed.

Ruleset 1.0 checks source-header presence; coordinate and total-depth completeness; numeric values; UTM zone range; interval completeness, sign and order; zero-length intervals; depths beyond the header total; identical repeated detail rows; overlapping drilling/lithology intervals; internal lithology gaps; lithology percentages; recovery beyond run length; date parsing/order; and sample dispatch identifiers. Beyond-depth, overlap, gap and recovery comparisons use a 0.01 m tolerance. Lithology intervals are compared separately for each source RecordSeqFlag value; equal intervals can describe multiple components and are not overlap findings. Versions are never joined together.

**Print report / PDF** includes every matching finding, coverage, checks, limitations, source SHA256, import ID, ruleset, generation time and reviewer space. Printing supports up to 5,000 matching findings; use filters for a larger selection. **Export findings CSV** exports the entire filtered selection without pagination, with source provenance and formula-safe cells. The report stays pinned to one published import while filtering/exporting; Run / refresh selects the current active import.

Reports are calculated on demand and cached in process for up to ten minutes (two snapshots maximum). Campaign authorization is rechecked before every report or export, including cache hits. A server-side cursor bounds source-row memory. The source-row count is reconciled to the import manifest; incomplete source reads fail visibly. No report table or modification of source records is required. The calculations are inspectable in `backend/borehole_qaqc.py` and routes in `backend/borehole_qaqc_api.py`.

Tests: `pytest backend/test_borehole_qaqc.py` and `node tests/test-borehole-qaqc-ui.cjs` (with existing repository dependencies). Full supplied-workbook validation reconciled 190,563 source rows and 2,067 borehole versions. This local validation does not mean the workbook has been uploaded or published to the live library.
