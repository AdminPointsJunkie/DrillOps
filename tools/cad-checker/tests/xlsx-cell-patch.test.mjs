import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {deflateRawSync,inflateRawSync} from 'node:zlib';
import crypto from 'node:crypto';
import ExcelJS from '../runtime/exceljs.cjs';
import {inspectXlsxCells,patchXlsxCells} from '../engine/xlsx-cell-patch.mjs';

function crc(data){let n=0xFFFFFFFF;for(const b of data){n^=b;for(let i=0;i<8;i++)n=n&1?(n>>>1)^0xEDB88320:n>>>1;}return(n^0xFFFFFFFF)>>>0;}
function zip(parts,descriptor=false){
  const local=[],central=[];let offset=0;
  for(const [name,text] of Object.entries(parts)){
    const content=Buffer.from(text),compressed=deflateRawSync(content),filename=Buffer.from(name),head=Buffer.alloc(30),entry=Buffer.alloc(46),sum=crc(content);
    head.writeUInt32LE(0x04034b50);head.writeUInt16LE(20,4);head.writeUInt16LE(descriptor?8:0,6);head.writeUInt16LE(8,8);
    if(!descriptor){head.writeUInt32LE(sum,14);head.writeUInt32LE(compressed.length,18);head.writeUInt32LE(content.length,22);}
    head.writeUInt16LE(filename.length,26);
    const trailer=Buffer.alloc(descriptor?16:0);
    if(descriptor){trailer.writeUInt32LE(0x08074b50);trailer.writeUInt32LE(sum,4);trailer.writeUInt32LE(compressed.length,8);trailer.writeUInt32LE(content.length,12);}
    entry.writeUInt32LE(0x02014b50);entry.writeUInt16LE(20,4);entry.writeUInt16LE(20,6);entry.writeUInt16LE(descriptor?8:0,8);entry.writeUInt16LE(8,10);
    entry.writeUInt32LE(sum,16);entry.writeUInt32LE(compressed.length,20);entry.writeUInt32LE(content.length,24);entry.writeUInt16LE(filename.length,28);entry.writeUInt32LE(offset,42);
    const data=Buffer.concat([head,filename,compressed,trailer]);local.push(data);central.push(Buffer.concat([entry,filename]));offset+=data.length;
  }
  const dir=Buffer.concat(central),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(central.length,8);end.writeUInt16LE(central.length,10);end.writeUInt32LE(dir.length,12);end.writeUInt32LE(offset,16);
  return Buffer.concat([...local,dir,end]);
}
function members(buffer){
  let p=buffer.readUInt32LE(buffer.length-6);const out={};
  while(buffer.readUInt32LE(p)===0x02014b50){
    const count=buffer.readUInt32LE(p+20),nameLen=buffer.readUInt16LE(p+28),extra=buffer.readUInt16LE(p+30),comment=buffer.readUInt16LE(p+32),start=buffer.readUInt32LE(p+42),name=buffer.subarray(p+46,p+46+nameLen).toString();
    const data=start+30+buffer.readUInt16LE(start+26)+buffer.readUInt16LE(start+28),packed=buffer.subarray(data,data+count);
    out[name]={packed,xml:inflateRawSync(packed).toString()};p+=46+nameLen+extra+comment;
  }return out;
}
const sheet='<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="15"/><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Hole ID</t></is></c></row><row r="2" ht="21" customHeight="1"><c r="A2" t="inlineStr"><is><t>IB600C</t></is></c><c r="D2" s="1"><v>620000.123456</v></c><c r="E2" s="1"><v>7590000.654321</v></c><c r="F2" s="1"><v>321.125</v></c><c r="O2"><f>D2-E2</f><v>-6970000.530865</v></c></row></sheetData><pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/></worksheet>';
function parts(text=sheet){
  return {
    '[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
    '_rels/.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml':'<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="All Holes Final" sheetId="1" r:id="rId1"/></sheets><calcPr calcId="124519" fullCalcOnLoad="1"/></workbook>',
    'xl/_rels/workbook.xml.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
    'xl/styles.xml':'<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="0.000"/></numFmts><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>',
    'xl/worksheets/sheet1.xml':text,
    'xl/custom-preserved.bin':'Opaque extension, drawing, link and formatting payload must remain byte-identical.',
  };
}
async function fixture(t,text=sheet,options={}){
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'drillops-cell-patch-'));
  t.after(async()=>{if(!path.resolve(root).startsWith(path.resolve(os.tmpdir())+path.sep)||!path.basename(root).startsWith('drillops-cell-patch-'))throw Error('Unsafe test cleanup path');await fs.rm(root,{recursive:true,force:true});});
  const input=path.join(root,'source.xlsx'),output=path.join(root,'staged.xlsx'),data=zip(options.parts||parts(text),options.descriptor);
  await fs.writeFile(input,data);return {root,input,output,data};
}
const change={cell:'D2',before:620000.123456,after:620010.987654321};
const request=changes=>({sheet:'All Holes Final',changes});

test('changes only selected numeric values, preserves precision, formats, formulas and opaque ZIP parts',async t=>{
  const f=await fixture(t),before=await inspectXlsxCells(f.input,{sheet:'All Holes Final',cells:['A2','D2','E2','F2','O2']});
  assert.equal(before.cells.A2.value,'IB600C');assert.equal(before.cells.O2.formula,true);assert.equal(before.cells.D2.style,'1');
  const receipt=await patchXlsxCells(f.input,f.output,{...request([change,{cell:'F2',before:321.125,after:0}]),inputSha256:before.inputSha256});
  assert.ok(receipt.untouchedPartsVerified&&receipt.outsideTargetXmlVerified&&receipt.requiresRecalculation);assert.equal(receipt.calculation.fullCalcOnLoad,'1');
  assert.deepEqual(await fs.readFile(f.input),f.data);
  const updated=await fs.readFile(f.output),oldParts=members(f.data),newParts=members(updated);
  for(const name of Object.keys(oldParts))if(!['xl/worksheets/sheet1.xml','xl/workbook.xml'].includes(name))assert.deepEqual(newParts[name].packed,oldParts[name].packed,name);
  assert.equal(newParts['xl/workbook.xml'].xml,oldParts['xl/workbook.xml'].xml.replace('fullCalcOnLoad="1"/>','fullCalcOnLoad="1" forceFullCalc="1"/>'));
  assert.deepEqual(receipt.permittedRelatedParts,['xl/workbook.xml']);assert.ok(receipt.calculationSettingsVerified&&receipt.recalculationRequired&&receipt.recalculateOnNextExcelOpen);
  assert.equal(newParts['xl/worksheets/sheet1.xml'].xml,sheet.replace('<v>620000.123456</v>','<v>620010.987654321</v>').replace('<v>321.125</v>','<v>0</v>'));
  const book=new ExcelJS.Workbook();await book.xlsx.load(updated);const ws=book.getWorksheet('All Holes Final');
  assert.equal(ws.getCell('D2').value,change.after);assert.equal(ws.getCell('F2').value,0);assert.equal(ws.getCell('D2').numFmt,'0.000');assert.equal(ws.getRow(2).height,21);assert.equal(ws.getCell('O2').value.formula,'D2-E2');
  assert.equal(receipt.outputSha256,crypto.createHash('sha256').update(updated).digest('hex').toUpperCase());
});
test('ZIP data descriptors survive in untouched members and patched output reopens',async t=>{
  const f=await fixture(t,sheet,{descriptor:true});await patchXlsxCells(f.input,f.output,request([change]));
  const values=await inspectXlsxCells(f.output,{sheet:'All Holes Final',cells:['D2','O2']});assert.equal(values.cells.D2.value,change.after);assert.ok(values.cells.O2.formula);
  const old=members(f.data),next=members(await fs.readFile(f.output));for(const name of Object.keys(old))if(!['xl/worksheets/sheet1.xml','xl/workbook.xml'].includes(name))assert.deepEqual(next[name].packed,old[name].packed);
});
test('drift in a selected value or whole-file fingerprint prevents staging',async t=>{
  const f=await fixture(t);
  await assert.rejects(patchXlsxCells(f.input,f.output,request([{...change,before:123}])),/changed after/);
  await assert.rejects(patchXlsxCells(f.input,f.output,{...request([change]),inputSha256:'0'.repeat(64)}),/changed after/);
  await assert.rejects(fs.access(f.output));assert.deepEqual(await fs.readFile(f.input),f.data);
});
for(const [name,text,pattern] of [
  ['formula',sheet.replace('<c r="D2" s="1"><v>','<c r="D2" s="1"><f>F2+1</f><v>'),/formula/],
  ['array formula spill',sheet.replace('<f>D2-E2</f>','<f t="array" ref="D2:O2">D2-E2</f>'),/formula/],
  ['merged cell',sheet.replace('<pageMargins','<mergeCells count="1"><mergeCell ref="D2:E2"/></mergeCells><pageMargins'),/merged/],
  ['protected worksheet',sheet.replace('<pageMargins','<sheetProtection sheet="1"/><pageMargins'),/protected/],
  ['duplicate cell identity',sheet.replace('</row></sheetData>','<c r="D2"><v>8</v></c></row></sheetData>'),/duplicate cell/],
  ['text coordinate',sheet.replace('<c r="D2" s="1"><v>620000.123456</v></c>','<c r="D2" t="inlineStr"><is><t>620000.123456</t></is></c>'),/not a numeric/],
]){
  test('blocks '+name+' without touching input',async t=>{const f=await fixture(t,text);await assert.rejects(patchXlsxCells(f.input,f.output,request([change])),pattern);await assert.rejects(fs.access(f.output));assert.deepEqual(await fs.readFile(f.input),f.data);});
}
test('wrong worksheet, missing cell, duplicate edits, nonfinite and nonnumeric replacements are rejected',async t=>{
  const f=await fixture(t);
  await assert.rejects(patchXlsxCells(f.input,f.output,{sheet:'Other Site',changes:[change]}),/worksheet is missing/);
  await assert.rejects(patchXlsxCells(f.input,f.output,request([{cell:'K200',before:null,after:1}])),/does not exist/);
  await assert.rejects(patchXlsxCells(f.input,f.output,request([change,change])),/distinct/);
  for(const after of [NaN,Infinity,'123',true,null])await assert.rejects(patchXlsxCells(f.input,f.output,request([{...change,after}])),/finite numbers/);
  await assert.rejects(fs.access(f.output));assert.deepEqual(await fs.readFile(f.input),f.data);
});
test('source replacement and overwriting an existing output are prohibited',async t=>{
  const f=await fixture(t);await assert.rejects(patchXlsxCells(f.input,f.input,request([change])),/never written over/);
  const prior=Buffer.from('Existing user file');await fs.writeFile(f.output,prior);
  await assert.rejects(patchXlsxCells(f.input,f.output,request([change])),{code:'EEXIST'});assert.deepEqual(await fs.readFile(f.output),prior);assert.deepEqual(await fs.readFile(f.input),f.data);
});
test('explicit blank numeric cells can be filled without deleting style attributes',async t=>{
  const text=sheet.replace('<c r="D2" s="1"><v>620000.123456</v></c>','<c r="D2" s="1"/>'),f=await fixture(t,text);
  await patchXlsxCells(f.input,f.output,request([{cell:'D2',before:null,after:-123.456}]));
  const info=await inspectXlsxCells(f.output,{sheet:'All Holes Final',cells:['D2']});assert.equal(info.cells.D2.value,-123.456);assert.equal(info.cells.D2.style,'1');
});
test('protected workbook, external or traversing sheet relationships and signatures are rejected',async t=>{
  const variants=[
    p=>p['xl/workbook.xml']=p['xl/workbook.xml'].replace('<sheets>','<workbookProtection lockStructure="1"/><sheets>'),
    p=>p['xl/_rels/workbook.xml.rels']=p['xl/_rels/workbook.xml.rels'].replace('Target="worksheets/sheet1.xml"','TargetMode="External" Target="https://example.test/sheet.xml"'),
    p=>p['xl/_rels/workbook.xml.rels']=p['xl/_rels/workbook.xml.rels'].replace('Target="worksheets/sheet1.xml"','Target="../worksheets/sheet1.xml"'),
    p=>p['_xmlsignatures/sig1.xml']='<Signature>signed</Signature>',
  ];
  for(const mutate of variants){const p=parts();mutate(p);const f=await fixture(t,sheet,{parts:p});await assert.rejects(patchXlsxCells(f.input,f.output,request([change])));await assert.rejects(fs.access(f.output));assert.deepEqual(await fs.readFile(f.input),f.data);}
});
test('malformed ZIP checksum fails closed',async t=>{
  const f=await fixture(t),broken=Buffer.from(f.data),name=Buffer.from('xl/worksheets/sheet1.xml');
  let index=broken.indexOf(name);index+=name.length;broken[index]^=255;await fs.writeFile(f.input,broken);
  await assert.rejects(patchXlsxCells(f.input,f.output,request([change])));await assert.rejects(fs.access(f.output));assert.deepEqual(await fs.readFile(f.input),broken);
});
test('recalculation flags preserve manual mode, cached formulas and all other calculation settings',async t=>{
  const p=parts();p['xl/workbook.xml']=p['xl/workbook.xml'].replace('<calcPr calcId="124519" fullCalcOnLoad="1"/>',"<calcPr calcId='124519' calcMode='manual' fullCalcOnLoad='0' forceFullCalc='0' iterate='1' iterateCount='20'/>");
  const f=await fixture(t,sheet,{parts:p}),receipt=await patchXlsxCells(f.input,f.output,request([change])),next=members(await fs.readFile(f.output));
  assert.equal(next['xl/workbook.xml'].xml,p['xl/workbook.xml'].replace("fullCalcOnLoad='0'","fullCalcOnLoad='1'").replace("forceFullCalc='0'","forceFullCalc='1'"));
  assert.equal(receipt.calculation.calcMode,'manual');assert.equal(receipt.calculation.iterateCount,'20');
  assert.ok(next['xl/worksheets/sheet1.xml'].xml.includes('<f>D2-E2</f><v>-6970000.530865</v>'));
});
test('missing calculation settings are inserted in schema order and formula-free workbooks stay unchanged',async t=>{
  const p=parts();p['xl/workbook.xml']=p['xl/workbook.xml'].replace('<calcPr calcId="124519" fullCalcOnLoad="1"/>','<extLst><ext uri="retained"/></extLst>');
  const f=await fixture(t,sheet,{parts:p});await patchXlsxCells(f.input,f.output,request([change]));
  assert.equal(members(await fs.readFile(f.output))['xl/workbook.xml'].xml,p['xl/workbook.xml'].replace('<extLst>','<calcPr fullCalcOnLoad="1" forceFullCalc="1"/><extLst>'));
  const g=await fixture(t,sheet.replace('<f>D2-E2</f>','')),receipt=await patchXlsxCells(g.input,g.output,request([change]));
  assert.equal(receipt.recalculateOnNextExcelOpen,false);assert.deepEqual(receipt.permittedRelatedParts,[]);
  assert.deepEqual(members(await fs.readFile(g.output))['xl/workbook.xml'].packed,members(g.data)['xl/workbook.xml'].packed);
});
