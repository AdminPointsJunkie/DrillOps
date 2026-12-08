import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { readSheet } from "./portable-workbook.mjs";
import {auditTails} from './audit_bore_tails.mjs';

const COLLAR_TOLERANCE_METRES = 0.01;

function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === "--master") options.master = argv[++index];
    else if (token === "--survey") options.survey = argv[++index];
    else if (token === "--gas-register") options.gasRegister = argv[++index];
    else if (token === "--base-dxf") options.baseDxf = argv[++index];
    else if (token === "--gas-dxf") options.gasDxf = argv[++index];
    else if (token === "--out") options.out = argv[++index];
    else if (token === "--site") options.site = argv[++index];
    else if (token === "--master-sheet") options.masterSheet = argv[++index];
    else if (token === "--tail-inputs") options.tailInputs = argv[++index];
    else throw new Error(`Unknown argument: ${token}`);
  }
  const required = ["master", "survey", "gasRegister", "baseDxf", "gasDxf", "out"];
  for (const key of required) {
    if (!options[key]) throw new Error(`Missing --${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`);
  }
  options.site = clean(options.site || "ironbark").toLowerCase();
  if (!["ironbark", "carborough"].includes(options.site)) {
    throw new Error("--site must be either ironbark or carborough.");
  }
  options.masterSheet ||= options.site === "carborough" ? "CDJV All Holes Final" : "All Holes Final";
  return options;
}

function clean(value) {
  return String(value ?? "").trim();
}

function number(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  const text = clean(value).replaceAll(",", "");
  if (!text || !/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) return null;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}

function gasTextNumber(value) {
  const text = clean(value).replaceAll(",", "");
  const decimals = [...text.matchAll(/[-+]?(?:\d+\.\d+|\.\d+)/g)]
    .map((match) => Number(match[0]))
    .filter((candidate) => Number.isFinite(candidate) && candidate >= 0 && candidate <= 100);
  if (decimals.length) return decimals.at(-1);
  const candidates = [...text.matchAll(/[-+]?\d+/g)]
    .map((match) => Number(match[0]))
    .filter((candidate) => Number.isFinite(candidate) && candidate >= 0 && candidate <= 100);
  return candidates.at(-1) ?? null;
}

function round(value, places = 3) {
  if (value == null || !Number.isFinite(Number(value))) return null;
  const scale = 10 ** places;
  return Math.round((Number(value) + Number.EPSILON) * scale) / scale;
}

function normaliseBore(value, site = "ironbark") {
  const text = clean(value).toUpperCase();
  if (!text) return null;
  if (site === "carborough") {
    const compact = text
      .replace(/\u00A0/g, " ")
      .replace(/\s+/g, "");
    const candidates = [
      ...compact.matchAll(/\bCD-\d{2}-[A-Z0-9-]+\b/g),
      ...compact.matchAll(/\b(?:CD|AN|BC|DV|GR|GF|SV|WT)-?\d{1,5}[A-Z0-9-]{0,5}\b/g),
    ];
    if (!candidates.length) return null;
    return candidates
      .at(0)[0]
      .replace(/^(CD|AN|BC|DV|GR|GF|SV|WT)-(?=\d+(?:[A-Z]|$))/i, "$1");
  }
  const candidates = [
    ...text.matchAll(/\bIB[-\s]?\d{3,4}[A-Z]{0,3}\b/g),
    ...text.matchAll(/\bIB[-\s]?[A-Z]{1,3}[-\s]?\d{1,4}[A-Z]{0,2}\b/g),
  ];
  if (candidates.length === 0) return null;
  return candidates
    .map((match) => match[0].replace(/\s+/g, "").replace(/^IB-?(?=\d)/, "IB"))
    .at(-1);
}

function excelDate(value) {
  if (typeof value === "number" && Number.isFinite(value)) {
    const epoch = Date.UTC(1899, 11, 30);
    return new Date(epoch + value * 86400000);
  }
  const text = clean(value);
  if (!text) return null;
  const match = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (match) {
    const day = Number(match[1]);
    const month = Number(match[2]);
    const year = Number(match[3]);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (
      date.getUTCFullYear() === year &&
      date.getUTCMonth() === month - 1 &&
      date.getUTCDate() === day
    ) return date;
  }
  return null;
}

function isoDate(value) {
  return excelDate(value)?.toISOString().slice(0, 10) ?? null;
}

function rowObjects(values, headerRowIndex = 0) {
  const headers = values[headerRowIndex].map((value, index) => clean(value) || `Column${index + 1}`);
  return values.slice(headerRowIndex + 1).map((row, rowOffset) => ({
    _row: headerRowIndex + rowOffset + 2,
    ...Object.fromEntries(headers.map((header, index) => [header, row[index]])),
  }));
}



function getGroup(entity, code) {
  return entity.groups.find((group) => group.code === code)?.value ?? null;
}

function cleanDxfText(text) {
  return String(text ?? "")
    .replace(/\\P/gi, " ")
    .replace(/\\[A-Za-z][^;]*;/g, "")
    .replace(/[{}]/g, "")
    .replace(/xt\d+;/gi, "")
    .trim();
}

function parseDxfEntities(dxfText) {
  const lines = dxfText.split(/\r?\n/);
  const pairs = [];
  for (let index = 0; index + 1 < lines.length; index += 2) {
    const code = Number(lines[index].trim());
    if (Number.isFinite(code)) pairs.push({ code, value: lines[index + 1].replace(/\r$/, "") });
  }

  const entities = [];
  let section = null;
  let current = null;
  function finish() {
    if (!current || section !== "ENTITIES") return;
    const type = current.type.toUpperCase();
    if (!["TEXT", "MTEXT", "ATTRIB", "POINT"].includes(type)) return;
    const textParts = current.groups
      .filter((group) => group.code === 1 || group.code === 3)
      .map((group) => group.value);
    entities.push({
      type,
      handle: getGroup(current, 5),
      layer: getGroup(current, 8) ?? "",
      text: type === "POINT" ? "" : cleanDxfText(textParts.join("")),
      x: number(getGroup(current, 10)),
      y: number(getGroup(current, 20)),
      z: number(getGroup(current, 30) ?? 0),
      layout: getGroup(current, 410) ?? "Model",
    });
  }

  for (let index = 0; index < pairs.length; index += 1) {
    const pair = pairs[index];
    if (pair.code === 0 && pair.value.trim() === "SECTION") {
      finish();
      current = null;
      const next = pairs[index + 1];
      if (next?.code === 2) {
        section = next.value.trim();
        index += 1;
      }
    } else if (pair.code === 0 && pair.value.trim() === "ENDSEC") {
      finish();
      current = null;
      section = null;
    } else if (section === "ENTITIES" && pair.code === 0) {
      finish();
      current = { type: pair.value.trim(), groups: [] };
    } else if (section === "ENTITIES") {
      current?.groups.push(pair);
    }
  }
  finish();
  return entities.filter((entity) => entity.layout === "Model");
}

function xyDistance(left, right) {
  if ([left?.x, left?.y, right?.x, right?.y].some((value) => value == null)) return null;
  return Math.hypot(left.x - right.x, left.y - right.y);
}

function xyzDifference(left, right) {
  if (!left || !right) return { dx: null, dy: null, dz: null, horizontal: null, spatial: null };
  const dx = left.x == null || right.x == null ? null : left.x - right.x;
  const dy = left.y == null || right.y == null ? null : left.y - right.y;
  const dz = left.z == null || right.z == null ? null : left.z - right.z;
  return {
    dx: round(dx),
    dy: round(dy),
    dz: round(dz),
    horizontal: dx == null || dy == null ? null : round(Math.hypot(dx, dy)),
    spatial: dx == null || dy == null || dz == null ? null : round(Math.hypot(dx, dy, dz)),
  };
}

function coordinatesMatch(left, right, tolerance = COLLAR_TOLERANCE_METRES) {
  if (!left || !right) return false;
  const inclusiveTolerance = tolerance + 1e-9;
  return (
    [left.x, left.y, left.z, right.x, right.y, right.z].every((value) => value != null) &&
    Math.abs(left.x - right.x) <= inclusiveTolerance &&
    Math.abs(left.y - right.y) <= inclusiveTolerance &&
    Math.abs(left.z - right.z) <= inclusiveTolerance
  );
}

function severityRank(value) {
  return { Critical: 0, High: 1, Medium: 2, Low: 3, Pass: 4 }[value] ?? 5;
}

async function sha256(file) {
  return crypto
    .createHash("sha256")
    .update(await fs.readFile(file))
    .digest("hex")
    .toUpperCase();
}

const options = parseArgs(process.argv.slice(2));

const masterRows = rowObjects(await readSheet(options.master, options.masterSheet));
const masterByBore = new Map();
for (const row of masterRows) {
  const bore = normaliseBore(row["Hole ID"], options.site);
  if (!bore) continue;
  const record = {
    bore,
    row: row._row,
    x: number(row.Easting),
    y: number(row.Northing),
    z: number(row.RL),
    rawHoleId: clean(row["Hole ID"]),
  };
  if (!masterByBore.has(bore)) masterByBore.set(bore, []);
  masterByBore.get(bore).push(record);
}

const surveyRows = rowObjects(await readSheet(options.survey, "Final Pick Ups"));
const surveyByBore = new Map();
for (const row of surveyRows) {
  const siteBore = normaliseBore(row["Site ID"], options.site);
  const pickupBore = normaliseBore(row["Pickup ID"], options.site);
  const bore = options.site === "carborough" ? pickupBore ?? siteBore : siteBore ?? pickupBore;
  if (!bore) continue;
  if (
    options.site === "carborough" &&
    !pickupBore &&
    !clean(row["Pickup Date"]) &&
    [row["Pickup Easting"], row["Pickup Northing"], row["Pickup Surface RL"]]
      .every((value) => number(value) == null)
  ) continue;
  const record = {
    bore,
    row: row._row,
    requestDate: isoDate(row["Request Date"]),
    pickupDate: isoDate(row["Pickup Date"]),
    pickupDateRaw: row["Pickup Date"],
    surveyor: clean(row.Surveyor),
    pickupId: clean(row["Pickup ID"]),
    siteId: clean(row["Site ID"]),
    x: number(row["Pickup Easting"]),
    y: number(row["Pickup Northing"]),
    z: number(row["Pickup Surface RL"]),
    requestedX: number(row["Requested Easting"]),
    requestedY: number(row["Requested Northing"]),
    requestedZ: number(row["Requested Surface RL"]),
  };
  if (!surveyByBore.has(bore)) surveyByBore.set(bore, []);
  surveyByBore.get(bore).push(record);
}

function selectFinalSurvey(records) {
  return [...records].sort((left, right) => {
    const leftTime = excelDate(left.pickupDateRaw)?.getTime() ?? -Infinity;
    const rightTime = excelDate(right.pickupDateRaw)?.getTime() ?? -Infinity;
    return rightTime - leftTime || right.row - left.row;
  })[0];
}

const baseEntities = parseDxfEntities(await fs.readFile(options.baseDxf, "utf8"));
const basePoints = baseEntities.filter(
  (entity) =>
    entity.type === "POINT" &&
    entity.z != null &&
    !/roof\s*intercept|leichart roof/i.test(entity.layer),
);
const baseBoreTexts = baseEntities
  .filter((entity) => entity.type !== "POINT")
  .map((entity) => ({ ...entity, bore: normaliseBore(entity.text, options.site) }))
  .filter((entity) => entity.bore);

const collarRows = [];
for (const [bore, surveyRecords] of surveyByBore.entries()) {
  const survey = selectFinalSurvey(surveyRecords);
  const masters = masterByBore.get(bore) ?? [];
  const master =
    masters.length === 0
      ? null
      : [...masters].sort((left, right) => {
          const dl = xyDistance(left, survey) ?? Infinity;
          const dr = xyDistance(right, survey) ?? Infinity;
          return dl - dr || right.row - left.row;
        })[0];
  const reference = survey.x != null && survey.y != null ? survey : master;
  const sameBoreTexts = baseBoreTexts.filter((entity) => entity.bore === bore);
  const candidates = basePoints
    .map((point) => {
      const referenceDistance = xyDistance(point, reference) ?? Infinity;
      const textDistance = sameBoreTexts.length
        ? Math.min(...sameBoreTexts.map((text) => xyDistance(point, text) ?? Infinity))
        : Infinity;
      const sameLayer = sameBoreTexts.some((text) => text.layer === point.layer);
      const score =
        referenceDistance +
        (referenceDistance > 5 ? Math.min(textDistance, 50) * 0.1 : 0) -
        (sameLayer ? 0.05 : 0);
      return { point, referenceDistance, textDistance, sameLayer, score };
    })
    .sort((left, right) => left.score - right.score);
  const chosen = candidates[0];
  const cad = chosen && chosen.referenceDistance <= 30 ? chosen.point : null;

  const masterVsSurvey = xyzDifference(master, survey);
  const cadVsSurvey = xyzDifference(cad, survey);
  const masterVsCad = xyzDifference(master, cad);
  const issues = [];
  if (survey.x == null || survey.y == null || survey.z == null) {
    issues.push({ severity: "Critical", issue: "Final Pick Ups record has incomplete pickup XYZ." });
  }
  if (!survey.pickupId || !survey.surveyor) {
    issues.push({ severity: "High", issue: "Final pickup provenance is incomplete (Pickup ID or Surveyor missing)." });
  }
  if (!survey.pickupDate) {
    issues.push({ severity: "Medium", issue: "Final pickup date is blank or not a valid four-digit date." });
  }
  if (surveyRecords.length > 1) {
    issues.push({
      severity: "Low",
      issue: `${surveyRecords.length} Final Pick Ups rows exist; latest valid Pickup Date then last row was selected.`,
    });
  }
  if (!master) {
    issues.push({ severity: "Critical", issue: `Bore is missing from Master '${options.masterSheet}'.` });
  } else if (!coordinatesMatch(master, survey)) {
    issues.push({
      severity: "High",
      issue:
        `Master collar XYZ does not match the final pickup XYZ within ` +
        `±${COLLAR_TOLERANCE_METRES.toFixed(3)} m.`,
    });
  }
  if (masters.length > 1) {
    issues.push({ severity: "High", issue: `${masters.length} Master records share this normalised bore ID.` });
  }
  if (!cad) {
    issues.push({ severity: "Critical", issue: "No candidate CAD collar POINT was found within 30 m of the final pickup." });
  } else if (!coordinatesMatch(cad, survey)) {
    issues.push({
      severity: "High",
      issue:
        `Base-map collar POINT XYZ does not match the final pickup XYZ within ` +
        `±${COLLAR_TOLERANCE_METRES.toFixed(3)} m.`,
    });
  }
  if (cad && chosen.textDistance > 50 && sameBoreTexts.length > 0) {
    issues.push({ severity: "Medium", issue: "Selected collar POINT is more than 50 m from the matching CAD bore label." });
  }
  if (sameBoreTexts.length === 0) {
    issues.push({ severity: "Medium", issue: "No matching bore-ID text was found in the base-map export." });
  }

  issues.sort((left, right) => severityRank(left.severity) - severityRank(right.severity));
  collarRows.push({
    bore,
    status: issues.some((issue) => ["Critical", "High"].includes(issue.severity)) ? "FAIL" : "PASS",
    topSeverity: issues[0]?.severity ?? "Pass",
    issues,
    survey,
    surveyRecordCount: surveyRecords.length,
    master,
    masterRecordCount: masters.length,
    cad: cad
      ? {
          x: cad.x,
          y: cad.y,
          z: cad.z,
          layer: cad.layer,
          handle: cad.handle,
          referenceDistance: round(chosen.referenceDistance),
          matchingLabelDistance: round(chosen.textDistance),
        }
      : null,
    masterVsSurvey,
    cadVsSurvey,
    masterVsCad,
  });
}
collarRows.sort((left, right) => left.bore.localeCompare(right.bore, undefined, { numeric: true }));

const gasValues = await readSheet(options.gasRegister, "Surface");
const gasRows = gasValues.slice(6).map((row, index) => {
  const block134 = {
    density: "1.34",
    sampleValues: row.slice(3, 9).map(number),
    registerMax: number(row[9]),
    passFail: clean(row[10]),
    weightedAverage: number(row[11]),
  };
  const block135 = {
    density: "1.35",
    sampleValues: row.slice(12, 18).map(number),
    registerMax: number(row[18]),
    passFail: clean(row[19]),
    weightedAverage: number(row[20]),
  };
  const populatedBlocks = [block134, block135]
    .map((block) => ({
      ...block,
      calculatedMax: Math.max(...block.sampleValues.filter((value) => value != null)),
    }))
    .filter((block) => Number.isFinite(block.calculatedMax));
  const selectedBlock =
    options.site === "carborough"
      ? [block134, block135].find((block) => block.weightedAverage != null)
        ?? populatedBlocks.sort((left, right) => right.calculatedMax - left.calculatedMax)[0]
        ?? block134
      : block134;
  return {
    _row: index + 7,
    "Borehole number": row[0],
    "Date core taken": row[1],
    Location: row[2],
    density: selectedBlock.density,
    sampleValues: selectedBlock.sampleValues,
    registerMax: selectedBlock.registerMax,
    passFail: selectedBlock.passFail,
    weightedAverage: selectedBlock.weightedAverage,
  };
});
const registerByBore = new Map();
for (const row of gasRows) {
  const bore = normaliseBore(row["Borehole number"], options.site);
  if (!bore) continue;
  const sampleValues = row.sampleValues;
  const samples = sampleValues.filter((value) => value != null);
  const calculatedMax = samples.length ? Math.max(...samples) : null;
  const record = {
    bore,
    row: row._row,
    coreDate: isoDate(row["Date core taken"]),
    coreDateRaw: row["Date core taken"],
    location: clean(row.Location),
    samples,
    sampleValues,
    sampleCount: samples.length,
    calculatedMax,
    registerMax: row.registerMax,
    passFail: row.passFail,
    correctionDensity: row.density,
    weightedAverage: row.weightedAverage,
    expectedValue: options.site === "carborough" ? row.weightedAverage : calculatedMax,
  };
  if (!registerByBore.has(bore)) registerByBore.set(bore, []);
  registerByBore.get(bore).push(record);
}

const gasEntities = parseDxfEntities(await fs.readFile(options.gasDxf, "utf8"));
const gasResultLayers =
  options.site === "carborough"
    ? new Set([
        "Gas Results",
        "Core Passed Text",
        "Core Failed Text",
        "LHD Historic Gas Results",
        "UIS Gas Compliance Results",
        "VER Historic Gas Results",
      ])
    : new Set(["Gas Results"]);
const plottedValues = gasEntities
  .filter((entity) => entity.type !== "POINT" && gasResultLayers.has(entity.layer))
  .map((entity) => ({ ...entity, value: gasTextNumber(entity.text) }))
  .filter((entity) => entity.value != null);
const gasReferenceTexts = baseBoreTexts.filter((text) => registerByBore.has(text.bore));

const gasPlotAssignments = [];
for (const plotted of plottedValues) {
  const orderedLabels = gasReferenceTexts
    .map((text) => ({ text, distance: xyDistance(plotted, text) ?? Infinity }))
    .sort((left, right) => left.distance - right.distance);
  const nearest = orderedLabels[0];
  const second = orderedLabels.find((candidate) => candidate.text.bore !== nearest?.text.bore);
  gasPlotAssignments.push({
    ...plotted,
    bore: nearest && nearest.distance <= 60 ? nearest.text.bore : null,
    nearestLabelDistance: nearest ? round(nearest.distance) : null,
    secondLabelBore: second?.text.bore ?? null,
    secondLabelDistance: second ? round(second.distance) : null,
    mappingMargin:
      nearest && second ? round(second.distance - nearest.distance) : null,
  });
}

const gasAuditRows = [];
for (const [bore, records] of registerByBore.entries()) {
  const expectedValues = records
    .map((record) => record.expectedValue)
    .filter((value) => value != null);
  const expectedRegisterValue = expectedValues.length ? Math.max(...expectedValues) : null;
  const highestSampleValues = records
    .map((record) => record.calculatedMax)
    .filter((value) => value != null);
  const highestSampleValue = highestSampleValues.length ? Math.max(...highestSampleValues) : null;
  const selectedCandidates = Number.isFinite(expectedRegisterValue)
    ? records.filter((record) => record.expectedValue === expectedRegisterValue)
    : records;
  const selected =
    [...selectedCandidates]
      .sort((left, right) => {
        const leftTime = excelDate(left.coreDateRaw)?.getTime() ?? -Infinity;
        const rightTime = excelDate(right.coreDateRaw)?.getTime() ?? -Infinity;
        return rightTime - leftTime || right.row - left.row;
      })[0] ?? null;
  const plots = gasPlotAssignments.filter((plot) => plot.bore === bore);
  const plot =
    [...plots].sort(
      (left, right) =>
        (Number.isFinite(expectedRegisterValue)
          ? Math.abs(left.value - expectedRegisterValue) - Math.abs(right.value - expectedRegisterValue)
          : left.nearestLabelDistance - right.nearestLabelDistance) ||
        left.nearestLabelDistance - right.nearestLabelDistance,
    )[0] ?? null;
  const issues = [];
  for (const record of records) {
    if (record.calculatedMax != null && record.registerMax != null && Math.abs(record.calculatedMax - record.registerMax) > 0.005) {
      issues.push({
        severity: options.site === "carborough" ? "Medium" : "High",
        issue: `Register row ${record.row}: Maximum Sample Value ${record.registerMax} is not the highest Sample 1–6 value ${record.calculatedMax}.`,
      });
    }
    if (record.sampleCount < 3) {
      issues.push({
        severity: "Medium",
        issue: `Register row ${record.row}: only ${record.sampleCount} numeric gas samples (register rule requires at least 3).`,
      });
    }
  }
  if (!Number.isFinite(expectedRegisterValue)) {
    issues.push({
      severity: "Critical",
      issue:
        options.site === "carborough"
          ? "No numeric weighted average exists for this bore."
          : "No numeric gas sample exists for this bore.",
    });
  }
  if (!plot) {
    issues.push({ severity: "Critical", issue: "No configured gas-result value could be linked to this bore in the gas-results drawing." });
  } else if (
    Number.isFinite(expectedRegisterValue) &&
    Math.abs(plot.value - expectedRegisterValue) > 0.005
  ) {
    issues.push({
      severity: "High",
      issue:
        options.site === "carborough"
          ? `Plotted value ${plot.value} is not the register weighted average ${expectedRegisterValue}.`
          : `Plotted value ${plot.value} is not the highest register sample value ${expectedRegisterValue}.`,
    });
  }
  if (plots.length > 1) {
    issues.push({ severity: "Medium", issue: `${plots.length} configured gas-result values map to this bore.` });
  }
  if (plot && plot.mappingMargin != null && plot.mappingMargin < 2) {
    issues.push({
      severity: "Medium",
      issue: `Spatial link is ambiguous: nearest and second-nearest bore labels differ by only ${plot.mappingMargin} m.`,
    });
  }
  if (records.length > 1) {
    issues.push({
      severity: "Low",
      issue:
        `${records.length} register rows exist; the highest ` +
        `${options.site === "carborough" ? "weighted average" : "sample"} across all rows was used.`,
    });
  }
  issues.sort((left, right) => severityRank(left.severity) - severityRank(right.severity));
  gasAuditRows.push({
    bore,
    status: issues.some((issue) => ["Critical", "High"].includes(issue.severity)) ? "FAIL" : "PASS",
    topSeverity: issues[0]?.severity ?? "Pass",
    issues,
    registerRecordCount: records.length,
    selectedRegister: selected,
    expectedRegisterValue: Number.isFinite(expectedRegisterValue) ? round(expectedRegisterValue, 2) : null,
    expectedMetricLabel: options.site === "carborough" ? "Weighted average" : "Highest sample",
    highestRegisterValue: Number.isFinite(highestSampleValue) ? round(highestSampleValue, 2) : null,
    plot: plot
      ? {
          value: plot.value,
          text: plot.text,
          layer: plot.layer,
          handle: plot.handle,
          x: plot.x,
          y: plot.y,
          nearestLabelDistance: plot.nearestLabelDistance,
          secondLabelBore: plot.secondLabelBore,
          secondLabelDistance: plot.secondLabelDistance,
          mappingMargin: plot.mappingMargin,
        }
      : null,
    plotCount: plots.length,
  });
}
gasAuditRows.sort((left, right) => left.bore.localeCompare(right.bore, undefined, { numeric: true }));

const unassignedGasPlots = gasPlotAssignments.filter(
  (plot) => !plot.bore || !registerByBore.has(plot.bore),
);

const report = {
  generatedAt: new Date().toISOString(),
  site: options.site,
  siteName: options.site === "carborough" ? "Carborough Downs" : "Ironbark",
  masterSheet: options.masterSheet,
  gasResultLayers: [...gasResultLayers],
  inputs: {
    master: { path: path.resolve(options.master), sha256: await sha256(options.master) },
    survey: { path: path.resolve(options.survey), sha256: await sha256(options.survey) },
    gasRegister: { path: path.resolve(options.gasRegister), sha256: await sha256(options.gasRegister) },
    baseDxf: { path: path.resolve(options.baseDxf), sha256: await sha256(options.baseDxf) },
    gasDxf: { path: path.resolve(options.gasDxf), sha256: await sha256(options.gasDxf) },
  },
  rules: {
    grain: "One row per normalised bore ID.",
    finalSurvey:
      "Rows on Survey Request workbook sheet 'Final Pick Ups' are treated as final. Where duplicated, latest valid Pickup Date then last row is selected.",
    collarToleranceMetres: COLLAR_TOLERANCE_METRES,
    cadCollar:
      "Nearest non-roof-intercept POINT to final pickup, within 30 m; bore-label association is checked separately.",
    gasMetricLabel: options.site === "carborough" ? "Weighted average" : "Highest sample",
    gasHighest:
      options.site === "carborough"
        ? "Weighted Average from the 1.34 g/cc ARD block when populated, otherwise the 1.35 g/cc ARD block. Where duplicate bore rows exist, the highest weighted average is used."
        : "Highest numeric Sample 1–6 value across every Surface-register row for the bore.",
    gasCadMapping:
      `Numeric text on configured gas-result layers (${[...gasResultLayers].join(", ")}) is spatially linked to the nearest bore-ID text from the base-map export within 60 m.`,
  },
  sourceQuality: {
    masterRows: masterRows.length,
    masterBores: masterByBore.size,
    masterDuplicateBores: [...masterByBore].filter(([, rows]) => rows.length > 1).length,
    surveyRows: surveyRows.length,
    surveyBores: surveyByBore.size,
    surveyDuplicateBores: [...surveyByBore].filter(([, rows]) => rows.length > 1).length,
    surveyInvalidPickupDates: [...surveyByBore.values()]
      .flat()
      .filter((row) => !row.pickupDate).length,
    basePointsConsidered: basePoints.length,
    baseBoreLabels: baseBoreTexts.length,
    gasRegisterRows: [...registerByBore.values()].flat().length,
    gasRegisterBores: registerByBore.size,
    gasRegisterDuplicateBores: [...registerByBore].filter(([, rows]) => rows.length > 1).length,
    gasCadValues: plottedValues.length,
    gasCadUnassignedValues: unassignedGasPlots.length,
  },
  collar: {
    rowCount: collarRows.length,
    passed: collarRows.filter((row) => row.status === "PASS").length,
    failed: collarRows.filter((row) => row.status === "FAIL").length,
    rows: collarRows,
  },
  gas: {
    rowCount: gasAuditRows.length,
    passed: gasAuditRows.filter((row) => row.status === "PASS").length,
    failed: gasAuditRows.filter((row) => row.status === "FAIL").length,
    rows: gasAuditRows,
    unassignedPlots: unassignedGasPlots,
    plotAssignments: gasPlotAssignments,
  },
};

if (options.tailInputs) {
  if(options.site !== 'ironbark') throw new Error('Tail workbooks are configured only for Ironbark.');
  const descriptor=JSON.parse(await fs.readFile(options.tailInputs,'utf8'));
  report.tailWorkbookSet=descriptor.tailWorkbookSet;
  report.tails=await auditTails({workbooks:descriptor.workbooks,dxf:options.baseDxf,seam:descriptor.seam});
  for(const input of descriptor.workbooks)report.inputs[input.role]={path:path.resolve(input.path),sha256:await sha256(input.path)};
} else report.tails={supported:false,seam:null,reason:options.site==='carborough'?'Coal seam tail workbooks are not configured for Carborough Downs.':'Tail workbooks were not supplied for this audit.',rows:[],rowCount:0,workbookErrors:[],inputWorkbookCount:0};

await fs.mkdir(path.dirname(options.out), { recursive: true });
await fs.writeFile(options.out, JSON.stringify(report, null, 2), "utf8");
console.log(
  `Collars: ${report.collar.passed}/${report.collar.rowCount} passed. ` +
    `Gas: ${report.gas.passed}/${report.gas.rowCount} passed. ` +
    `Saved ${options.out}`,
);
