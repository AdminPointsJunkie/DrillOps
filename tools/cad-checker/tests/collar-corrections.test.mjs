import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from '../runtime/exceljs.cjs';
import {PROFILES} from '../profiles.mjs';
import {sha256} from '../runner.mjs';
import {correctionCommand,exactBore} from '../engine/collar-corrections.mjs';
import {readSheet} from '../engine/portable-workbook.mjs';
import {readCadSnapshot,collarPoint,verifyCadPatch,correctionLisp,stageCadCorrection} from '../engine/cad-collar-patch.mjs';
const entity=(type,handle,x,y,z,text)=>['0',type,'5',handle,'8','Collars','10',x,'20',y,'30',z,...(text?['1',text]:[])].join('\n')+'\n';
const drawing=(x=100.5)=>'0\nSECTION\n2\nENTITIES\n'+entity('POINT','A10',x,200.5,50.5)+entity('TEXT','B10',101,201,0,'IB600C')+'0\nENDSEC\n0\nEOF\n';
async function workbook(file,name,rows){const book=new ExcelJS.Workbook();book.addWorksheet(name).addRows(rows);await fs.writeFile(file,Buffer.from(await book.xlsx.writeBuffer()));}
async function fixture(t,settings={}){
  const temp=await fs.mkdtemp(path.join(os.tmpdir(),'drillops-correction-'));t.after(async()=>{assert.equal(path.dirname(temp),os.tmpdir());assert.ok(path.basename(temp).startsWith('drillops-correction-'));await fs.rm(temp,{recursive:true,force:true});});
  const root=path.join(temp,'sources'),runPath=path.join(temp,'run'),copies=path.join(runPath,'source-copies');await fs.mkdir(copies,{recursive:true});await fs.mkdir(path.join(root,PROFILES.ironbark.tails.folder),{recursive:true});
  const files={};for(const [role,relative] of Object.entries(PROFILES.ironbark.sources)){files[role]=path.join(root,relative);await fs.mkdir(path.dirname(files[role]),{recursive:true});}
  const masterRows=[['Hole ID','Easting','Northing','RL','Datum'],['IB600C',settings.formula?{formula:'50+50',result:100}:100,200,50,'AMG84']];if(settings.duplicateMaster)masterRows.push(['IB600C',99,199,49,'AMG84']);
  await workbook(files.master,'All Holes Final',masterRows);
  const surveyRows=[['Site ID','Pickup ID','Pickup Date','Pickup Easting','Pickup Northing','Pickup Surface RL','Datum'],['IB600C',settings.conflict?'IB600CR':'IB600C',45000,101,201,51,settings.datumConflict?'GDA2020':'AMG84']];
  if(settings.historicalSurvey||settings.tiedSurvey)surveyRows.push(['IB600C','IB600C',settings.tiedSurvey?45000:44000,88,188,48,'AMG84']);
  await workbook(files.survey,'Final Pick Ups',surveyRows);await fs.writeFile(files.gasRegister,'unused register fixture');await fs.writeFile(files.baseDwg,'original drawing bytes');await fs.writeFile(files.gasDwg,'unused drawing bytes');
  const inputs=[],auditInputs={};
  for(const [role,source] of Object.entries(files)){const copy=path.join(copies,path.basename(source));await fs.copyFile(source,copy);const hash=await sha256(source);inputs.push({role,path:source,sha256:hash,copy_path:copy,copy_sha256:hash});if(['master','survey','gasRegister'].includes(role))auditInputs[role]={path:copy,sha256:hash};}
  for(const role of ['baseDwg','gasDwg']){const input=inputs.find(i=>i.role===role),dxf=input.copy_path.replace(/\.dwg$/i,'.dxf');await fs.writeFile(dxf,role==='baseDwg'?drawing():'0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n');input.dxf_path=dxf;input.dxf_sha256=await sha256(dxf);auditInputs[role==='baseDwg'?'baseDxf':'gasDxf']={path:dxf,sha256:input.dxf_sha256};}
  const row={bore:'IB600C',status:'FAIL',masterRecordCount:settings.duplicateMaster?2:1,surveyRecordCount:surveyRows.length-1,master:{row:2,rawHoleId:'IB600C',x:100,y:200,z:50},survey:{row:2,siteId:'IB600C',pickupId:settings.conflict?'IB600CR':'IB600C',x:101,y:201,z:51},cad:{handle:'A10',layer:'Collars',x:100.5,y:200.5,z:50.5}};
  const audit={site:'ironbark',inputs:auditInputs,collar:{rows:[row]},gas:{rows:[]}},metadata={runId:'fixture_run',site:'ironbark'},verification={allCellsVerified:true,tablesAndMergesVerified:true,formulaErrors:[]};
  const manifest={format:'drillops-cad-audit/v1',completed:true,profile:'ironbark',site:'ironbark',run_id:'fixture_run',inputs,files:{},tail_workbook_set:{path:path.join(root,PROFILES.ironbark.tails.folder),files:[]}};
  for(const [key,name,value] of [['audit','combined-audit.json',audit],['metadata','run-metadata.json',metadata],['verification','verification.json',verification]]){const file=path.join(runPath,name);await fs.writeFile(file,JSON.stringify(value));manifest.files[key]={name,sha256:await sha256(file)};}
  await fs.writeFile(path.join(runPath,'manifest.json'),JSON.stringify(manifest));
  const autoCadPath=path.join(temp,'accoreconsole.exe'),helperPath=path.join(temp,'native.exe');await fs.writeFile(autoCadPath,'fixture');await fs.writeFile(helperPath,'fixture native');
  const config={profile:'ironbark',sourceRoot:root,autoCadPath},request={profile:'ironbark',runPath},options={stateRoot:path.join(temp,'state'),helperPath,native:async(command,payload)=>{if(command==='--check-correction-locks')return {ok:true};if(command==='--commit-collar-files'){for(const g of payload.guards)assert.equal(await sha256(g.sourcePath),g.sha256);for(const f of payload.files){await fs.copyFile(f.sourcePath,f.backupPath);await fs.copyFile(f.stagedPath,f.sourcePath);}await fs.writeFile(payload.journalPath,JSON.stringify({state:'committed',files:payload.files})+'\n');return {ok:true,state:'committed',journalPath:payload.journalPath};}throw new Error('Unexpected helper');}};
  return {temp,root,runPath,files,config,request,options,manifest,audit};
}
test('list requires fresh profile-bound evidence and keeps exact borehole suffixes',async t=>{
  const f=await fixture(t),result=await correctionCommand(f.config,{...f.request,action:'list'},f.options);
  assert.equal(result.rows.length,1);assert.equal(result.rows[0].sources.master.ready,true);assert.equal(result.rows[0].sources.cad.ready,true);
  assert.equal(exactBore('IB600CR','ironbark'),'IB600CR');assert.notEqual(exactBore('IB600C','ironbark'),exactBore('IB600CR','ironbark'));
  await assert.rejects(correctionCommand(f.config,{...f.request,action:'list',profile:'carborough'},f.options),/different site/);
  await fs.appendFile(f.files.survey,'changed');await assert.rejects(correctionCommand(f.config,{...f.request,action:'list'},f.options),/source file has changed/);
});
test('preview chooses no authority automatically, binds exact changes and does not write originals',async t=>{
  const f=await fixture(t),before=await sha256(f.files.master);
  await assert.rejects(correctionCommand(f.config,{...f.request,action:'preview',selection:{bore:'IB600C',targets:['master']}},f.options),/Choose one source/);
  const preview=await correctionCommand(f.config,{...f.request,action:'preview',selection:{bore:'IB600C',source:'survey',targets:['master']}},f.options);
  assert.equal(preview.can_apply,true);assert.match(preview.token,/^[A-F0-9]{64}$/);assert.deepEqual(preview.changes.map(c=>[c.cell,c.before,c.after]),[['B2',100,101],['C2',200,201],['D2',50,51]]);assert.equal(await sha256(f.files.master),before);
  await fs.appendFile(f.files.master,'changed');await assert.rejects(correctionCommand(f.config,{...f.request,action:'apply',token:preview.token},f.options),/source file has changed/);
});
test('duplicate masters, tied surveys, conflicting IDs, formula authority and CRS conflicts cannot produce an unsafe preview',async t=>{
  for(const setting of ['duplicateMaster','tiedSurvey','conflict','formula','datumConflict']){
    const f=await fixture(t,{[setting]:true}),selection={bore:'IB600C',source:setting==='formula'?'master':'survey',targets:[setting==='formula'?'survey':'master']};
    const preview=await correctionCommand(f.config,{...f.request,action:'preview',selection},f.options);assert.equal(preview.can_apply,false,setting);assert.ok(preview.blocked.length,setting);
  }
});
test('apply updates only the reviewed row, preserves older pickups, keeps backups and refuses preview reuse',async t=>{
  const f=await fixture(t,{historicalSurvey:true}),before=await sha256(f.files.survey),preview=await correctionCommand(f.config,{...f.request,action:'preview',selection:{bore:'IB600C',source:'master',targets:['survey']}},f.options);
  assert.equal(preview.can_apply,true);const result=await correctionCommand(f.config,{...f.request,action:'apply',token:preview.token},f.options);assert.equal(result.rerun_required,true);assert.equal(await sha256(result.backups[0]),before);
  const rows=await readSheet(f.files.survey,'Final Pick Ups');assert.deepEqual(rows[1].slice(3,6),[100,200,50]);assert.deepEqual(rows[2].slice(3,6),[88,188,48]);assert.equal(result.proofs[0].untouchedPartsVerified,true);
  await assert.rejects(correctionCommand(f.config,{...f.request,action:'apply',token:preview.token},f.options),/source file has changed|already been used/);
});
test('tampered preview content, arbitrary source paths and open source files are rejected',async t=>{
  const f=await fixture(t),preview=await correctionCommand(f.config,{...f.request,action:'preview',selection:{bore:'IB600C',source:'survey',targets:['master']}},f.options),saved=path.join(f.options.stateRoot,'previews',preview.token+'.json');
  const data=JSON.parse(await fs.readFile(saved,'utf8'));data.changes[0].after=999;await fs.writeFile(saved,JSON.stringify(data));await assert.rejects(correctionCommand(f.config,{...f.request,action:'apply',token:preview.token},f.options),/preview changed/);
  await assert.rejects(correctionCommand(f.config,{...f.request,action:'list',sourceRoot:'C:/other'},f.options),/Invalid correction request/);
  await fs.writeFile(path.join(path.dirname(f.files.master),'~$'+path.basename(f.files.master)),'Excel lock');await assert.rejects(correctionCommand(f.config,{...f.request,action:'preview',selection:{bore:'IB600C',source:'survey',targets:['master']}},f.options),/Close the open source/);
});
test('incomplete or truncated transaction journals block list, preview and apply across audit runs',async t=>{
  const f=await fixture(t),workspace=path.join(f.options.stateRoot,'transactions','prior_run');await fs.mkdir(workspace,{recursive:true});const journal=path.join(workspace,'commit-journal.jsonl');
  await fs.writeFile(journal,JSON.stringify({state:'writing',files:[{sourcePath:f.files.master,backupPath:'backup'}]})+'\n{"state":"comm');
  for(const action of ['list','preview'])await assert.rejects(correctionCommand(f.config,{...f.request,action,selection:{bore:'IB600C',source:'survey',targets:['master']}},f.options),error=>error.code==='RECOVERY_REQUIRED'&&error.receipt_path===journal);
  await fs.writeFile(journal,JSON.stringify({state:'rolled_back',files:[{sourcePath:f.files.master}]})+'\n');assert.equal((await correctionCommand(f.config,{...f.request,action:'list'},f.options)).ok,true);
});
test('native failed receipt preserves verified rollback state and crash recovery path',async t=>{
  const f=await fixture(t),preview=await correctionCommand(f.config,{...f.request,action:'preview',selection:{bore:'IB600C',source:'survey',targets:['master']}},f.options);
  f.options.native=async(command,payload)=>command==='--check-correction-locks'?{ok:true}:{ok:false,state:'rolled_back',journalPath:payload.journalPath,message:'Test failure; originals restored.'};
  const error=await correctionCommand(f.config,{...f.request,action:'apply',token:preview.token},f.options).then(()=>assert.fail('Expected native rollback refusal'),e=>e);assert.equal(error.nativeState,'rolled_back');const receipt=JSON.parse(await fs.readFile(error.receipt_path,'utf8'));assert.equal(receipt.state,'rolled_back');
});
test('CAD verification changes only selected POINT XYZ and rejects other entities, blocks and layers',()=>{
  const before=drawing(),change={handle:'A10',layer:'Collars',before:[100.5,200.5,50.5],after:[102,200.5,50.5]};assert.equal(verifyCadPatch(before,drawing(102),[change]).selectedPointsVerified,true);
  assert.throws(()=>verifyCadPatch(before,drawing(102).replace('IB600C','IB600CR'),[change]),/outside/);
  assert.throws(()=>correctionLisp([{...change,handle:'A10") (evil)'}]),/Invalid CAD/);
  const prefix=flag=>'0\nSECTION\n2\nTABLES\n0\nLAYER\n2\nCollars\n70\n'+flag+'\n0\nENDSEC\n';assert.throws(()=>verifyCadPatch(prefix(0)+before,prefix(4)+drawing(102),[change]),/outside/);
  assert.equal(readCadSnapshot(before).entities.filter(e=>e.type==='POINT').length,1);
});

test('padded DXF paper-space flags and paper layout names cannot identify correction POINTs',()=>{
  for(const flag of ['67\n     1\n','410\nLayout1\n']){
    const dxf=drawing().replace('8\nCollars\n',flag+'8\nCollars\n');
    const point=readCadSnapshot(dxf).entities.find(e=>e.type==='POINT');
    assert.equal(point.model,false);assert.equal(collarPoint(point),false);
    assert.throws(()=>verifyCadPatch(dxf,dxf,[{handle:'A10',layer:'Collars',before:[100.5,200.5,50.5],after:[100.5,200.5,50.5]}]),/model-space/);
  }
});

test('verified CAD companions retain original filenames and changed companions block before CAD starts',async t=>{
  const f=await fixture(t),folder=path.join(f.temp,'cad-stage');await fs.mkdir(folder);
  const inputDwg=path.join(f.temp,'baseline.dwg'),inputDxf=path.join(f.temp,'baseline.dxf'),outputDwg=path.join(folder,'original basemap.dwg');await fs.writeFile(inputDwg,'original');await fs.writeFile(inputDxf,drawing());
  const companion=path.join(f.temp,'gas reference.dwg');await fs.writeFile(companion,'verified gas reference');const hash=await sha256(companion),change={handle:'A10',layer:'Collars',before:[100.5,200.5,50.5],after:[102,200.5,50.5]};let calls=0;
  const executor=async()=>{calls++;assert.equal(await sha256(path.join(folder,'gas reference.dwg')),hash);if(calls===1){await fs.writeFile(outputDwg,'saved correction');await fs.writeFile(outputDwg+'.completed','DRILLOPS_COLLAR_PATCH_OK\n');await fs.writeFile(outputDwg.replace('.dwg','.verified.dxf'),drawing(102));}else await fs.writeFile(outputDwg.replace('.dwg','.reopened.dxf'),drawing(102));return {log:''};};
  const result=await stageCadCorrection({inputDwg,inputDxf,outputDwg,changes:[change],autoCadPath:f.config.autoCadPath,companions:[{path:companion,sha256:hash}]},{executor});assert.equal(result.companionsVerified,1);
  await fs.appendFile(companion,'changed');await assert.rejects(stageCadCorrection({inputDwg,inputDxf,outputDwg:path.join(folder,'other.dwg'),changes:[change],autoCadPath:f.config.autoCadPath,companions:[{path:companion,sha256:hash}]},{executor}),/companion changed/);assert.equal(calls,2);
});
test('staged CAD correction reopens saved drawing and does not confuse echoed LISP markers with the result',async t=>{
  const f=await fixture(t),inputDwg=path.join(f.temp,'local-input.dwg'),inputDxf=path.join(f.temp,'local-input.dxf'),outputDwg=path.join(f.temp,'local-output.dwg');await fs.writeFile(inputDwg,'original');await fs.writeFile(inputDxf,drawing());let calls=0;
  const change={handle:'A10',layer:'Collars',before:[100.5,200.5,50.5],after:[102,200.5,50.5]};
  const proof=await stageCadCorrection({inputDwg,inputDxf,outputDwg,changes:[change],autoCadPath:f.config.autoCadPath},{executor:async()=>{calls++;if(calls===1){await fs.writeFile(outputDwg,'saved correction');await fs.writeFile(outputDwg+'.completed','DRILLOPS_COLLAR_PATCH_OK\n');await fs.writeFile(outputDwg.replace('.dwg','.verified.dxf'),drawing(102));}else await fs.writeFile(outputDwg.replace('.dwg','.reopened.dxf'),drawing(102));return {log:'Echo: DRILLOPS_COLLAR_PATCH_REJECTED; actual succeeded'};}});
  assert.equal(calls,2);assert.equal(proof.persistedDrawingVerified,true);assert.equal(await fs.readFile(inputDwg,'utf8'),'original');
});

test('native exit-1 log receipts retain rollback and recovery state instead of losing the worker result',async t=>{
  for(const state of ['rolled_back','recovery_required']){
    const f=await fixture(t),before=await sha256(f.files.master);
    const preview=await correctionCommand(f.config,{...f.request,action:'preview',selection:{bore:'IB600C',source:'survey',targets:['master']}},f.options);
    delete f.options.native;
    f.options.executor=async(_exe,args,options)=>{
      if(args[0]==='--check-correction-locks')return {log:JSON.stringify({ok:true})};
      assert.equal(args[0],'--commit-collar-files');const payload=JSON.parse(await fs.readFile(args[1],'utf8'));
      await fs.writeFile(options.logPath,JSON.stringify({ok:false,state,journalPath:payload.journalPath,message:'Controlled native failure.'})+'\n');
      throw new Error('Native worker exited with code 1');
    };
    const error=await correctionCommand(f.config,{...f.request,action:'apply',token:preview.token},f.options).then(()=>assert.fail('Expected native failure'),e=>e);
    assert.equal(error.nativeState,state);assert.equal(error.code,state==='recovery_required'?'RECOVERY_REQUIRED':'BLOCKED');
    const receipt=JSON.parse(await fs.readFile(error.receipt_path,'utf8'));assert.equal(receipt.state,state);assert.equal(receipt.message,'Controlled native failure.');
    assert.equal(await sha256(f.files.master),before);
  }
});

test('an interrupted prior transaction blocks APPLY before consuming the preview or touching sources',async t=>{
  const f=await fixture(t),before=await sha256(f.files.master);
  const preview=await correctionCommand(f.config,{...f.request,action:'preview',selection:{bore:'IB600C',source:'survey',targets:['master']}},f.options);
  const workspace=path.join(f.options.stateRoot,'transactions','interrupted_other_run');await fs.mkdir(workspace,{recursive:true});
  const journal=path.join(workspace,'commit-journal.jsonl');await fs.writeFile(journal,JSON.stringify({state:'writing',files:[{sourcePath:f.files.master,backupPath:'retained-backup'}]})+'\n{"state":"comm');
  await assert.rejects(correctionCommand(f.config,{...f.request,action:'apply',token:preview.token},f.options),error=>error.code==='RECOVERY_REQUIRED'&&error.receipt_path===journal);
  assert.equal(await sha256(f.files.master),before);
  await assert.rejects(fs.access(path.join(f.options.stateRoot,'previews',preview.token+'.used.json')),error=>error.code==='ENOENT');
});

test('saved CAD reopen rejects stale persisted XYZ and unrelated drawing edits',async t=>{
  for(const reopenedText of [drawing(),drawing(102).replace('IB600C','IB600CR')]){
    const f=await fixture(t),inputDwg=path.join(f.temp,'local-input.dwg'),inputDxf=path.join(f.temp,'local-input.dxf'),outputDwg=path.join(f.temp,'local-output.dwg');
    await fs.writeFile(inputDwg,'original');await fs.writeFile(inputDxf,drawing());let calls=0;
    const change={handle:'A10',layer:'Collars',before:[100.5,200.5,50.5],after:[102,200.5,50.5]};
    await assert.rejects(stageCadCorrection({inputDwg,inputDxf,outputDwg,changes:[change],autoCadPath:f.config.autoCadPath},{executor:async()=>{
      calls++;if(calls===1){await fs.writeFile(outputDwg,'saved correction');await fs.writeFile(outputDwg+'.completed','DRILLOPS_COLLAR_PATCH_OK\n');await fs.writeFile(outputDwg.replace('.dwg','.verified.dxf'),drawing(102));}
      else await fs.writeFile(outputDwg.replace('.dwg','.reopened.dxf'),reopenedText);
      return {log:'The first in-memory edit appeared successful'};
    }}),/coordinates did not match|outside the selected/);
    assert.equal(calls,2);assert.equal(await fs.readFile(inputDwg,'utf8'),'original');
  }
});

test('a changed native worker invalidates a reviewed preview before source changes',async t=>{
  const f=await fixture(t),before=await sha256(f.files.master);
  const preview=await correctionCommand(f.config,{...f.request,action:'preview',selection:{bore:'IB600C',source:'survey',targets:['master']}},f.options);
  await fs.appendFile(f.options.helperPath,' updated binary');
  await assert.rejects(correctionCommand(f.config,{...f.request,action:'apply',token:preview.token},f.options),error=>error.code==='STALE'&&/checker changed/.test(error.message));
  assert.equal(await sha256(f.files.master),before);
});

test('Carborough CAD and legacy master remain sources while unsafe write targets are blocked before preview',async t=>{
  const f=await fixture(t),profile=PROFILES.carborough,root=path.join(f.temp,'cd-sources'),runPath=path.join(f.temp,'cd-run'),copies=path.join(runPath,'source-copies');await fs.mkdir(copies,{recursive:true});
  const inputs=[],auditInputs={};
  for(const [role,relative] of Object.entries(profile.sources)){
    const source=path.join(root,relative),copy=path.join(copies,path.basename(source));await fs.mkdir(path.dirname(source),{recursive:true});
    if(role==='master')await workbook(source,profile.masterSheet,[['Hole ID','Easting','Northing','RL','Datum'],['CD600C',100,200,50,'AMG84']]);
    else if(role==='survey')await workbook(source,'Final Pick Ups',[['Site ID','Pickup ID','Pickup Date','Pickup Easting','Pickup Northing','Pickup Surface RL','Datum'],['CD-26-001','CD600C',45000,101,201,51,'AMG84']]);
    else await fs.copyFile(f.files[role],source);
    await fs.copyFile(source,copy);const hash=await sha256(source),input={role,path:source,sha256:hash,copy_path:copy,copy_sha256:hash};inputs.push(input);
    if(role==='master'){input.analysis_input_path=path.join(copies,'Master Borehole Spreadsheet.audit.xlsx');await fs.copyFile(copy,input.analysis_input_path);input.analysis_input_sha256=hash;auditInputs.master={path:input.analysis_input_path,sha256:hash};}
    else if(role==='survey'||role==='gasRegister')auditInputs[role]={path:copy,sha256:hash};
    else {input.dxf_path=copy.replace(/\.dwg$/i,'.dxf');await fs.writeFile(input.dxf_path,drawing().replaceAll('IB600C','CD600C'));input.dxf_sha256=await sha256(input.dxf_path);auditInputs[role==='baseDwg'?'baseDxf':'gasDxf']={path:input.dxf_path,sha256:input.dxf_sha256};}
  }
  const audit={...f.audit,site:'carborough',inputs:auditInputs,collar:{rows:[{...f.audit.collar.rows[0],bore:'CD600C',master:{...f.audit.collar.rows[0].master,rawHoleId:'CD600C'},survey:{...f.audit.collar.rows[0].survey,siteId:'CD-26-001',pickupId:'CD600C'}}]}},manifest={...f.manifest,profile:'carborough',site:'carborough',inputs,files:{}};delete manifest.tail_workbook_set;
  for(const [key,name,value] of [['audit','combined-audit.json',audit],['metadata','run-metadata.json',{runId:manifest.run_id,site:'carborough'}],['verification','verification.json',{allCellsVerified:true,tablesAndMergesVerified:true,formulaErrors:[]}]]){await fs.writeFile(path.join(runPath,name),JSON.stringify(value));manifest.files[key]={name,sha256:await sha256(path.join(runPath,name))};}await fs.writeFile(path.join(runPath,'manifest.json'),JSON.stringify(manifest));
  const config={...f.config,profile:'carborough',sourceRoot:root},request={profile:'carborough',runPath},list=await correctionCommand(config,{...request,action:'list'},f.options),row=list.rows[0];
  assert.equal(row.sources.master.ready,true);assert.equal(row.sources.cad.ready,true);assert.equal(row.targets.master.writable,false);assert.equal(row.targets.cad.writable,false);assert.equal(row.targets.survey.writable,true);assert.match(row.targets.cad.reason,/preservation is not verified/);
  const blocked=await correctionCommand(config,{...request,action:'preview',selection:{bore:'CD600C',source:'master',targets:['cad']}},f.options);assert.equal(blocked.can_apply,false);assert.equal(blocked.token,null);assert.match(blocked.blocked[0],/preservation is not verified/);
  const supported=await correctionCommand(config,{...request,action:'preview',selection:{bore:'CD600C',source:'cad',targets:['survey']}},f.options);assert.equal(supported.can_apply,true);
});
