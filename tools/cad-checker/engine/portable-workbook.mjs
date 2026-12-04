// Small report-formatting adapter over the redistributable ExcelJS bundle.
import fs from 'node:fs/promises';
import ExcelJS from '../runtime/exceljs.cjs';

export function scalar(value, date1904 = false) {
  if (value == null) return null;
  if (value instanceof Date) return value.getTime() / 86400000 + (date1904 ? 24107 : 25569);
  if (typeof value !== 'object') return value;
  if ('formula' in value || 'sharedFormula' in value) return scalar(value.result, date1904);
  if (value.richText) return value.richText.map(run => run.text).join('');
  if (value.error) return value.error;
  if ('text' in value) return value.text;
  throw new Error('Unsupported spreadsheet cell: ' + JSON.stringify(value));
}

export async function loadWorkbook(file) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await fs.readFile(file));
  return workbook;
}

export async function readSheet(file, name) {
  const workbook = await loadWorkbook(file);
  const sheet = workbook.getWorksheet(name);
  if (!sheet) throw new Error(`Missing sheet '${name}' in ${file}`);
  return Array.from({length: sheet.rowCount}, (_, r) =>
    Array.from({length: sheet.columnCount}, (_, c) => {
      const cell = sheet.getCell(r + 1, c + 1);
      // ExcelJS's formula value getter omits falsy cached results, including 0.
      return scalar(cell.type === ExcelJS.ValueType.Formula ? cell.model.result : cell.value, workbook.properties.date1904);
    }));
}

function bounds(address) {
  const parts = address.split(':').map(part => {
    const match = /^([A-Z]+)(\d+)$/.exec(part);
    if (!match) throw new Error('Invalid range: ' + address);
    return [Number(match[2]), [...match[1]].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0)];
  });
  return [...parts[0], ...(parts[1] || parts[0])];
}

const color = value => ({argb: 'FF' + value.replace('#', '')});
function style(spec) {
  const result = {};
  if (spec.fill) result.fill = {type: 'pattern', pattern: 'solid', fgColor: color(spec.fill)};
  if (spec.font) result.font = {...spec.font, ...(spec.font.color ? {color: color(spec.font.color)} : {})};
  if (spec.numberFormat) result.numFmt = spec.numberFormat;
  result.alignment = {};
  if (spec.wrapText !== undefined) result.alignment.wrapText = spec.wrapText;
  if (spec.verticalAlignment) result.alignment.vertical = spec.verticalAlignment === 'center' ? 'middle' : spec.verticalAlignment;
  if (spec.horizontalAlignment) result.alignment.horizontal = spec.horizontalAlignment;
  return result;
}

class Range {
  constructor(sheet, address) {
    this.sheet = sheet;
    this.address = address;
    [this.r1, this.c1, this.r2, this.c2] = bounds(address);
    this.conditionalFormats = {add: (type, spec) => {
      const rule = {type: type === 'custom' ? 'expression' : 'containsText', style: style(spec.format)};
      if (type === 'custom') rule.formulae = [spec.formula.replace(/^=/, '')];
      else { rule.operator = 'containsText'; rule.text = spec.text; }
      sheet.addConditionalFormatting({ref: address, rules: [rule]});
    }};
  }
  set values(rows) {
    rows.forEach((row, ri) => row.forEach((value, ci) => {this.sheet.getCell(this.r1 + ri, this.c1 + ci).value = value ?? null;}));
  }
  get values() {
    return Array.from({length: this.r2 - this.r1 + 1}, (_, r) => Array.from({length: this.c2 - this.c1 + 1}, (_, c) => this.sheet.getCell(this.r1 + r, this.c1 + c).value));
  }
  merge() { this.sheet.mergeCells(this.address); }
  get format() { return new Proxy({}, {set: (_, key, value) => {this.format = {[key]: value}; return true;}}); }
  set format(spec) {
    if (spec.columnWidth) for (let c = this.c1; c <= this.c2; c++) this.sheet.getColumn(c).width = spec.columnWidth;
    if (spec.rowHeight) for (let r = this.r1; r <= this.r2; r++) this.sheet.getRow(r).height = spec.rowHeight;
    const converted = style(spec);
    for (let r = this.r1; r <= this.r2; r++) for (let c = this.c1; c <= this.c2; c++) {
      const cell = this.sheet.getCell(r, c);
      for (const [key, value] of Object.entries(converted)) cell[key] = typeof value === 'object' ? {...cell[key], ...value} : value;
    }
  }
}

class Sheet {
  constructor(sheet) {
    this.sheet = sheet;
    this.freezePanes = {freezeRows: rows => {sheet.views = [{...sheet.views[0], state: 'frozen', ySplit: rows}];}};
    this.tables = {add: (address, headers, name) => {
      const range = this.getRange(address);
      const values = range.values;
      sheet.addTable({name, ref: address.split(':')[0], headerRow: headers,
        columns: values[0].map(value => ({name: String(value), filterButton: true})), rows: values.slice(1),
        style: {theme: 'TableStyleMedium2', showRowStripes: true}});
    }};
  }
  set showGridLines(value) {this.sheet.views = [{...this.sheet.views[0], showGridLines: value}];}
  getRange(address) {return new Range(this.sheet, address);}
}

export class Workbook {
  static create() {return new Workbook();}
  constructor() {
    this.native = new ExcelJS.Workbook();
    this.worksheets = {add: name => new Sheet(this.native.addWorksheet(name))};
  }
  async save(file) {
    await fs.writeFile(file, Buffer.from(await this.native.xlsx.writeBuffer()));
    await fs.writeFile(file + '.expected.json', JSON.stringify(snapshot(this.native)));
  }
}

export function snapshot(workbook) {
  return workbook.worksheets.map(sheet => ({name: sheet.name,
    values: Array.from({length: sheet.rowCount}, (_, r) => Array.from({length: sheet.columnCount}, (_, c) => scalar(sheet.getCell(r + 1, c + 1).value, workbook.properties.date1904))),
    tables: Object.keys(sheet.tables).sort(),
    merges: [...sheet.model.merges].sort()
  }));
}
