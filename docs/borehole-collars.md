# Master borehole collar table

Data opens on a unified collar table. The grain is one workspace + resolved mine site + trimmed, uppercase borehole ID. Campaign, source file and 1Point version do not create another collar row. Suffixes, punctuation and leading zeroes remain significant.

The read model combines the current published 1Point headers (including saved cell corrections), borehole plans, active master-borehole registers and EOS activity. Each refresh reads current records. Original source rows are retained; this is a unified operational view, not a destructive migration of source tables.

Campaign labels come from borehole planning assignments and EOS activity. The campaign selected when uploading an entire master workbook is provenance only, because that workbook can include many years of holes. If a hole has several actual campaign labels, the table displays them together and flags the row for review.

Explicit site labels are used first. Otherwise, a site is resolved only from a single known site for the source's campaign, or from an exact hole ID that appears at just one known site. Ambiguous mine matches remain visible as Unassigned. At Ironbark, short site IDs such as `26-011` normalize to `IB-26-011`, preserving zeroes and suffixes. A site ID used in the borehole column links to a real hole only when an explicit site-ID-to-borehole mapping is unique. Real boreholes sharing a pad remain distinct, and ambiguous pad aliases are flagged. Original identifiers remain in provenance and the 1Point export.

Saved 1Point cell corrections take precedence, followed by populated 1Point header values, master registers, EOS and planning values. Coordinate differences within 0.01 m and text case differences count as matching, while original precision is retained. Other differing values remain inspectable on the collar; the selected value does not overwrite any source. EOS start uses the first dated drilling evidence, depth uses the greatest recorded drilling depth, and completion requires explicit completion evidence. Intermediate shallower EOS depths do not conflict with a deeper final collar. Planned depth is a separate field.

Planned and cancelled holes remain in the table but are exempt from missing-1Point-header checks and the missing-header summary count. Actual start/completion evidence takes precedence over stale planning status. Abandoned holes are not automatically exempt.

The default layout shows core collar fields. All collar fields exposes additional populated header fields in the same table. Opening a borehole shows field provenance, differences and linked records. Detailed datasets retains existing editing; changes are picked up by the master table on refresh.

Site, campaign, text, drilling dates and review filters apply to the unified rows. Historical exclusion removes every EF-prefixed hole, IB numbers below 458 and CD numbers below 1700, including their suffixes; boundary holes remain. Date filtering uses completion, falling back to start; undated holes do not match a date range.

Export collar table downloads all matching collar rows, regardless of pagination, using DrillOps columns. Export 1Point workbook continues to export the selected site's original imported worksheet names, column order, version keys and detailed rows, with saved corrections. It does not silently invent 1Point version keys for EOS-only holes.

The API clears only the currently selected business-project/campaign filters for the read transaction. Workspace ID, the scoped database role and actual sharing grants remain enforced by database row security. Every source query also explicitly constrains workspace ID.

Verification: `backend/test_borehole_collars.py` covers source consolidation, differences, campaign provenance, site ambiguity, suffixes, depth semantics, historical boundaries, date filtering, scoped reads and full filtered export. Existing grid/export tests cover unchanged 1Point contracts. `tests/data-workspace.browser.cjs` exercises the master table, source details, worksheet navigation, existing Data pages and mobile layout.
