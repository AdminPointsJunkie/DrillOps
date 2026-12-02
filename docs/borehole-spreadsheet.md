# Borehole library spreadsheet

Open Project → Borehole library. Choose a site and worksheet tab. Every source column is included, including blank columns; scroll horizontally for wider worksheets. Column headings sort, and each column has a search filter. Use `[empty]` or `[not empty]` to find missing or populated values. Filtering and sorting cover the complete worksheet before pagination.

Double-click a cell (or focus it and press F2) to edit. Enter or leaving the cell saves; Escape cancels. Project, Borehole and Borehole Version are read-only because they identify linked records. Editing requires write access to the library's workspace project. A conflicting edit is rejected rather than overwriting another person's correction.

Saved corrections are highlighted and recorded with before/after values in the audit log. Original imported rows remain unchanged. QA/QC applies the corrections and invalidates cached results when they change. These edits update the DrillOps library; they do not write back to the original workbook or an external 1Point database.
