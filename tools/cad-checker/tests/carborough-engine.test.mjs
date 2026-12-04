import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import ExcelJS from '../runtime/exceljs.cjs';
const exec = promisify(execFile);
const entity = (type, layer, x, y, z, text) => ['0', type, '8', layer, '10', x, '20', y, ...(z === undefined ? [] : ['30', z]), ...(text === undefined ? [] : ['1', text])].join('\n') + '\n';
const dxf = contents => '0\nSECTION\n2\nENTITIES\n' + contents + '0\nENDSEC\n0\nEOF\n';
async function workbook(file, sheetName, rows) {const book=new ExcelJS.Workbook();book.addWorksheet(sheetName).addRows(rows);await fs.writeFile(file,Buffer.from(await book.xlsx.writeBuffer()));}

test('Carborough keeps C/R/STK distinct, respects explicit pickup links, excludes pending pads and uses weighted averages', async t => {
  const temp=await fs.mkdtemp(path.join(os.tmpdir(),'drillops-cd-engine-'));t.after(()=>fs.rm(temp,{recursive:true,force:true}));
  const ids=['CD1700','CD1700C','CD1700R','CD1700STK'];
  const master=path.join(temp,'master.xlsx'),survey=path.join(temp,'survey.xlsx'),gas=path.join(temp,'gas.xlsx'),baseDxf=path.join(temp,'base.dxf'),gasDxf=path.join(temp,'gas.dxf'),out=path.join(temp,'audit.json');
  await workbook(master,'CDJV All Holes Final',[['Hole ID','Easting','Northing','RL'],...ids.map((id,i)=>[id,100+i*20,200,50])]);
  const surveyHeaders=['Site ID','Pickup ID','Pickup Date','Surveyor','Pickup Easting','Pickup Northing','Pickup Surface RL'];
  await workbook(survey,'Final Pick Ups',[surveyHeaders,...ids.map((id,i)=>[`CD-26-00${i+1}`,id,46000,'TEST',100+i*20,200,50]),['CD-26-999',null,null,null,null,null,null]]);
  const gasRows=Array.from({length:6},()=>[]);
  const first=Array(21).fill(null);first[0]='CD1700C';first[3]=1;first[4]=2;first[5]=3;first[9]=3;first[11]=2.25;first[12]=4;first[13]=5;first[14]=6;first[18]=6;first[20]=5.25;
  const second=Array(21).fill(null);second[0]='CD1700R';second[12]=2;second[13]=3;second[14]=4;second[18]=4;second[20]=2.75;
  gasRows.push(first,second);await workbook(gas,'Surface',gasRows);
  await fs.writeFile(baseDxf,dxf(ids.map((id,i)=>entity('POINT','Collars',100+i*20,200,50)+entity('TEXT','Bore ID',100+i*20,200,0,id)).join('')));
  await fs.writeFile(gasDxf,dxf(entity('TEXT','Gas Results',120,200,0,'2.25')+entity('TEXT','Core Passed Text',140,200,0,'2.75')));
  await exec(process.execPath,[fileURLToPath(new URL('../engine/audit_combined.mjs',import.meta.url)),'--site','carborough','--master',master,'--survey',survey,'--gas-register',gas,'--base-dxf',baseDxf,'--gas-dxf',gasDxf,'--out',out],{windowsHide:true,timeout:30000});
  const audit=JSON.parse(await fs.readFile(out,'utf8'));
  assert.equal(audit.site,'carborough');assert.equal(audit.masterSheet,'CDJV All Holes Final');assert.equal(audit.collar.rowCount,4);
  assert.deepEqual(audit.collar.rows.map(row=>row.bore).sort(),ids.sort());assert.ok(audit.collar.rows.every(row=>row.status==='PASS'));
  assert.equal(audit.gas.rows.find(row=>row.bore==='CD1700C').expectedRegisterValue,2.25);
  assert.equal(audit.gas.rows.find(row=>row.bore==='CD1700R').expectedRegisterValue,2.75);
  assert.ok(audit.gas.rows.every(row=>row.status==='PASS'));
});
