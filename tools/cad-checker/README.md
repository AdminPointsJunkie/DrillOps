# DrillOps CAD QAQC

Portable Windows checker v1.3.0 for **Ironbark and Carborough Downs collar coordinates and gas-result drawings**, plus **Ironbark coal seam intersections on borehole tails** and **reviewed collar corrections**. Extract the whole folder and open **DrillOps CAD QAQC.exe**. No installation or ChatGPT connection is required.

## Run and sync

1. Choose **Ironbark** or **Carborough Downs**. Ironbark uses `H:\7. Tech Services`; Carborough uses `G:\16. Technical Services`. Browse to the equivalent company-network folder when needed. Each site's folder selection is remembered separately.
2. Select the installed AutoCAD Core Console (`accoreconsole.exe`). AutoCAD LT 2026 is supported by the tested workflow. A working licensed AutoCAD installation is required; Autodesk software is not included.
3. Select the output folder and click **Run & sync**. Ironbark defaults to `H:\7. Tech Services\12. Exploration\Borehole Tools\Borehole QAQC`; each site's saved output selection is retained. The checker makes verified local copies, exports the two drawings, compares collars, gas values and supported coal seam tails, and verifies the resulting Excel workbook. Carborough's legacy `.xls` master is converted from its local copy using **installed Microsoft Excel**, with macros, external-link updating and recalculation disabled. Ironbark does not require Excel.
4. DrillOps opens in your browser. Sign in and select the intended company there. The Data Import page receives the completed audit through a temporary local connection. Credentials remain in your browser. Keep the checker open until the sync outcome appears.

Your browser may ask to allow the DrillOps site to connect to the local checker. This is browser local-network access, not a ChatGPT extension or file-upload dependency. If syncing is unavailable, the complete evidence remains in the output folder for manual import in DrillOps.

## Fix collars

1. Complete an audit or select a completed run in **Audit**, using the matching site. Open **Fix collars** and **Load collars**. **Needs review only** starts selected; clear it to see all collars, or use **Find hole**.
2. Select one hole. Compare its Survey, Master and CAD POINT XYZ values. Choose the complete XYZ source you trust and tick the other files to update. Nothing is selected automatically; the tool copies the recorded coordinate set without transforming its datum.
3. Click **Preview changes**. Review each exact file, worksheet/cell or CAD POINT handle and every before/after value. Missing, duplicate, stale, locked or unsupported targets are blocked.
4. Tick **I have reviewed the listed file changes**, then **Apply reviewed changes**. The native worker verifies staged changes, locks the originals, creates verified backups and records the outcome. Changing the selected run, hole, source or target invalidates the preview.
5. A successful file update retains a readable receipt and starts a fresh QAQC run. Normal DrillOps sync imports that refreshed audit. If the audit cannot run, the app reports that the files were updated and keeps the receipt; it does not claim that an audit succeeded or that the 1Point database was overwritten.

**Open last receipt** opens the most recent local correction result. Correction commands run through a local CLI, never an HTTP write route. The staged legacy-XLS worker changes only local transaction copies using installed Excel with macros, links, events and recalculation disabled. It rejects formulas in target cells and verifies the other worksheet values, formulas, names and cell formatting after saving in the original XLS format. Unsupported macro/chart/drawing-object workbooks are blocked. Formula results may need recalculation when the workbook is next opened; the receipt records this.

Ironbark Master, Survey and CAD updates are supported. For Carborough Downs, the master XLS and CAD drawing are read-only correction targets in this release: the master contains VBA, and the CAD save changes unrelated reference metadata. Their recorded coordinates remain available as sources for eligible Survey updates. Make Carborough master or CAD corrections in Excel or AutoCAD, then run QAQC again. The staged worker has passed nonmacro XLS preservation tests; it does not claim to preserve the current macro-enabled master.

## Files and results

Ironbark uses these five source files relative to its source folder:

- `12. Exploration/IB Master Borehole Spreadsheet.xlsx`
- `12. Exploration/2. Survey Request/IB- Survey Requests.xlsx`
- `12. Exploration/Ironbark Gas Compliance Register.xlsx`
- `9. Drawing Register/1. Drawings/IB6000 OVERLAYS/IB6006 Ironbark No1 Borehole Base Map.dwg`
- `9. Drawing Register/1. Drawings/IB6000 OVERLAYS/IB6007 Ironbark No1 Gas Compliance Results.dwg`

Ironbark also reads the borehole tail workbooks under `12. Exploration/0. 2026/9_Borehole QAQC/AutoCAd Audit/Borehole Tails`, relative to the same source folder. The LHD intervals supply Leichhardt roof RL, roof depth, seam thickness and the roof-intercept easting, northing and elevation. These are compared with the base-map seam annotations and actual POINT coordinates, using the original tail audit's rounding and matching rules. The roof-intercept layer accepts the two known spellings `Borehole Leichhardt Roof Intercept` and `Borehole Leichardt Roof Intercept`, including either name prefixed with `New `. Version 1.2.1 fixes detection of `New Borehole Leichardt Roof Intercept`; all three point coordinates are still checked against the workbook. Missing, ambiguous or invalid evidence produces exceptions or review findings. Workbook read errors remain visible separately; they do not become successful checks.

Carborough Downs uses:

- `17. Exploration/Master Borehole Spreadsheet.xls`
- `17. Exploration/2026/2026 CD Survey Requests.xlsx`
- `4. Gas Drainage/16.4.1  Results/CDCMC Gas Compliance Register.xlsx`
- `11. Drawing Register/29. Drawings/CD6000 OVERLAYS/CD6001 BHBasemap.dwg`
- `11. Drawing Register/29. Drawings/CD6000 OVERLAYS/CD6015 Gas Compliance Results.dwg`

The network fallbacks are `\\IB-FILE-01\Ironbark_No1\7. Tech Services` and `\\fitzroyoz.com\global\Carborough Downs (G)\16. Technical Services`. Carborough uses the `CDJV All Holes Final` master sheet and completed `Final Pick Ups` survey evidence. It compares the register's weighted average from the 1.34 g/cc ARD block, falling back to the 1.35 block when needed. Ironbark retains its highest-sample rule. Borehole suffixes, including C, R and STK, remain distinct.

Completed runs are retained in `%LOCALAPPDATA%\DrillOps\CAD QAQC\runs\<run_id>`. A complete extra copy goes into your chosen output folder. Site names appear in history and report filenames. The run contains the Excel report, detailed audit JSON, verification JSON, source-copy metadata and a SHA-256 manifest. Exact source/copy/DXF paths and engine hashes are retained; Carborough also binds the original XLS to the converted analysis XLSX by separate hashes. Original files are rehashed at completion and again before browser sync; changed sources require a fresh run.

The findings and workbook distinguish **exceptions**, **review** and **passed**. A medium-severity matching concern is review, even if the original audit engine labels the raw JSON row PASS. The workbook Exceptions sheets include FAIL and REVIEW rows; the All sheets retain full evidence. Coal seam/tail results form a third metric group and are included in the evidence uploaded to DrillOps. Carborough's tail source is **Not configured**; its collar and gas checks continue independently and do not use Ironbark tail files. Runs made before tail support display **Not checked** for that group.

The compact checklist lists eighteen categories, including seam roof RL, seam roof depth, thickness and tail-intersection X/Y/Z. A tick means the check was performed in the selected completed run; findings show its results. Boxes stay empty before completion. A dash identifies no applicable records or an explicitly unconfigured tail source; the checklist heading and tooltips distinguish these cases. Expand or collapse the list beside the results without changing any audit data.

Only saved source-file content is checked. The **Audit** workflow does not change source files. **Fix collars** changes only the files explicitly selected and reviewed by the user. AutoCAD may resolve absolute Xrefs from their original network locations; collar corrections do not modify those references. Numeric comparisons parse the separate local base-map and gas DXFs and do not use Xref INSERT geometry. Relative references benefit from preserved original filenames in one local source-copies folder.

## Portable runtime and privacy

The first launch extracts the supplied `runtime-win-x64.zip` beside the EXE. Keep this archive and all `engine`/JavaScript files with the EXE. Windows .NET Framework 4.8 and a writable extraction folder are required. There is no installer, service or scheduled task. The build is not code-signed.

The bridge listens only on `127.0.0.1` at a random port. Each native session has a random 256-bit key; only the two exact DrillOps website origins are allowed. The key is carried in the browser URL fragment and held in memory. Settings contain paths only. The bridge exposes four fixed routes, accepts no file paths or commands over HTTP, and expires after 15 minutes of inactivity or eight hours total. Closing the native checker stops only its owned bridge and audit processes.

## Build and verification

Run `build-gui.ps1` with the existing Windows PowerShell/.NET Framework compiler. It builds the x64 executable without installing packages. Run `runtime\node.exe --test tests\runner.test.mjs tests\bridge.test.mjs tests\carborough-engine.test.mjs` for orchestration, checksum, timeout, source-mutation, site isolation, identity and bridge-access tests. Tests use temporary fixtures and no real AutoCAD session.

Run `tests\checklist-smoke.ps1` for headless checklist state tests, including completed history, site-specific labels, failed sync, new-run resets, tail source errors, old runs without tail evidence and Carborough's unconfigured tail source. It launches no GUI or audit and removes its temporary test executable afterward.

For an unattended local run, `runtime\node.exe run-cli.mjs --config settings.json` accepts a JSON object with `profile` (`ironbark` or `carborough`), `sourceRoot`, `outputRoot` and `autoCadPath`. Existing settings without a profile continue to select Ironbark. The CLI creates the same verified evidence bundle; it does not sign into DrillOps or upload results.

Node.js and ExcelJS redistribution notices are in the runtime archive and extracted runtime folder. The checker bundles no Autodesk or Microsoft Office binary and grants no Autodesk or Office licence.
