# Master borehole collar table

Data opens on a unified collar table. The grain is one workspace + resolved mine site + trimmed, uppercase borehole ID. Campaign, source file and 1Point version do not create another collar row. Suffixes, punctuation and leading zeroes remain significant.

The read model combines the current published 1Point headers (including saved cell corrections), borehole plans, active master-borehole registers and EOS activity. Each refresh reads current records. Original source rows are retained; this is a unified operational view, not a destructive migration of source tables.

Campaign labels come from borehole planning assignments and EOS activity. The campaign selected when uploading an entire master workbook is provenance only, because that workbook can include many years of holes. If a hole has several actual campaign labels, the table displays them together and flags the row for review.

Explicit site labels are used first. Otherwise, a site is resolved only from a single known site for the source's campaign, or from an exact hole ID that appears at just one known site. Ambiguous mine matches remain visible as Unassigned. At Ironbark, short site IDs such as `26-011` normalize to `IB-26-011`, preserving zeroes and suffixes. A site ID used in the borehole column links to a real hole only when an explicit site-ID-to-borehole mapping is unique. Real boreholes sharing a pad remain distinct, and ambiguous pad aliases are flagged. Original identifiers remain in provenance and the 1Point export.

Saved 1Point cell corrections take precedence, followed by populated 1Point header values, master registers, EOS and planning values. Coordinate differences within 0.01 m and text case differences count as matching, while original precision is retained. Other differing values remain inspectable on the collar; the selected value does not overwrite any source. EOS start uses the first dated drilling evidence, depth uses the greatest recorded drilling depth, and completion requires explicit completion evidence. Intermediate shallower EOS depths do not conflict with a deeper final collar. Planned depth is a separate field.

Planned and cancelled holes remain in the table but are exempt from missing-1Point-header checks and the missing-header summary count. Actual start/completion evidence takes precedence over stale planning status. Abandoned holes are not automatically exempt.

The table uses a dense spreadsheet grid. Double-click a collar cell or press Enter/F2 to edit; Enter saves, Escape cancels, and arrow keys move between cells. A successful save reloads the table and recalculates its differences, counts and filtered membership. Borehole identity, site, campaign links and calculated columns are read-only. Project-level write access is required for every linked project; other users see read-only cells.

`borehole_collar_cells` stores the current value and the source values reviewed when it was chosen. The saved field stops appearing as a difference; other unresolved fields remain highlighted. A later source value outside the reviewed set is flagged again. Optimistic cell tokens reject stale edits. Matching populated 1Point header cells are corrected in the same transaction, across their existing versions, so the original-format workbook, detail grid and QA/QC agree. Original imports and audit history are retained. No 1Point header or version is invented for a hole absent from the library.

Hole category separates Exploration, Gas Riser, SIS, Service Hole and Other. Names and recorded types/purposes provide the initial classification; users can edit it. IB-SV service/infrastructure holes belong to Service Hole. SIS is excluded by default through the category filter, which also supports viewing any category or all categories.

The × at the end of a row removes it from the collar table and its counts without deleting source activity, plans or imports. Undo removal and the Removed rows view restore it. Removal decisions use the same site/hole identity and permission boundary as cell edits.

Company is the only global Data scope. Data does not send the selected project or campaign as request filters, and keeps campaign as a collar attribute. Site, text, drilling dates, category and review controls filter the unified table. Historical exclusion removes every EF-prefixed hole, IB numbers below 458 and CD numbers below 1700, including their suffixes; boundary holes remain. Date filtering uses completion, falling back to start; undated holes do not match a date range.

Export collar table downloads all matching collar rows, regardless of pagination, using DrillOps columns. Export 1Point workbook continues to export the selected site's original imported worksheet names, column order, version keys and detailed rows, with saved corrections. It does not silently invent 1Point version keys for EOS-only holes.

The API clears only the currently selected business-project/campaign filters for the read transaction. Workspace ID, the scoped database role and actual sharing grants remain enforced by database row security. Every source query also explicitly constrains workspace ID.

Data imports contains 1Point upload/validation/history and Ironbark source refresh. A new 1Point upload retains the existing site's access owner; a new site uses the sole writable project or the uniquely named Exploration project. It never adopts a previously selected campaign. Register and Labs reads aggregate accessible records across campaigns; a lab sample retains its campaign attribute when edited.

Verification: `backend/test_borehole_collars.py` covers source consolidation, differences, campaign provenance, site ambiguity, suffixes, depth semantics, historical boundaries, date filtering, scoped reads and full filtered export. Existing grid/export tests cover unchanged 1Point contracts. `tests/data-workspace.browser.cjs` exercises the master table, source details, worksheet navigation, existing Data pages and mobile layout.
