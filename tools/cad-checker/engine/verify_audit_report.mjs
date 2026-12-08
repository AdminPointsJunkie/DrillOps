import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {loadWorkbook, snapshot} from './portable-workbook.mjs';

const [input, previewDirectory, outputJson] = process.argv.slice(2);
if (!input || !previewDirectory || !outputJson) throw new Error('Usage: verify_audit_report.mjs report.xlsx preview-dir verification.json');
const workbook = await loadWorkbook(input);
const actual = snapshot(workbook);
const expected = JSON.parse(await fs.readFile(input + '.expected.json', 'utf8'));
assert.deepEqual(actual, expected, 'Reopened workbook must preserve every cell, table and merged range');
assert.deepEqual(actual.map(s => s.name), ['Summary', 'Collar Exceptions', 'Collar All', 'Gas Exceptions', 'Gas All', 'Tail Exceptions', 'Tail All', 'Tail Details', 'Tail Inputs', 'Source Quality', 'Audit Basis']);
for (const sheet of actual) for (const row of sheet.values) for (const value of row) {
  if (typeof value === 'string' && /^#(REF!|DIV\/0!|VALUE!|NAME\?|N\/A|NUM!|NULL!|SPILL!|CALC!)$/.test(value)) throw new Error(`Spreadsheet error in ${sheet.name}: ${value}`);
}
// Portable HTML previews require no private rendering library or Excel install.
const escape = value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
await fs.mkdir(previewDirectory, {recursive: true});
for (const sheet of actual) {
  const html = '<!doctype html><meta charset="utf-8"><title>' + escape(sheet.name) + '</title><style>body{font:14px Arial}table{border-collapse:collapse}td{border:1px solid #d3ded7;padding:7px;white-space:pre-wrap;min-width:90px;max-width:500px}tr:first-child{background:#315d49;color:white;font-weight:bold}tr:nth-child(even){background:#f2f6f3}</style><h1>' + escape(sheet.name) + '</h1><p>Data preview, first 35 rows. Open the XLSX for full Excel formatting and filters.</p><table>' + sheet.values.slice(0,35).map(row => '<tr>' + row.map(value => '<td>' + escape(value) + '</td>').join('') + '</tr>').join('') + '</table>';
  await fs.writeFile(path.join(previewDirectory, sheet.name.toLowerCase().replaceAll(' ', '-') + '.html'), html);
}
await fs.writeFile(outputJson, JSON.stringify({workbook: path.resolve(input), allCellsVerified: true, tablesAndMergesVerified: true, formulaErrors: [], sheets: actual.map(s => ({name:s.name, rows:s.values.length})), previewFormat:'html'}, null, 2));
console.log(`Verified all cells, tables and merged ranges in ${actual.length} sheets after XLSX export.`);
