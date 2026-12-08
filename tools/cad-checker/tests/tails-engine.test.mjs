import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {promisify} from 'node:util';
import {execFile} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import ExcelJS from '../runtime/exceljs.cjs';
import {expectedFromValues,normalizeTailBore,parseTailDxf,compareTails,auditTails,TAIL_FIELDS,isRoofInterceptLayer} from '../engine/audit_bore_tails.mjs';
const exec=promisify(execFile);
const headers=['Hole','Seam','From_Depth','To_Depth','True_From_Elevation','True_Easting_From_Depth','True_Northing_From_Depth'];
const values=(bore='IB600CR')=>[headers,[bore,'LHD',100.123,102.5,250.1234,620000.1234,7590000.4567],[bore,'LHD',102.5,103.756,247.7464,620000,7590001]];
const source=(bore='IB600CR')=>({...expectedFromValues(values(bore)),sourceRole:'tailWorkbook001',sourceRoles:['tailWorkbook001'],sourceFile:'tail.xlsx'});
const entity=(type,layer,x,y,z,text,handle='A')=>['0',type,'5',handle,'8',layer,'10',x,'20',y,...(z===undefined?[]:['30',z]),...(text===undefined?[]:['1',text])].join('\n')+'\n';
const wrap=content=>'0\nSECTION\n2\nENTITIES\n'+content+'0\nENDSEC\n0\nEOF\n';
const fixtureDxf=(bore='IB600CR')=>wrap(entity('TEXT','Bore IDs',620000,7590000,0,bore,'B')+entity('TEXT','Leichhardt Roof (RL)',620001,7590000,0,'250.12','R')+entity('TEXT','Leichhardt Overburden',620001,7590001,0,'100.12','D')+entity('TEXT','Seam Thickness',620000,7590001,0,'3.63','T')+entity('POINT','Borehole Leichhardt Roof Intercept',620000.1234,7590000.4567,250.1234,undefined,'P'));

test('original six LHD comparisons preserve suffixes and 2/3 decimal precision',()=>{
  assert.equal(normalizeTailBore(' IB-600CR '),'IB600CR');assert.equal(normalizeTailBore('IB600C'),'IB600C');assert.equal(normalizeTailBore('not IB600C'),null);
  const expected=source();assert.equal(expected.expected.thickness,3.63);assert.equal(expected.expected.seamRoofDepth,100.12);assert.equal(expected.expected.roofInterceptZ,250.123);
  const row=compareTails([expected],parseTailDxf(fixtureDxf()))[0];assert.equal(row.status,'PASS');assert.deepEqual(row.checks.map(c=>c.field),TAIL_FIELDS.map(f=>f.field));assert.equal(row.checks.length,6);
  const wrong=parseTailDxf(fixtureDxf());wrong.find(e=>e.handle==='P').z+=0.002;
  assert.equal(compareTails([expected],wrong)[0].checks.find(c=>c.field==='roofInterceptZ').status,'FAIL');
});
test('blank values, mixed IDs, overlapping intervals and absent seams never become zero or pass',()=>{
  const blank=values();blank[1][4]=null;assert.match(expectedFromValues(blank).error,/blank or invalid/);
  const mixed=values();mixed[2][0]='IB600C';assert.match(expectedFromValues(mixed).error,/More than one/);
  const overlap=values();overlap[2][2]=101;assert.match(expectedFromValues(overlap).error,/overlap/);
  const missing=values();missing[1][1]=missing[2][1]='OTHER';assert.match(expectedFromValues(missing).error,/No LHD/);
  const row=compareTails([{...source(),...expectedFromValues(blank)}],parseTailDxf(fixtureDxf()))[0];assert.equal(row.status,'REVIEW');assert.ok(row.checks.every(c=>c.status==='REVIEW'));
});
test('duplicate anchors, tied points and shared entities require review',()=>{
  let entities=parseTailDxf(fixtureDxf());entities.push({...entities.find(e=>e.handle==='B'),index:99,handle:'B2'});
  assert.equal(compareTails([source()],entities)[0].status,'REVIEW');
  entities=parseTailDxf(fixtureDxf());entities.push({...entities.find(e=>e.handle==='P'),index:99,handle:'P2'});
  assert.equal(compareTails([source()],entities)[0].status,'REVIEW');
  entities=parseTailDxf(fixtureDxf());entities.push({...entities.find(e=>e.handle==='B'),index:99,handle:'B2',text:'IB601C'});
  const rows=compareTails([source(),source('IB601C')],entities);assert.ok(rows.every(r=>r.status==='REVIEW'));assert.ok(rows.every(r=>r.checks.some(c=>/same CAD entity/.test(c.issue))));
});
test('absent coordinate groups remain invalid and paper-space entities are excluded',()=>{
  const contents=entity('POINT','Borehole Leichhardt Roof Intercept',620000.1234,7590000.4567,undefined,undefined,'P');
  const point=parseTailDxf(wrap(contents))[0];assert.equal(point.z,null);
  assert.equal(parseTailDxf(wrap(contents+'67\n1\n')).length,0);
});
test('verified roof-intercept layer spellings and New prefix are included without broadening to unrelated POINTs',()=>{
  for(const layer of ['Borehole Leichhardt Roof Intercept','New Borehole Leichardt Roof Intercept','Borehole Leichardt Roof Intercept','New Borehole Leichhardt Roof Intercept','  new  borehole LEICHARDT roof   intercept  ']){
    assert.equal(isRoofInterceptLayer(layer),true);
    const drawing=fixtureDxf().replace('Borehole Leichhardt Roof Intercept',layer);
    assert.equal(compareTails([source()],parseTailDxf(drawing))[0].status,'PASS');
  }
  for(const layer of ['Borehole Collars','Borehole Vermont Roof Intercept','Borehole Leichardt Roof Intercept old copy','Not Borehole Leichhardt Roof Intercept'])assert.equal(isRoofInterceptLayer(layer),false);
});
test('IB600C regression links the New Leichardt POINT instead of falsely reporting a missing point',()=>{
  const rowsource=source('IB600C'),entities=parseTailDxf(fixtureDxf('IB600C'));
  const point=entities.find(e=>e.type==='POINT');point.layer='New Borehole Leichardt Roof Intercept';point.x=rowsource.expected.roofInterceptX+0.084;
  const checks=compareTails([rowsource],entities)[0].checks.filter(c=>c.field.startsWith('roofIntercept'));
  assert.ok(checks.every(c=>c.cadHandle==='P'&&c.cadLayer===point.layer&&c.cad!==null));
  assert.equal(checks[0].status,'FAIL');assert.ok(checks.every(c=>!c.issue.includes('No roof intersection POINT')));
});
test('uninserted BLOCKS definitions cannot supply a missing roof-intercept POINT',()=>{
  const hiddenPoint=entity('POINT','New Borehole Leichardt Roof Intercept',620000.1234,7590000.4567,250.1234,undefined,'BLOCK_POINT');
  const drawing='0\nSECTION\n2\nBLOCKS\n0\nBLOCK\n2\nUnused block\n'+hiddenPoint+'0\nENDBLK\n0\nENDSEC\n'+wrap('');
  assert.equal(parseTailDxf(drawing).length,0);
  const row=compareTails([source()],parseTailDxf(drawing))[0];
  assert.ok(row.checks.filter(c=>c.field.startsWith('roofIntercept')).every(c=>c.status==='FAIL'&&c.cadHandle===null));
});
test('portable XLSX reader exposes duplicate workbooks and blank template without fake bores',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'drillops-tails-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const workbooks=[];
  for(const [i,data] of [values(),values(),[headers]].entries()){const book=new ExcelJS.Workbook();book.addWorksheet('Data').addRows(data);const file=path.join(root,`tail${i}.xlsx`);await fs.writeFile(file,Buffer.from(await book.xlsx.writeBuffer()));workbooks.push({role:`tailWorkbook00${i+1}`,path:file});}
  const dxf=path.join(root,'base.dxf');await fs.writeFile(dxf,fixtureDxf());const result=await auditTails({workbooks,dxf});
  assert.equal(result.inputWorkbookCount,3);assert.equal(result.rows.length,1);assert.equal(result.rows[0].status,'REVIEW');assert.equal(result.rows[0].sourceRoles.length,2);assert.equal(result.workbookErrors.length,3);assert.ok(result.workbookErrors.some(e=>!e.bore));
  const empty=await auditTails({workbooks:[],dxf});assert.equal(empty.rows.length,0);assert.equal(empty.workbookErrors.length,1);
});
