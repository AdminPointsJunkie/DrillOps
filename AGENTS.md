# DrillOps working preferences

- Fetch `origin` and inspect the latest `origin/main` before reviewing or changing DrillOps code. Do not assume an existing local checkout matches the live application.
- Integrate completed, verified changes into `main` by default unless explicitly instructed otherwise.
- Always make completed, verified DrillOps changes live: push to `origin/main`, follow deployment, and verify the production site. Do not stop at a local commit or ask again for permission to publish routine requested updates.
- Preserve unrelated local work and newer remote changes when integrating updates.

## Business platform structure (confirmed 18 November 2026)

- EOS, Account and Project are applications within one shared business platform. They use the same company workspace, project/campaign hierarchy, user accounts and permissions.
- The hierarchy is **Company -> Workspace -> Project -> Campaign**. Each company has its own workspace. The current company/workspace is **ARGO NR**; all existing business reports and data belong to ARGO NR.
- Under ARGO NR, **Exploration** is a project. **Ironbark No1 2026** is an example campaign within that project. Do not assume the legacy client/project/program field names already implement this hierarchy; map existing records explicitly before any migration.
- Contractors such as Weatherfords, DEPCO and Mitchells remain distinct contractors associated with work in the hierarchy. They are not company workspaces or substitutes for projects/campaigns.
- LMP and MCC are Earthworks contractors; DEPCO and Mitchells are Drilling contractors. Earthworks is a contractor work type, not a separate project. Do not create contractor-specific projects/campaigns such as "LMP Combined 2026" to hold imports. Preserve mixed-source reports without inventing campaign assignments.
- Each user has an individual account and specific permissions. John O'Leary is the **Platform Admin**, with all platform permissions. Preserve his existing administrator access; do not infer an administrator grant for other users.
- Workspace administrators manage sharing and access to projects and campaigns through **Workspace Settings**, within their authorized scope.
- Keep company workspaces isolated. Apply permissions consistently across EOS, Account and Project, including reads, imports, exports, reports and updates. Backend authorization must enforce access; UI filtering alone is insufficient.
- This is the target structure for future implementation. Recording it does not establish that the current database, sharing controls or every endpoint already implement it. Preserve existing records and verify mappings and permissions when implementing changes.

## Workspace workflow refinements (18 November 2026)

- Campaigns do not have clients in the product workflow. Preserve legacy client fields only as compatibility metadata.
- Contractors belong to the company workspace and are reusable across its projects and campaigns. Weatherfords is Geophysical Logging, not Drilling; contractor type selects the KPI set and report layout.
- Workspace Settings is a full page. The company workspace landing page presents projects and campaigns; do not restore the redundant top workspace/project/campaign dropdown bar.
- EOS and Weatherfords imports must target the selected workspace/project/campaign. Weatherfords shows only its own logging importer.

## Historical borehole library (confirmed 2 December 2026)

- Imported historical boreholes belong to workspace site libraries, not drilling campaigns. Do not attach a historical archive to the 2026 campaign or infer campaign membership from its import date.
- Library browsing, imports and QA/QC must work independently of the campaign selector.

## Unified borehole data (confirmed 4 December 2026)

- Data is a separate application alongside EOS, Account and Project. Borehole database, QA/QC, data quality, samples and Labs belong in Data.
- Present one master collar row per workspace, site and borehole. Campaign is an attribute, not a different borehole identity or a partition of the underlying evidence. Match 1Point, master-register, planner and EOS records by exact normalized hole identity and resolved site; preserve suffixes and show conflicting values.
- Historical holes remain in the same table. The optional historical filter excludes every EF-prefixed hole, IB numbers below 458 and CD numbers below 1700 (all EF holes confirmed historical on 4 December 2026). Do not assign campaigns from workbook upload destinations or dates.
- DrillOps may use its own table layout and fields. Preserve the original 1Point worksheet names, column order, version keys and detail rows in the 1Point workbook export. Retain source records and corrections for audit.
- Apply workspace isolation and actual sharing grants throughout. Selected campaign filters may be removed for unified reads; permission grants must remain enforced.

- Planned and cancelled holes are not expected in 1Point until actual drilling evidence exists. For Ironbark, normalize short site IDs such as `26-011` to `IB-26-011`; pad IDs in borehole columns may link only through a unique explicit site-to-hole match. Preserve original identifiers and distinct real holes sharing a pad.
