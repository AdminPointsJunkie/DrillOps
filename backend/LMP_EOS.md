# LMP Earthworks

Select the **LMP** Earthworks contractor in the normal EOS contractor selector.
**Import reports** contains its PDF importer and saved sources, **Earthworks Activity
Reports** contains the combined register and viewer, and **Production Report**
contains its Earthworks period report. **Associated charges** opens reviewed row
costs; **Rate library** shows the supplied SOR. There is no separate LMP navigation
section. Old `eos.html?view=lmp` bookmarks open LMP under Production Report.
Other Earthworks contractors do not receive LMP data merely by sharing its category.
LMP and MCC are company contractors with the Earthworks work type, just as DEPCO
and Mitchells are Drilling contractors. They do not define projects or campaigns.
The former `Earthworks / LMP Combined 2026` import container has been removed.
Its mixed-site source reports are retained without a campaign assignment, including
original PDF bytes, page IDs, OCR, documents, revisions and edit history. Choose LMP
in the normal EOS contractor selector and **All projects** to see them. Workspace
home has an **Open all projects** card, and filtered LMP screens show an **All
projects, including unassigned** button directly above the report/review grid.
Changing campaign while reviewing LMP refreshes the saved rows for that scope;
unsaved edits and active reviews must be finished before changing scope. Existing
workspace administrators retain access; campaign-only grants do not gain access to
unassigned reports. New uploads still require an actual selected campaign.
The LMP **Rate library** includes fleet mapping. Imported call signs appear as
unmapped until a workspace administrator selects an equipment rate (and optional
labour default). Mappings can be applied explicitly to empty fields on unreviewed
rows; they never establish billable quantities or approve charges.
The importer stages OCR results in a spreadsheet-style grid, one activity per row.
Work details, equipment/costs and water/raw details are column groups. Source-page
buttons open a compact preview and saved PDF downloads. Draft edits survive source
previews and column changes; **Save draft edits** does not import. Only **Import
selected rows** includes a selected row in activity and production reports. Unknown
dates, rates and quantities remain visible as unresolved issues. **Include imported
rows** enables later corrections without importing the same row again.
To enter an activity missed during extraction, choose its source page above the
grid and select **Add row**. The new row is appended to that page and shares its
report date and default operator. Enter the activity details, then save the draft
or select the row and import it. Adding or saving does not import it automatically.
Pages can contain up to 100 rows, including removed rows.
Existing company/project/campaign access still applies. No workstream or site
classification is required. Imports require a selected campaign and editor access;
reads can combine all permitted campaigns in the selected scope.

## Data and calculations

- Original PDFs are retained privately in `eos_lmp_imports`; each page has immutable
  OCR, editable document, revision and previous-document audit history. The source
  viewer downloads the complete original byte-for-byte or a single-page PDF copy
  extracted from that saved original without rasterising or reducing scan quality.
  The copies remain available after refresh and do not depend on the local upload.
- Upload up to 25 MB / 100 pages. The browser extracts pages sequentially through
  the existing server-side OpenAI Responses helper/model. Closing the tab stops
  the remaining work. Re-upload the same PDF to resume; its SHA-256 prevents a
  second import in the same campaign. Failed pages can be retried; an interrupted
  extraction reservation expires after five minutes. Different scans remain
  separate evidence; overlapping person/equipment intervals are withheld in the
  combined report for duplicate review.
- Landscape/portrait/rotated LMP forms, row-level operators, raw times, raw SMU,
  written tasks/locations/water tallies and explicit hole/pad/site IDs are retained.
  OCR is untrusted. Blank cells are not carried forward as facts, missing times
  are not fabricated, and the model never calculates charges.
- The supplied SOR is transcribed as 52 versioned rate items in `lmp_rates.py`.
  Money uses Decimal and rounds each charge to cents. Reviewers confirm billable
  labour hours and equipment quantities independently. Equipment call signs are
  not automatically mapped to machine classes. SMU differences are not silently
  charged against a row because some pairs cover a whole shift.
- Source `operator` can be empty when each row names its own operator. Workstream,
  site, hole, pad and site-code fields remain editable and optional.
- Only reviewed, valid rows enter the base-cost subtotal. Missing times/rates,
  overlapping labour/machines, unsupported standby charges and excessive daily
  quantities remain unresolved. Zero is distinct from unresolved.
- Monthly / four-hour minimums and mobilisation/demobilisation are visible schedule
  conditions, **not automatically charged**. The attachment does not establish
  each hire period, full month, applicable work order, GST treatment or standby
  entitlement. This release does not produce an approved invoice or post costs
  into the drilling ledger. Non-chargeable rows can retain duplicate evidence.
- Date filters are inclusive, weekly groups start Monday, month groups use calendar
  months. Undated rows remain visible as exceptions. Page-processing status counts
  cover the accessible scope, even when dates are filtered. CSV contains activity
  details and warnings; Print / save PDF produces the period summary on demand.
  Automatic scheduled generation/email delivery is not implemented.

## Endpoints

## Fleet mappings and staging

Rate library fleet mappings are workspace configuration. Existing workspace admins
may save a normalized call sign (case/spaces/hyphens only), equipment description,
equipment rate, optional labour rate and notes. No rates are seeded from OCR.
Read access follows the selected EOS workspace; discovered unmapped call signs
come only from accessible source pages. Ditto marks are excluded. Mapping revisions
reject stale saves and retain prior settings in audit history. No identity/access
grants change, and the table is inaccessible to public/anon/authenticated clients.

New extraction uses mappings only to suggest empty rate/description fields.
Explicit `POST /eos/lmp/fleet/apply` fills the same empty fields on unreviewed rows
in the current selected scope, including imported rows that remain unreviewed.
It preserves existing values, quantities, imported/reviewed flags and source OCR;
each changed page gets a revision and prior-document audit entry. Costs remain
unresolved until quantities and transcription are reviewed.

Extracted rows are staged (`imported=false`, also the default for older documents).
Only the explicit staging import endpoint may set imported=true. Production
`/report` excludes staged rows, preserving original source row numbers, and staged
overlaps cannot affect imported costs. Staging saves may append activities while
preserving existing row positions and import status; added rows always start staged.
Existing rows cannot be physically deleted, and removed rows retain their positions.
Original OCR remains unchanged and the prior document is retained in audit history.
Importing a row does not approve its costs.

Fleet routes: `GET /eos/lmp/fleet`, `GET/PUT /eos/lmp/fleet/{call_sign}`,
`POST /eos/lmp/fleet/apply`. PUT requires revision0 for a new mapping and the
current revision for an existing mapping. The additive fleet migration is
`20261204215313_lmp_fleet_mappings.sql`.

Staging routes: `GET /eos/lmp/staging`, `POST /eos/lmp/staging/save`,
`POST /eos/lmp/staging/import`. The staging module enforces atomic optimistic saves
and scope-checked selected-row imports.

`/eos/lmp/catalog`, `/imports` (POST), `/pages` (cursor pagination),
`/pages/{id}` (GET/PUT with revision), `/pages/{id}/image`,
`/pages/{id}/pdf` (add `?original=true` for the complete original),
`/pages/{id}/extract` (POST), `/report?start=&end=&period=day|week|month`.

All routes require the existing EOS grant. RLS uses `business_private.allowed`;
the database grants no direct `anon` or `authenticated` table access. Original
sources and audit records never receive public URLs. No account grants are changed.

## Activity coding and period reporting

The catalog includes 17 operational activity codes covering safety, pre-start,
travel, active work, excavation, water delivery/loading, dust suppression, vacuum
work, rehabilitation, mobilisation, servicing, standby, delays, breaks and support.
Rows default to Unclassified. Task-based suggestions require explicit acceptance;
selecting a code does not set rates, quantities, review status or import status.
Original OCR is retained and activity edits follow the existing revision history.

The review grid saves activity codes before import. Imported rows carry the code,
label and category into the register, CSV and printable Production Report. Reports
group activity counts, confirmed hours and reviewed base costs by day, Monday-based
week or calendar month; uncoded rows and unresolved time/costs remain visible.

Production Reports use the shared white A4 document and repeating DrillOps header.
The main diagram aligns the drilling reports' regional weather strip above daily
stacked columns for active earthworks, other work and unclassified time. Productive
activity codes count as active earthworks; no duration is inferred for unresolved
rows. Donuts show activity share and workstream allocations, a line chart shows
period costs, and bars compare activity costs, sites and equipment hours. Weather
loads independently through the existing weather endpoint; unavailable observations
remain gaps. Long breakdowns continue across chart panels without dropping groups.
Both Print / save PDF and browser printing use this
layout; the activity register and CSV retain the detailed source rows.

Confirmed activity hours require a reviewed, dated interval and a known operator.
Missing or ditto identities and overlapping operator/equipment intervals are
excluded pending review. These operational hours remain separate from billable
quantities and may be confirmed while equipment rates are still unmapped. Search
filters apply to the displayed report totals. Staged rows remain excluded.

## Verification

Run `python -m pytest backend/test_lmp_activities.py backend/test_lmp.py backend/test_lmp_fleet.py backend/test_lmp_staging.py backend/test_earthworks.py backend/test_app_access.py -q`.
The browser test `tests/lmp.browser.cjs` exercises the actual EOS shell with mocked
API results. Set `NODE_PATH` to an available Playwright package and `CHROME_PATH`
to Chrome, then run the test. It serves this checkout's `docs` on a temporary local
port. Generated screenshots and fixtures belong in `tmp/`, not the repository.

The additive migration is `supabase/migrations/20261204193553_lmp_eos_imports.sql`.
Live database isolation checks used rollback-only fixtures (campaign grant,
read-only denial, unshared-campaign denial, cross-workspace denial).
