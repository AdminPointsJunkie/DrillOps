import fs from "node:fs/promises";
import path from "node:path";
import { Workbook } from "./portable-workbook.mjs";
import {TAIL_FIELDS} from './audit_bore_tails.mjs';

function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === "--input") options.input = argv[++index];
    else if (token === "--output") options.output = argv[++index];
    else if (token === "--preview-dir") options.previewDir = argv[++index];
    else if (token === "--master-source") options.masterSource = argv[++index];
    else if (token === "--survey-source") options.surveySource = argv[++index];
    else if (token === "--gas-register-source") options.gasRegisterSource = argv[++index];
    else if (token === "--base-source") options.baseSource = argv[++index];
    else if (token === "--base-source-state") options.baseSourceState = argv[++index];
    else if (token === "--gas-source") options.gasSource = argv[++index];
    else if (token === "--gas-source-state") options.gasSourceState = argv[++index];
    else throw new Error(`Unknown argument: ${token}`);
  }
  if (!options.input || !options.output || !options.previewDir) {
    throw new Error(
      "Usage: build_combined_audit_report.mjs --input audit.json --output report.xlsx " +
        "--preview-dir previews [--base-source source.dwg] [--gas-source source.dwg]",
    );
  }
  return options;
}

function columnName(index) {
  let value = index + 1;
  let name = "";
  while (value > 0) {
    value -= 1;
    name = String.fromCharCode(65 + (value % 26)) + name;
    value = Math.floor(value / 26);
  }
  return name;
}

function issuesText(row) {
  return row.issues.map((issue) => `[${issue.severity}] ${issue.issue}`).join("\n");
}

function displayStatus(row) {
  if (row.status === 'REVIEW') return 'REVIEW';
  if (row.status === 'FAIL') return 'FAIL';
  return row.issues.some(issue => ['Critical', 'High', 'Medium'].includes(issue.severity)) ? 'REVIEW' : 'PASS';
}

function statusLine(rows, label) {
  return `${label}: ${rows.filter(row => displayStatus(row) === 'PASS').length} passed, ` +
    `${rows.filter(row => displayStatus(row) === 'FAIL').length} exceptions, ` +
    `${rows.filter(row => displayStatus(row) === 'REVIEW').length} review.`;
}

function setWidths(sheet, widths, rowCount) {
  widths.forEach((width, index) => {
    sheet.getRange(`${columnName(index)}1:${columnName(index)}${rowCount}`).format.columnWidth =
      width;
  });
}

function styleTableSheet(sheet, headers, rows, tableName, widths, wrapColumns = []) {
  sheet.showGridLines = false;
  const lastColumn = columnName(headers.length - 1);
  const lastRow = Math.max(2, rows.length + 1);
  sheet.getRange(`A1:${lastColumn}1`).values = [headers];
  sheet.getRange(`A1:${lastColumn}1`).format = {
    fill: "#315D49",
    font: { bold: true, color: "#FFFFFF" },
    verticalAlignment: "center",
    wrapText: true,
  };
  sheet.getRange(`A1:${lastColumn}1`).format.rowHeight = 32;
  if (rows.length) {
    sheet.getRange(`A2:${lastColumn}${rows.length + 1}`).values = rows;
    sheet.tables.add(`A1:${lastColumn}${rows.length + 1}`, true, tableName);
  }
  setWidths(sheet, widths, lastRow);
  for (const index of wrapColumns) {
    sheet.getRange(`${columnName(index)}2:${columnName(index)}${lastRow}`).format.wrapText = true;
  }
  sheet.freezePanes.freezeRows(1);
}

function addStatusFormatting(sheet, statusColumn, severityColumn, lastRow) {
  sheet.getRange(`${statusColumn}2:${statusColumn}${lastRow}`).conditionalFormats.add("containsText", {
    text: "PASS",
    format: { fill: "#E4EFE6", font: { color: "#006100", bold: true } },
  });
  sheet.getRange(`${statusColumn}2:${statusColumn}${lastRow}`).conditionalFormats.add("containsText", {
    text: "FAIL",
    format: { fill: "#FCE4D6", font: { color: "#9C0006", bold: true } },
  });
  sheet.getRange(`${statusColumn}2:${statusColumn}${lastRow}`).conditionalFormats.add("containsText", {
    text: "REVIEW",
    format: { fill: "#FFF2CC", font: { color: "#7F6000", bold: true } },
  });
  for (const [text, fill, color] of [
    ["Critical", "#C00000", "#FFFFFF"],
    ["High", "#F4B183", "#9C0006"],
    ["Medium", "#FFF2CC", "#7F6000"],
    ["Low", "#E7EFEA", "#26352D"],
  ]) {
    sheet.getRange(`${severityColumn}2:${severityColumn}${lastRow}`).conditionalFormats.add(
      "containsText",
      { text, format: { fill, font: { color, bold: true } } },
    );
  }
}

const options = parseArgs(process.argv.slice(2));
const report = JSON.parse(await fs.readFile(options.input, "utf8"));
const workbook = Workbook.create();
const summary = workbook.worksheets.add("Summary");
const collarExceptions = workbook.worksheets.add("Collar Exceptions");
const collarAll = workbook.worksheets.add("Collar All");
const gasExceptions = workbook.worksheets.add("Gas Exceptions");
const gasAll = workbook.worksheets.add("Gas All");
const tailExceptions = workbook.worksheets.add('Tail Exceptions');
const tailAll = workbook.worksheets.add('Tail All');
const tailDetails = workbook.worksheets.add('Tail Details');
const tailInputs = workbook.worksheets.add('Tail Inputs');
const sourceQuality = workbook.worksheets.add("Source Quality");
const basis = workbook.worksheets.add("Audit Basis");

const navy = "#26352D";
const blue = "#315D49";
const paleBlue = "#E7EFEA";
const green = "#E4EFE6";
const red = "#FCE4D6";
const amber = "#FFF2CC";

const collarMasterMissing = report.collar.rows.filter((row) => !row.master).length;
const collarCadMissing = report.collar.rows.filter((row) => !row.cad).length;
const collarIncompleteSurvey = report.collar.rows.filter(
  (row) => row.survey.x == null || row.survey.y == null || row.survey.z == null,
).length;
const collarMasterMismatch = report.collar.rows.filter(
  (row) =>
    row.master &&
    row.survey.x != null &&
    Math.max(
      Math.abs(row.masterVsSurvey.dx ?? 0),
      Math.abs(row.masterVsSurvey.dy ?? 0),
      Math.abs(row.masterVsSurvey.dz ?? 0),
    ) > report.rules.collarToleranceMetres,
).length;
const collarCadMismatch = report.collar.rows.filter(
  (row) =>
    row.cad &&
    row.survey.x != null &&
    Math.max(
      Math.abs(row.cadVsSurvey.dx ?? 0),
      Math.abs(row.cadVsSurvey.dy ?? 0),
      Math.abs(row.cadVsSurvey.dz ?? 0),
    ) > report.rules.collarToleranceMetres,
).length;
const collarAllMatch = report.collar.rows.filter(
  (row) =>
    row.master &&
    row.cad &&
    row.survey.x != null &&
    Math.max(
      Math.abs(row.masterVsSurvey.dx ?? 0),
      Math.abs(row.masterVsSurvey.dy ?? 0),
      Math.abs(row.masterVsSurvey.dz ?? 0),
      Math.abs(row.cadVsSurvey.dx ?? 0),
      Math.abs(row.cadVsSurvey.dy ?? 0),
      Math.abs(row.cadVsSurvey.dz ?? 0),
    ) <= report.rules.collarToleranceMetres,
).length;

function gasExpectedValue(row) {
  return Object.prototype.hasOwnProperty.call(row, "expectedRegisterValue")
    ? row.expectedRegisterValue
    : row.highestRegisterValue;
}

const gasCorrect = report.gas.rows.filter(
  (row) =>
    row.plot &&
    gasExpectedValue(row) != null &&
    Math.abs(row.plot.value - gasExpectedValue(row)) <= 0.005,
).length;
const gasMismatched = report.gas.rows.filter(
  (row) =>
    row.plot &&
    gasExpectedValue(row) != null &&
    Math.abs(row.plot.value - gasExpectedValue(row)) > 0.005,
).length;
const gasMissingPlot = report.gas.rows.filter((row) => !row.plot).length;
const gasNoExpectedValue = report.gas.rows.filter(
  (row) => gasExpectedValue(row) == null,
).length;
const gasMetricLabel = report.rules.gasMetricLabel ?? "Highest sample";
const gasMetricLabelLower = gasMetricLabel.toLowerCase();

summary.showGridLines = false;
summary.getRange("A1:H1").merge();
summary.getRange("A1").values = [[`${report.siteName ?? "Ironbark"} DrillOps | Borehole CAD QAQC`]];
summary.getRange("A1:H1").format = {
  fill: navy,
  font: { bold: true, color: "#FFFFFF", size: 18 },
  verticalAlignment: "center",
};
summary.getRange("A1:H1").format.rowHeight = 34;
summary.getRange("A3:B5").values = [
  ["Generated", new Date(report.generatedAt)],
  ["Collar authority", "Survey Request → Final Pick Ups"],
  ["Tolerance", `±${report.rules.collarToleranceMetres.toFixed(3)} m per X/Y/Z coordinate`],
];
summary.getRange("A3:A5").format = { fill: paleBlue, font: { bold: true, color: navy } };
summary.getRange("B3").format.numberFormat = "yyyy-mm-dd hh:mm";

summary.getRange("A7:G7").merge();
summary.getRange("A7").values = [["Control 1 — Final collar coordinates"]];
summary.getRange("A7:G7").format = { fill: navy, font: { bold: true, color: "#FFFFFF" } };
summary.getRange("A8:G8").values = [[
  "Final-pickup bores",
  "All 3 match",
  "Master mismatch",
  "Master missing",
  "CAD mismatch",
  "CAD missing",
  "Incomplete final XYZ",
]];
summary.getRange("A8:G8").format = {
  fill: blue,
  font: { bold: true, color: "#FFFFFF" },
  horizontalAlignment: "center",
  wrapText: true,
};
summary.getRange("A9:G9").values = [[
  report.collar.rowCount,
  collarAllMatch,
  collarMasterMismatch,
  collarMasterMissing,
  collarCadMismatch,
  collarCadMissing,
  collarIncompleteSurvey,
]];
summary.getRange("A9:G9").format = {
  font: { bold: true, size: 15, color: navy },
  horizontalAlignment: "center",
  borders: { preset: "outside", style: "thin", color: "#D3DED7" },
};
summary.getRange("B9").format.fill = collarAllMatch === report.collar.rowCount ? green : amber;
summary.getRange("C9:G9").conditionalFormats.add("custom", {
  formula: "=C9>0",
  format: { fill: red, font: { color: "#9C0006", bold: true } },
});

summary.getRange("A12:E12").merge();
summary.getRange("A12").values = [[`Control 2 — ${gasMetricLabel} plotted`]];
summary.getRange("A12:E12").format = { fill: navy, font: { bold: true, color: "#FFFFFF" } };
summary.getRange("A13:E13").values = [[
  "Register bores",
  `Correct ${gasMetricLabelLower} plotted`,
  `Wrong ${gasMetricLabelLower} plotted`,
  "No plot linked",
  `No numeric ${gasMetricLabelLower}`,
]];
summary.getRange("A13:E13").format = {
  fill: blue,
  font: { bold: true, color: "#FFFFFF" },
  horizontalAlignment: "center",
  wrapText: true,
};
summary.getRange("A14:E14").values = [[
  report.gas.rowCount,
  gasCorrect,
  gasMismatched,
  gasMissingPlot,
  gasNoExpectedValue,
]];
summary.getRange("A14:E14").format = {
  font: { bold: true, size: 15, color: navy },
  horizontalAlignment: "center",
  borders: { preset: "outside", style: "thin", color: "#D3DED7" },
};
summary.getRange("B14").format.fill = gasCorrect === report.gas.rowCount ? green : amber;
summary.getRange("C14:E14").conditionalFormats.add("custom", {
  formula: "=C14>0",
  format: { fill: red, font: { color: "#9C0006", bold: true } },
});

summary.getRange("A17:H17").merge();
summary.getRange("A17").values = [["Key findings and use"]];
summary.getRange("A17:H17").format = { fill: navy, font: { bold: true, color: "#FFFFFF" } };
summary.getRange("A18:H22").merge();
summary.getRange("A18").values = [[
  statusLine(report.collar.rows, 'Collars') + '\n' + statusLine(report.gas.rows, 'Gas') + '\n' +
    'Review includes medium-severity matching or source concerns. Matching coordinates or gas values alone do not clear those concerns.\n' +
    "The Exceptions sheets include both FAIL and REVIEW rows. The All sheets retain exact coordinates, CAD handles, deltas, source rows and mapping evidence.",
]];
summary.getRange("A18:H22").format = {
  fill: "#F2F2F2",
  font: { color: "#404040" },
  wrapText: true,
  verticalAlignment: "top",
};
setWidths(summary, [21, 21, 18, 18, 18, 18, 19, 18], 24);
summary.freezePanes.freezeRows(1);

const tails=report.tails??{supported:false,rows:[],workbookErrors:[],inputWorkbookCount:0,reason:'Tail checks were not included in this audit.'};
summary.getRange('A25:H25').merge();
summary.getRange('A25').values=[['Control 3 — Coal seam tails and roof intersection POINTs']];
summary.getRange('A25:H25').format={fill:navy,font:{bold:true,color:'#FFFFFF'}};
summary.getRange('A26:F26').values=[['Tail workbooks','Boreholes','Pass','Fail','Review','Workbook errors']];
summary.getRange('A26:F26').format={fill:blue,font:{bold:true,color:'#FFFFFF'},wrapText:true};
summary.getRange('A27:F27').values=[[tails.inputWorkbookCount,tails.rows.length,...['PASS','FAIL','REVIEW'].map(status=>tails.rows.filter(r=>r.status===status).length),tails.workbookErrors.length]];
summary.getRange('A27:F27').format={font:{bold:true,size:15,color:navy},horizontalAlignment:'center'};
summary.getRange('A29:H31').merge();
summary.getRange('A29').values=[[tails.supported ? `Seam ${tails.seam}: roof RL, roof depth and thickness at 2 decimal places; roof intersection POINT Easting, Northing and RL at 3 decimal places. Workbook errors remain visible in Tail Inputs. Ambiguous or shared CAD entities require review.` : `NOT CONFIGURED — ${tails.reason}`]];
summary.getRange('A29:H31').format={fill:tails.supported?paleBlue:amber,wrapText:true,verticalAlignment:'top'};

const tailHeaders=['Bore','Status','Severity','Issues','Seam','Source workbook',...TAIL_FIELDS.flatMap(f=>[`${f.label} expected`,`${f.label} CAD`])];
const tailRows=tails.rows.map(r=>[r.bore,r.status,r.topSeverity??(r.status==='FAIL'?'High':r.status==='REVIEW'?'Medium':'None'),issuesText(r)||'No exceptions',r.seam,path.basename(r.sourceFile),...TAIL_FIELDS.flatMap(f=>[r.expected[f.field]??'',r.cad[f.field]??''])]);
const tailWidths=[15,12,12,65,10,40,...TAIL_FIELDS.flatMap(()=>[19,19])];
styleTableSheet(tailAll,tailHeaders,tailRows,'TailAllTable',tailWidths,[3,5]);
const tailExceptionRows=tailRows.filter(r=>r[1]!=='PASS');
styleTableSheet(tailExceptions,tailHeaders,tailExceptionRows,'TailExceptionsTable',tailWidths,[3,5]);
addStatusFormatting(tailAll,'B','C',Math.max(2,tailRows.length+1));
addStatusFormatting(tailExceptions,'B','C',Math.max(2,tailExceptionRows.length+1));
for(const sheet of [tailAll,tailExceptions]){sheet.getRange(`G2:L${Math.max(2,tailRows.length+1)}`).format.numberFormat='0.00';sheet.getRange(`M2:R${Math.max(2,tailRows.length+1)}`).format.numberFormat='0.000';}
const detailRows=tails.rows.flatMap(r=>r.checks.map(c=>[r.bore,c.label,c.status,c.expected??'',c.cad??'',c.difference??'',c.decimals,c.issue||'',c.cadLayer||'',c.cadHandle||'',c.cadX??'',c.cadY??'',c.anchorHandle||'',c.anchorX??'',c.anchorY??'',path.basename(r.sourceFile)]));
styleTableSheet(tailDetails,['Bore','Check','Status','Expected','CAD','Difference','Decimals','Issue','CAD layer','CAD handle','CAD Easting','CAD Northing','Bore label handle','Bore label Easting','Bore label Northing','Source workbook'],detailRows,'TailDetailsTable',[15,25,12,18,18,18,10,65,40,15,18,18,18,18,18,40],[7,8,15]);
tailDetails.getRange(`D2:F${Math.max(2,detailRows.length+1)}`).format.numberFormat='0.000';
const tailInputRows=(report.tailWorkbookSet?.files||[]).map(file=>{
  const errors=tails.workbookErrors.filter(e=>e.sourceRole===file.role),matched=tails.rows.filter(r=>(r.sourceRoles||[r.sourceRole]).includes(file.role));
  return [file.role,file.name,matched.map(r=>r.bore).join(', '),errors.length?'REVIEW':'READ',errors.map(e=>e.error).join(' • '),report.inputs[file.role]?.path||'',report.inputs[file.role]?.sha256||''];
});
for(const error of tails.workbookErrors.filter(e=>!e.sourceRole))tailInputRows.push(['','',error.bore||'','REVIEW',error.error,'','']);
if(!tails.supported)tailInputRows.push(['','','','NOT CONFIGURED',tails.reason,'','']);
styleTableSheet(tailInputs,['Source role','Workbook','Bore','Read status','Issues','Verified local copy','SHA-256'],tailInputRows,'TailInputsTable',[24,42,20,20,75,85,70],[1,4,5]);

const collarHeaders = [
  "Bore",
  "Status",
  "Severity",
  "Issues",
  "Survey row",
  "Pickup date",
  "Pickup ID",
  "Surveyor",
  "Survey Easting",
  "Survey Northing",
  "Survey RL",
  "Master row",
  "Master Easting",
  "Master Northing",
  "Master RL",
  "CAD layer",
  "CAD handle",
  "CAD Easting",
  "CAD Northing",
  "CAD RL",
  "Master-Survey dE",
  "Master-Survey dN",
  "Master-Survey dRL",
  "CAD-Survey dE",
  "CAD-Survey dN",
  "CAD-Survey dRL",
];
const collarRows = report.collar.rows.map((row) => [
  row.bore,
  displayStatus(row),
  row.topSeverity,
  issuesText(row) || "No exceptions",
  row.survey.row,
  row.survey.pickupDate ?? "",
  row.survey.pickupId,
  row.survey.surveyor,
  row.survey.x,
  row.survey.y,
  row.survey.z,
  row.master?.row ?? "",
  row.master?.x ?? "",
  row.master?.y ?? "",
  row.master?.z ?? "",
  row.cad?.layer ?? "",
  row.cad?.handle ?? "",
  row.cad?.x ?? "",
  row.cad?.y ?? "",
  row.cad?.z ?? "",
  row.masterVsSurvey.dx ?? "",
  row.masterVsSurvey.dy ?? "",
  row.masterVsSurvey.dz ?? "",
  row.cadVsSurvey.dx ?? "",
  row.cadVsSurvey.dy ?? "",
  row.cadVsSurvey.dz ?? "",
]);
const collarWidths = [
  13, 10, 12, 65, 11, 13, 18, 12, 16, 17, 12, 11, 16, 17, 12, 30, 12, 16, 17,
  12, 14, 14, 14, 14, 14, 14,
];
const collarExceptionRows = collarRows.filter((row) => row[1] !== "PASS");
styleTableSheet(
  collarExceptions,
  collarHeaders,
  collarExceptionRows,
  "CollarExceptionsTable",
  collarWidths,
  [3],
);
styleTableSheet(collarAll, collarHeaders, collarRows, "CollarAllTable", collarWidths, [3]);
addStatusFormatting(collarExceptions, "B", "C", collarExceptionRows.length + 1);
addStatusFormatting(collarAll, "B", "C", collarRows.length + 1);
for (const sheet of [collarExceptions, collarAll]) {
  sheet.getRange(`I2:Z${Math.max(2, sheet === collarAll ? collarRows.length + 1 : collarExceptionRows.length + 1)}`)
    .format.numberFormat = "0.000";
}

const gasHeaders = [
  "Bore",
  "Status",
  "Severity",
  "Issues",
  "Register row",
  "Core date",
  "Location",
  "Sample count",
  "Sample 1",
  "Sample 2",
  "Sample 3",
  "Sample 4",
  "Sample 5",
  "Sample 6",
  gasMetricLabel,
  "Register max",
  "Pass / Fail",
  "Plotted value",
  "Plot difference",
  "CAD text",
  "CAD layer",
  "CAD handle",
  "Plot Easting",
  "Plot Northing",
  "Nearest-label distance",
  "Second bore",
  "Mapping margin",
];
const gasRows = report.gas.rows.map((row) => {
  const register = row.selectedRegister;
  const samples = register?.sampleValues ?? [];
  return [
    row.bore,
    displayStatus(row),
    row.topSeverity,
    issuesText(row) || "No exceptions",
    register?.row ?? "",
    register?.coreDate ?? "",
    register?.location ?? "",
    register?.sampleCount ?? 0,
    ...Array.from({ length: 6 }, (_, index) => samples[index] ?? ""),
    gasExpectedValue(row) ?? "",
    register?.registerMax ?? "",
    register?.passFail ?? "",
    row.plot?.value ?? "",
    row.plot && gasExpectedValue(row) != null
      ? Math.round((row.plot.value - gasExpectedValue(row)) * 1000) / 1000
      : "",
    row.plot?.text ?? "",
    row.plot?.layer ?? "",
    row.plot?.handle ?? "",
    row.plot?.x ?? "",
    row.plot?.y ?? "",
    row.plot?.nearestLabelDistance ?? "",
    row.plot?.secondLabelBore ?? "",
    row.plot?.mappingMargin ?? "",
  ];
});
const gasWidths = [
  13, 10, 12, 65, 12, 13, 28, 13, 11, 11, 11, 11, 11, 11, 14, 13, 12, 13, 14, 20,
  18, 12, 16, 17, 18, 13, 15,
];
const gasExceptionRows = gasRows.filter((row) => row[1] !== "PASS");
styleTableSheet(
  gasExceptions,
  gasHeaders,
  gasExceptionRows,
  "GasExceptionsTable",
  gasWidths,
  [3, 6],
);
styleTableSheet(gasAll, gasHeaders, gasRows, "GasAllTable", gasWidths, [3, 6]);
addStatusFormatting(gasExceptions, "B", "C", gasExceptionRows.length + 1);
addStatusFormatting(gasAll, "B", "C", gasRows.length + 1);
for (const sheet of [gasExceptions, gasAll]) {
  const lastRow = sheet === gasAll ? gasRows.length + 1 : gasExceptionRows.length + 1;
  sheet.getRange(`I2:S${Math.max(2, lastRow)}`).format.numberFormat = "0.00";
  sheet.getRange(`W2:AA${Math.max(2, lastRow)}`).format.numberFormat = "0.000";
}

sourceQuality.showGridLines = false;
sourceQuality.getRange("A1:D1").merge();
sourceQuality.getRange("A1").values = [["Source Quality Profile"]];
sourceQuality.getRange("A1:D1").format = {
  fill: navy,
  font: { bold: true, color: "#FFFFFF", size: 16 },
};
sourceQuality.getRange("A3:D3").values = [["Source", "Metric", "Value", "Interpretation"]];
sourceQuality.getRange("A3:D3").format = {
  fill: blue,
  font: { bold: true, color: "#FFFFFF" },
};
const qualityRows = [
  ["Master", `Rows on ${report.masterSheet ?? "All Holes Final"}`, report.sourceQuality.masterRows, "All used rows, including non-site and blank-formula rows."],
  ["Master", `Normalised ${report.siteName ?? "Ironbark"} bore IDs`, report.sourceQuality.masterBores, "Unique IDs used for reconciliation."],
  ["Master", "Duplicate normalised IDs", report.sourceQuality.masterDuplicateBores, "Requires review because a single authoritative collar is expected."],
  ["Survey", "Rows on Final Pick Ups", report.sourceQuality.surveyRows, "Explicit final-survey population."],
  ["Survey", "Normalised bore IDs", report.sourceQuality.surveyBores, "Unique IDs audited."],
  ["Survey", "Duplicate normalised IDs", report.sourceQuality.surveyDuplicateBores, "Latest valid Pickup Date then last row selected."],
  ["Survey", "Invalid or blank pickup dates", report.sourceQuality.surveyInvalidPickupDates, "Coordinates remain auditable, but final-survey provenance is weakened."],
  ["Base CAD copy", "Candidate collar POINTs", report.sourceQuality.basePointsConsidered, "Non-zero-Z POINTs excluding roof-intercept layers."],
  ["Base CAD copy", "Bore-ID labels", report.sourceQuality.baseBoreLabels, "Used to corroborate point association."],
  ["Gas register", "Surface rows with bore IDs", report.sourceQuality.gasRegisterRows, `One expected ${gasMetricLabelLower} selected per bore.`],
  ["Gas register", "Unique bores", report.sourceQuality.gasRegisterBores, "Audit population."],
  ["Gas register", "Duplicate bores", report.sourceQuality.gasRegisterDuplicateBores, `Highest ${gasMetricLabelLower} across duplicate rows is used.`],
  ["Gas CAD copy", "Configured result values", report.sourceQuality.gasCadValues, `Numeric text on: ${(report.gasResultLayers ?? ["Gas Results"]).join(", ")}.`],
  ["Gas CAD copy", "Unassigned values", report.sourceQuality.gasCadUnassignedValues, "No eligible register bore label within 60 m."],
];
sourceQuality.getRange(`A4:D${3 + qualityRows.length}`).values = qualityRows;
sourceQuality.tables.add(`A3:D${3 + qualityRows.length}`, true, "SourceQualityTable");
setWidths(sourceQuality, [19, 35, 14, 75], 3 + qualityRows.length);
sourceQuality.getRange(`D4:D${3 + qualityRows.length}`).format.wrapText = true;
sourceQuality.freezePanes.freezeRows(3);

basis.showGridLines = false;
basis.getRange("A1:C1").merge();
basis.getRange("A1").values = [["Audit Basis & Provenance"]];
basis.getRange("A1:C1").format = {
  fill: navy,
  font: { bold: true, color: "#FFFFFF", size: 16 },
};
basis.getRange("A3:C3").values = [["Item", "Value", "Notes"]];
basis.getRange("A3:C3").format = { fill: blue, font: { bold: true, color: "#FFFFFF" } };
const basisRows = [
  ["Master source workbook", options.masterSource ?? "Not supplied", "Source was not edited."],
  ["Master audit copy", report.inputs.master.path, `SHA-256 ${report.inputs.master.sha256}`],
  ["Survey Request source workbook", options.surveySource ?? "Not supplied", "Source was not edited."],
  ["Survey Request audit copy", report.inputs.survey.path, `SHA-256 ${report.inputs.survey.sha256}`],
  ["Gas Compliance source register", options.gasRegisterSource ?? "Not supplied", "Source was not edited."],
  ["Gas Compliance audit copy", report.inputs.gasRegister.path, `SHA-256 ${report.inputs.gasRegister.sha256}`],
  ["Base-map source DWG", options.baseSource ?? "Not supplied", "Source was not edited; DXF came from a local audit copy."],
  ["Base-map audit DXF", report.inputs.baseDxf.path, `SHA-256 ${report.inputs.baseDxf.sha256}`],
  ["Gas-results source DWG", options.gasSource ?? "Not supplied", "Source was not edited; DXF came from a local audit copy."],
  ["Gas-results audit DXF", report.inputs.gasDxf.path, `SHA-256 ${report.inputs.gasDxf.sha256}`],
  ["Final-survey rule", report.rules.finalSurvey, "Final Pick Ups is treated as the authority for collar XYZ."],
  ["Collar tolerance", `${report.rules.collarToleranceMetres.toFixed(3)} m per coordinate`, "A bore passes only when E, N, and RL each meet tolerance."],
  ["CAD collar selection", report.rules.cadCollar, "Candidate layer and entity handle are retained in the detail sheets."],
  ["Gas plotting rule", report.rules.gasHighest, report.site === "carborough" ? "Carborough uses Weighted Average; Ironbark retains the highest-sample rule." : "The workbook Maximum Sample Value is independently recalculated from Samples 1–6."],
  ["Gas CAD mapping", report.rules.gasCadMapping, "Nearest/second-nearest distances and mapping margin are retained for auditability."],
  [
    "Base drawing saved state",
    "Local copy of the last saved source file",
    options.baseSourceState ?? "Only the saved disk file is included; unsaved live changes are outside this audit.",
  ],
  [
    "Gas drawing saved state",
    "Local copy of the last saved source file",
    options.gasSourceState ?? "Only the saved disk file is included; unsaved live changes are outside this audit.",
  ],
];
basis.getRange(`A4:C${3 + basisRows.length}`).values = basisRows;
basis.tables.add(`A3:C${3 + basisRows.length}`, true, "AuditBasisTable");
setWidths(basis, [29, 92, 75], 3 + basisRows.length);
basis.getRange(`B4:C${3 + basisRows.length}`).format.wrapText = true;
basis.freezePanes.freezeRows(3);

await fs.mkdir(path.dirname(options.output), { recursive: true });
await fs.mkdir(options.previewDir, { recursive: true });

await workbook.save(options.output);
console.log(`Saved ${options.output}`);
