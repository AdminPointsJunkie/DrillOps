# Borehole library spreadsheet

Date columns use **dd/mm/yyyy**, including leading zeros. Edits, Excel pastes and imports convert valid ISO dates and day/month/year values into that format. Dates sort chronologically. Invalid dates are rejected when editing or pasting; invalid imported evidence remains available for QA/QC review.

Choose a worksheet tab and click **Export CSV** to download the complete tab in its original uploaded 1Point format: exact column names and order, blank columns, and original source row order. Exports include saved corrections and dd/mm/yyyy dates, with no added DrillOps columns. All rows are exported, regardless of search filters or pagination. When several site libraries are available, select one site first. CSV files contain one worksheet; select each tab to export it separately.

Open Project → Borehole library. Choose a site and worksheet tab. Every source column is included, including blank columns; scroll horizontally for wider worksheets. Column headings sort, and each column has a search filter. Use `[empty]` or `[not empty]` to find missing or populated values. Filtering and sorting cover the complete worksheet before pagination.

Double-click a cell (or focus it and press F2) to edit. Enter or leaving the cell saves; Escape cancels. Project, Borehole and Borehole Version are read-only because they identify linked records. Editing requires write access to the library's workspace project. A conflicting edit is rejected rather than overwriting another person's correction.

Saved corrections are highlighted and recorded with before/after values in the audit log. Original imported rows remain unchanged. QA/QC applies the corrections and invalidates cached results when they change. These edits update the DrillOps library; they do not write back to the original workbook or an external 1Point database.

## Paste from Excel

Copy a rectangular range in Excel, click its top-left destination cell in DrillOps, then press Ctrl+V (Command+V on Mac). Paste replaces existing values in the current filtered and sorted row order, continuing onto later pages when necessary. Copy values without a header row. Up to 2,000 cells can be pasted at once. Blank Excel cells clear their destination values; quoted tabs, line breaks and quotes are preserved.

The entire range saves together. Invalid values, identity columns, insufficient access, duplicate targets or stale cell revisions reject the paste without partial changes. Ranges cannot extend past the existing worksheet rows or columns. Pasting does not add boreholes or rows. Double-click editing still accepts ordinary text paste into a single cell.
