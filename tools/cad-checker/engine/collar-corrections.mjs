import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {APP_DIR,localDataRoot,readBundle,resolveSourceRoot,sha256,execute} from '../runner.mjs';
import {getProfile} from '../profiles.mjs';
import {loadWorkbook,scalar} from './portable-workbook.mjs';
import {inspectXlsxCells,patchXlsxCells} from './xlsx-cell-patch.mjs';
import {readCadSnapshot,collarPoint,stageCadCorrection} from './cad-collar-patch.mjs';

const ROLES=['master','survey','cad'];
const ROLE_INPUT={master:'master',survey:'survey',cad:'baseDwg'};
const AXES=['x','y','z'],FIELDS=['Easting','Northing','RL'];
const samePath=(a,b)=>typeof a==='string'&&typeof b==='string'&&path.resolve(a).toLowerCase()===path.resolve(b).toLowerCase();
const hashObject=value=>crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex').toUpperCase();
const numeric=value=>typeof value==='number'&&Number.isFinite(value)?value:typeof value==='string'&&value.trim()&&/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value.trim().replaceAll(',',''))&&Number.isFinite(Number(value.trim().replaceAll(',','')))?Number(value.trim().replaceAll(',','')):null;
const xyz=record=>AXES.map(axis=>record?.[axis]??null);
const sameXYZ=(a,b)=>a.every((v,i)=>v===b[i]||(Number.isFinite(v)&&Number.isFinite(b[i])&&Math.abs(v-b[i])<=1e-7));
const clone=value=>JSON.parse(JSON.stringify(value));
const stateRoot=options=>options.stateRoot||path.join(localDataRoot(),'corrections');
const helperPath=options=>options.helperPath||path.join(APP_DIR,'DrillOps CAD QAQC.exe');
export class CorrectionError extends Error {constructor(message,code='BLOCKED',details={}){super(message);this.code=code;Object.assign(this,details);}}
const fail=(message,code='BLOCKED',details)=>{throw new CorrectionError(message,code,details);};
function absolute(value,label){if(typeof value!=='string'||!path.isAbsolute(value)||/[\r\n\0"]/.test(value))fail(`${label} must be a safe absolute path.`,'INVALID_REQUEST');return path.resolve(value);}
function inside(value,root){const relative=path.relative(root,value);if(relative==='..'||relative.startsWith('..'+path.sep)||path.isAbsolute(relative))fail('A correction path is outside its verified workspace.','INVALID_REQUEST');return value;}
async function noLinks(file){let next=path.resolve(file);while(next!==path.dirname(next)){try{if((await fs.lstat(next)).isSymbolicLink())fail('Correction paths cannot use symbolic links or junctions.');}catch(error){if(error.code!=='ENOENT')throw error;}next=path.dirname(next);}}
async function readJson(file,limit=16*1024*1024){const text=await fs.readFile(file,'utf8');if(text.length>limit)fail('Correction evidence is too large.');return JSON.parse(text.replace(/^\uFEFF/,''));}
async function writeJson(file,value,exclusive=false){await fs.writeFile(file,JSON.stringify(value,null,2),{encoding:'utf8',flag:exclusive?'wx':'w'});}
function columnName(index){let n=index+1,s='';while(n){n--;s=String.fromCharCode(65+n%26)+s;n=Math.floor(n/26);}return s;}
function cellValue(cell,book){return scalar(cell.type===6?cell.model.result:cell.value,book.properties.date1904);}
export function exactBore(value,site){
  const t=String(value??'').trim().toUpperCase().replace(/\s+/g,'');
  if(site==='ironbark'){
    if(/^IB-\d{2}-\d{3}[A-Z]{0,3}$/.test(t))return t;
    if(/^IB-?\d{3,5}[A-Z]{0,3}$/.test(t))return t.replace(/^IB-/,'IB');
    if(/^IB-?[A-Z]{1,3}-?\d{1,4}[A-Z]{0,2}$/.test(t))return t;
  } else {
    if(/^CD-\d{2}-[A-Z0-9-]+$/.test(t))return t;
    if(/^(CD|AN|BC|DV|GR|GF|SV|WT)-?\d{1,5}[A-Z0-9-]{0,5}$/.test(t))return t.replace(/^(CD|AN|BC|DV|GR|GF|SV|WT)-(?=\d)/,'$1');
  }return null;
}
function surveyIdentity(siteId,pickupId,site){
  const a=exactBore(siteId,site),b=exactBore(pickupId,site);
  const planning=v=>/^(IB|CD)-\d{2}-/.test(v||'');
  const conflict=a&&b&&a!==b&&!(planning(a)&&!planning(b));
  return {bore:site==='carborough'?b||a:a||b,conflict:!!conflict,siteId:a,pickupId:b};
}
function excelDate(value){if(typeof value==='number'&&Number.isFinite(value))return value;const m=String(value??'').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);if(!m)return null;const date=new Date(Date.UTC(+m[3],+m[2]-1,+m[1]));return date.getUTCFullYear()===+m[3]&&date.getUTCMonth()===+m[2]-1&&date.getUTCDate()===+m[1]?date.getTime()/86400000+25569:null;}
function headerMap(sheet,book,required){const names=[];for(let c=1;c<=sheet.columnCount;c++)names.push(String(cellValue(sheet.getCell(1,c),book)??'').trim());const map={};for(const h of required){const found=names.flatMap((v,i)=>v===h?[i]:[]);if(found.length!==1)fail(`Missing or duplicate '${h}' column on '${sheet.name}'.`);map[h]=found[0];}return {map,names};}
function metadataFor(record,names,values){const metadata={};for(const [key,aliases] of Object.entries({datum:['Datum','Coordinate Datum','Horizontal Datum'],zone:['Zone','Grid Zone'],height:['Height Datum','Vertical Datum','Height Reference']})){const found=names.flatMap((n,i)=>aliases.some(a=>a.toLowerCase()===n.toLowerCase())?[i]:[]);if(found.length===1&&String(values[found[0]]??'').trim())metadata[key]=String(values[found[0]]).trim().toUpperCase();}return metadata;}
async function workbookContext(file,sheetName,role,site){
  const book=await loadWorkbook(file),sheet=book.getWorksheet(sheetName);if(!sheet)fail(`Worksheet '${sheetName}' is missing.`);
  const required=role==='master'?['Hole ID','Easting','Northing','RL']:['Site ID','Pickup ID','Pickup Date','Pickup Easting','Pickup Northing','Pickup Surface RL'];
  const {map,names}=headerMap(sheet,book,required),coordHeaders=role==='master'?['Easting','Northing','RL']:['Pickup Easting','Pickup Northing','Pickup Surface RL'];
  const records=[];
  for(let row=2;row<=sheet.rowCount;row++){
    const values=names.map((_,i)=>cellValue(sheet.getCell(row,i+1),book));
    const identity=role==='master'?{bore:exactBore(values[map['Hole ID']],site),conflict:false}:surveyIdentity(values[map['Site ID']],values[map['Pickup ID']],site);
    if(!identity.bore)continue;
    const coords=coordHeaders.map(h=>numeric(values[map[h]]));
    records.push({...identity,row,xyz:coords,rawId:role==='master'?String(values[map['Hole ID']]??'').trim():null,siteIdRaw:role==='survey'?String(values[map['Site ID']]??'').trim():null,pickupIdRaw:role==='survey'?String(values[map['Pickup ID']]??'').trim():null,date:role==='survey'?excelDate(values[map['Pickup Date']]):null,cells:coordHeaders.map(h=>columnName(map[h])+row),formulas:coordHeaders.map(h=>sheet.getCell(row,map[h]+1).type===6),metadata:metadataFor(null,names,values)});
  }
  const cells=[...new Set(records.flatMap(r=>r.cells))];
  const inspection=cells.length?await inspectXlsxCells(file,{sheet:sheetName,cells}):null;
  return {book,sheet,records,coordHeaders,inspection};
}
function sourceState(record,path,extra={}){return {xyz:record?.xyz??[null,null,null],datum:record?.metadata?.datum??null,ready:false,reason:'',path,...extra};}
function deny(source,target,message){source.ready=false;source.reason=message;target.writable=false;target.reason=message;}
async function editableCells(context,file,record){const inspected=context.inspection;return {inspected,reason:record.cells.map(c=>inspected.cells[c]).find(c=>!c.editable)?.reason||''};}
function assessCad(row,context){
  const path=context.inputs.baseDwg.path,source=sourceState(row.cad?{xyz:xyz(row.cad)}:null,path,{handle:row.cad?.handle??null}),target={writable:false,reason:''};
  const denyCad=message=>{deny(source,target,message);return {source,target,record:null};};
  if(!row.cad||!/^[A-F0-9]+$/i.test(row.cad.handle||''))return denyCad('No uniquely identified CAD collar POINT is recorded.');
  const matches=context.cad.entities.filter(e=>e.handle===row.cad.handle.toUpperCase());
  if(matches.length!==1||!collarPoint(matches[0]))return denyCad('The CAD handle is not one model-space collar POINT.');
  const point=matches[0];if(point.layer!==row.cad.layer||!sameXYZ(xyz(point),xyz(row.cad)))return denyCad('The CAD POINT identity differs from the completed audit.');
  const labels=context.cad.entities.filter(e=>e.model&&['TEXT','MTEXT','ATTRIB'].includes(e.type)&&exactBore(e.text,context.profile.key)===row.bore);
  if(labels.length!==1)return denyCad(labels.length?'More than one exact borehole label is present in CAD.':'No exact borehole label identifies this CAD POINT.');
  if(Math.hypot(point.x-labels[0].x,point.y-labels[0].y)>50)return denyCad('The collar POINT is more than 50 m from its borehole label.');
  if(context.audit.collar.rows.filter(r=>r.cad?.handle?.toUpperCase()===point.handle).length!==1)return denyCad('This CAD POINT is shared by more than one audited borehole.');
  const reference=row.survey?.x!=null&&row.survey?.y!=null?row.survey:row.master;
  const scores=context.cad.entities.filter(collarPoint).map(e=>{const ref=Math.hypot(e.x-reference?.x,e.y-reference?.y),text=Math.hypot(e.x-labels[0].x,e.y-labels[0].y);return {handle:e.handle,ref,score:ref+(ref>5?Math.min(text,50)*0.1:0)-(e.layer===labels[0].layer?0.05:0)};}).filter(e=>Number.isFinite(e.score)).sort((a,b)=>a.score-b.score);
  if(!scores.length||scores[0].handle!==point.handle||scores[0].ref>30||(scores[1]&&Math.abs(scores[1].score-scores[0].score)<=0.001))return denyCad('The CAD collar association is missing, changed or ambiguous.');
  source.ready=true;target.writable=true;
  if(context.cad.layers.get(point.layer)?.locked){target.writable=false;target.reason='The CAD collar layer is locked.';}
  if(context.profile.key==='carborough'){target.writable=false;target.reason='CAD save/reopen preservation is not verified for this Carborough drawing in this version; use it as a source or edit in AutoCAD.';}
  return {source,target,record:{handle:point.handle,layer:point.layer,xyz:xyz(point)}};
}
async function assessedRow(row,context){
  const sources={},targets={},records={};
  for(const role of ['master','survey']){
    const workbook=context.workbooks[role],selected=row[role],input=context.inputs[ROLE_INPUT[role]],matches=workbook.records.filter(r=>r.bore===row.bore);
    const record=selected?matches.find(r=>r.row===selected.row):null;
    const source=sourceState(record,input.path,{sheet:workbook.sheet.name,row:record?.row??null}),target={writable:false,reason:''};sources[role]=source;targets[role]=target;records[role]=record;
    if(!record){deny(source,target,`No verified ${role} row exists for this borehole.`);continue;}
    if(role==='master'&&(matches.length!==1||row.masterRecordCount!==1)){deny(source,target,'Duplicate master borehole IDs must be resolved before editing.');continue;}
    if(role==='survey'&&matches.length>1){const dates=matches.map(r=>r.date),latest=Math.max(...dates.filter(Number.isFinite));if(dates.some(v=>!Number.isFinite(v))||matches.filter(r=>r.date===latest).length!==1||record.date!==latest){deny(source,target,'The latest final pickup row cannot be identified uniquely. Historical survey rows will not be changed.');continue;}}
    if(record.conflict){deny(source,target,'Site ID and Pickup ID identify different boreholes.');continue;}
    if(!sameXYZ(record.xyz,xyz(selected))||(role==='master'&&record.rawId!==selected.rawHoleId)||(role==='survey'&&(record.siteIdRaw!==selected.siteId||record.pickupIdRaw!==selected.pickupId))){deny(source,target,'The workbook row identity or coordinates differ from the completed audit.');continue;}
    source.ready=record.xyz.every(Number.isFinite);if(!source.ready)source.reason='The selected source does not have all three numeric coordinates.';
    const inspection=await editableCells(workbook,context.audit.inputs[role].path,record);record.inspection=inspection.inspected;
    target.writable=!inspection.reason;target.reason=inspection.reason;
    if(record.formulas.some(Boolean)||record.cells.some(cell=>inspection.inspected.cells[cell]?.formula)){target.writable=false;target.reason='Coordinate formula cells cannot be overwritten.';source.ready=false;source.reason='Formula coordinate cells contain cached results and cannot be used as an authoritative correction source.';}
    if(path.extname(input.path).toLowerCase()==='.xls'){target.writable=false;target.reason='Safe correction of this legacy XLS master is unavailable; use it as a source or edit it in Excel.';}
  }
  const cad=assessCad(row,context);sources.cad=cad.source;targets.cad=cad.target;records.cad=cad.record;
  return {bore:row.bore,status:row.status,sources,targets,records};
}
async function fingerprintEngine(options){const names=['correction-cli.mjs','engine/collar-corrections.mjs','engine/cad-collar-patch.mjs','engine/cad-empty-blocks.mjs','engine/cad-dynamic-guids.mjs','engine/xlsx-cell-patch.mjs','engine/portable-workbook.mjs','runner.mjs','profiles.mjs'];const result={};for(const name of names)result[name]=await sha256(path.join(APP_DIR,name));result.native=await sha256(helperPath(options));return result;}
async function checkRecovery(root,profile,options){
  const directory=path.join(stateRoot(options),'transactions'),relevant=Object.values(profile.sources).map(relative=>path.join(root,relative));
  let entries;try{entries=await fs.readdir(directory,{withFileTypes:true});}catch(error){if(error.code==='ENOENT')return;throw error;}
  for(const entry of entries.filter(e=>e.isDirectory())){
    const journal=path.join(directory,entry.name,'commit-journal.jsonl');let text;try{text=await fs.readFile(journal,'utf8');}catch(error){if(error.code==='ENOENT')continue;throw error;}
    let latest;for(const line of text.split(/\r?\n/)){if(!line.trim())continue;try{latest=JSON.parse(line);}catch{/* A truncated final append does not erase the previous durable state. */}}
    if(latest&&['committed','rolled_back','blocked'].includes(latest.state))continue;
    if(latest?.files&&!latest.files.some(f=>relevant.some(p=>samePath(p,f.sourcePath))))continue;
    fail(`An earlier collar correction was interrupted. Review its backups and journal before making another correction: ${journal}`,'RECOVERY_REQUIRED',{receipt_path:journal});
  }
}
async function loadContext(config,request,options={}){
  const profile=getProfile(config.profile);if(request.profile!==profile.key)fail('The selected audit belongs to a different site.','INVALID_REQUEST');
  const runPath=absolute(request.runPath,'Completed audit folder');await noLinks(runPath);
  const root=await resolveSourceRoot(config.sourceRoot,profile);await checkRecovery(root,profile,options);const manifest=await readJson(path.join(runPath,'manifest.json'));
  if(manifest.format!=='drillops-cad-audit/v1'||!manifest.completed||manifest.profile!==profile.key||manifest.site!==profile.key||!/^[A-Za-z0-9_-]{5,80}$/.test(manifest.run_id))fail('A completed verified audit for this site is required.');
  const expected=new Map(Object.entries(profile.sources).map(([role,relative])=>[role,path.join(root,relative)]));
  if(manifest.tail_workbook_set){if(!profile.tails||!samePath(manifest.tail_workbook_set.path,path.join(root,profile.tails.folder)))fail('Tail source folder does not match the configured site.');for(const entry of manifest.tail_workbook_set.files){if(!/^tailWorkbook\d{3}$/.test(entry.role)||path.basename(entry.name)!==entry.name)fail('Invalid audit input role.');expected.set(entry.role,path.join(root,profile.tails.folder,entry.name));}}
  if(manifest.inputs.length!==expected.size||new Set(manifest.inputs.map(i=>i.role)).size!==expected.size)fail('The audit source set does not match the configured profile.');
  const inputs={};
  for(const input of manifest.inputs){if(!expected.has(input.role)||!samePath(input.path,expected.get(input.role)))fail('An audit source path is outside the configured profile.');await noLinks(input.path);const copy=path.join(runPath,'source-copies',path.basename(input.path));if(!samePath(input.copy_path,copy)||input.copy_sha256!==input.sha256)fail('Audit source copy binding failed.');await noLinks(copy);if(await sha256(copy)!==input.sha256)fail('An audit input copy changed. Run the audit again.','STALE');inputs[input.role]=input;}
  const bundle=await readBundle(runPath),audit=JSON.parse(bundle.audit),metadata=JSON.parse(bundle.metadata),verification=JSON.parse(bundle.verification);
  if(audit.site!==profile.key||metadata.runId!==manifest.run_id||verification.allCellsVerified!==true||verification.tablesAndMergesVerified!==true||verification.formulaErrors?.length)fail('Audit verification is incomplete.');
  for(const role of ['master','survey']){const input=inputs[role],analysis=input.analysis_input_path||input.copy_path,hash=input.analysis_input_sha256||input.copy_sha256;if(!samePath(audit.inputs[role]?.path,analysis)||!samePath(path.dirname(analysis),path.join(runPath,'source-copies'))||audit.inputs[role].sha256!==hash||await sha256(analysis)!==hash)fail('Workbook analysis input changed.','STALE');}
  if(!samePath(audit.inputs.baseDxf?.path,inputs.baseDwg.dxf_path)||!samePath(path.dirname(inputs.baseDwg.dxf_path),path.join(runPath,'source-copies'))||await sha256(inputs.baseDwg.dxf_path)!==inputs.baseDwg.dxf_sha256||audit.inputs.baseDxf.sha256!==inputs.baseDwg.dxf_sha256)fail('The CAD DXF evidence changed.','STALE');
  const workbooks={master:await workbookContext(audit.inputs.master.path,profile.masterSheet,'master',profile.key),survey:await workbookContext(audit.inputs.survey.path,'Final Pick Ups','survey',profile.key)};
  const cad=readCadSnapshot(await fs.readFile(audit.inputs.baseDxf.path,'utf8'));
  return {profile,root,runPath,manifest,audit,metadata,inputs,workbooks,cad,fingerprints:bundle.fingerprints};
}
async function native(command,payload,workspace,options){
  let response;
  if(options.native)response=await options.native(command,payload,workspace);
  else{
    await fs.mkdir(workspace,{recursive:true});const requestPath=path.join(workspace,command.replace(/^--/,'')+'-'+crypto.randomBytes(6).toString('hex')+'.json');await writeJson(requestPath,payload,true);
    let log,workerError;
    try{log=(await(options.executor||execute)(helperPath(options),[command,requestPath],{cwd:workspace,timeoutMs:command==='--check-correction-locks'?60000:300000,logPath:requestPath+'.log',label:'Native collar correction worker'})).log;}catch(error){workerError=error;try{log=await fs.readFile(requestPath+'.log','utf8');}catch{}}
    try{response=JSON.parse(log?.trim());}catch{fail(workerError?.message||'The native correction worker did not return a valid receipt.',command==='--commit-collar-files'?'RECOVERY_REQUIRED':'NATIVE_WORKER',{receipt_path:payload.journalPath});}
  }
  if(response.ok!==true)fail(response.message||'The native correction worker declined the operation.',response.state==='recovery_required'?'RECOVERY_REQUIRED':'BLOCKED',{receipt_path:response.journalPath,nativeState:response.state});return response;
}
async function checkOpenFiles(context,workspace,options,changedTargets){
  const files=['master','survey','baseDwg'].map(role=>context.inputs[role].path);
  for(const file of files){const ext=path.extname(file).toLowerCase(),lockPaths=ext==='.dwg'?[file.replace(/\.dwg$/i,'.dwl'),file.replace(/\.dwg$/i,'.dwl2')]:[path.join(path.dirname(file),'~$'+path.basename(file))];for(const lock of lockPaths){try{await fs.access(lock);fail(`Close the open source file before correcting collars: ${path.basename(file)}.`,'LOCKED');}catch(error){if(error.code!=='ENOENT')throw error;}}}
  const targetPaths=new Set((changedTargets||[]).map(role=>path.resolve(context.inputs[ROLE_INPUT[role]].path).toLowerCase()));
  await native('--check-correction-locks',{files,readOnlyFiles:files.filter(file=>!targetPaths.has(path.resolve(file).toLowerCase()))},workspace,options);
}
function parseSelection(selection){if(!selection||Object.keys(selection).some(k=>!['bore','source','targets'].includes(k))||typeof selection.bore!=='string'||!ROLES.includes(selection.source)||!Array.isArray(selection.targets)||!selection.targets.length||selection.targets.length>2||selection.targets.some(t=>!ROLES.includes(t)||t===selection.source)||new Set(selection.targets).size!==selection.targets.length)fail('Choose one source and one or two different target sources.','INVALID_REQUEST');return {bore:selection.bore,source:selection.source,targets:[...selection.targets].sort()};}
function reviewedChanges(row,selection){const blocked=[],changes=[];if(!row.sources[selection.source].ready)blocked.push(row.sources[selection.source].reason||'The chosen source cannot supply verified XYZ.');for(const target of selection.targets){if(!row.targets[target].writable){blocked.push(`${target}: ${row.targets[target].reason}`);continue;}const fromMeta=row.records[selection.source]?.metadata||{},toMeta=row.records[target]?.metadata||{};if(['datum','zone','height'].some(k=>fromMeta[k]&&toMeta[k]&&fromMeta[k]!==toMeta[k])){blocked.push(`${target}: coordinate-reference metadata conflicts with the selected source; coordinates are not transformed.`);continue;}for(let i=0;i<3;i++){const before=row.sources[target].xyz[i],after=row.sources[selection.source].xyz[i];if(Number.isFinite(before)&&Number.isFinite(after)&&Math.abs(before-after)<=1e-7)continue;changes.push({bore:row.bore,target,path:row.sources[target].path,field:FIELDS[i],before,after,...(target==='cad'?{handle:row.records.cad.handle}:{sheet:row.sources[target].sheet,cell:row.records[target].cells[i]})});}}if(!changes.length&&!blocked.length)blocked.push('The selected targets already contain these exact XYZ values.');return {changes,blocked};}
export async function listCorrections(config,request,options={}){const context=await loadContext(config,request,options),rows=[];for(const row of context.audit.collar.rows){const assessed=await assessedRow(row,context);const {records,...publicRow}=assessed;rows.push(publicRow);}return {ok:true,action:'list',profile:context.profile.key,run_id:context.manifest.run_id,run_path:context.runPath,rows};}
export async function previewCorrection(config,request,options={}){
  const selection=parseSelection(request.selection),context=await loadContext(config,request,options),matches=context.audit.collar.rows.filter(r=>r.bore===selection.bore);if(matches.length!==1)fail('The selected borehole is missing or duplicated in this audit.');
  const row=await assessedRow(matches[0],context),{changes,blocked}=reviewedChanges(row,selection);
  const response={ok:true,action:'preview',profile:context.profile.key,run_id:context.manifest.run_id,token:null,can_apply:false,changes,blocked};
  if(blocked.length)return response;
  const workspace=path.join(stateRoot(options),'previews');await fs.mkdir(workspace,{recursive:true});await noLinks(workspace);await checkOpenFiles(context,workspace,options,[...new Set(changes.map(c=>c.target))]);
  const core={format:'drillops-collar-correction/v1',createdAt:new Date().toISOString(),nonce:crypto.randomBytes(24).toString('hex'),profile:context.profile.key,runPath:context.runPath,runId:context.manifest.run_id,sourceRoot:context.root,autoCadPath:absolute(config.autoCadPath,'AutoCAD Core Console'),selection,changes,fingerprints:context.fingerprints,engine:await fingerprintEngine(options)};
  const token=hashObject(core);await writeJson(path.join(workspace,token+'.json'),core,true);
  return {...response,token,can_apply:true,message:'Coordinates will be copied exactly as recorded. No coordinate transformation or datum change is performed.'};
}
export async function applyCorrection(config,request,options={}){
  if(!/^[A-F0-9]{64}$/i.test(request.token||''))fail('A reviewed correction preview is required.','INVALID_REQUEST');
  const token=request.token.toUpperCase(),base=stateRoot(options),preview=path.join(base,'previews',token+'.json'),core=await readJson(preview,1024*1024);
  if(hashObject(core)!==token||core.profile!==request.profile||!samePath(core.runPath,request.runPath)||Date.now()-Date.parse(core.createdAt)>30*60*1000)fail('The reviewed preview changed or expired. Create a new preview.','STALE');
  if(hashObject(await fingerprintEngine(options))!==hashObject(core.engine))fail('The checker changed after this preview. Review a new preview.','STALE');
  const context=await loadContext(config,request,options);if(!samePath(context.root,core.sourceRoot)||!samePath(config.autoCadPath,core.autoCadPath)||context.manifest.run_id!==core.runId||hashObject(context.fingerprints)!==hashObject(core.fingerprints))fail('Source evidence or settings changed after preview.','STALE');
  const selected=context.audit.collar.rows.filter(r=>r.bore===core.selection.bore);if(selected.length!==1)fail('The reviewed borehole is no longer unique.');
  const row=await assessedRow(selected[0],context),review=reviewedChanges(row,core.selection);if(review.blocked.length||hashObject(review.changes)!==hashObject(core.changes))fail('The reviewed changes no longer match the source records.','STALE');
  const id=new Date().toISOString().replace(/[-:.TZ]/g,'')+'_'+crypto.randomBytes(5).toString('hex'),workspace=path.join(base,'transactions',id);await fs.mkdir(workspace,{recursive:true});await noLinks(workspace);
  const receiptPath=path.join(workspace,'receipt.json'),journalPath=path.join(workspace,'commit-journal.jsonl');
  await checkOpenFiles(context,workspace,options,[...new Set(core.changes.map(c=>c.target))]);
  try{await writeJson(path.join(base,'previews',token+'.used.json'),{createdAt:new Date().toISOString(),workspace,receiptPath},true);}catch(error){if(error.code==='EEXIST')fail('This preview has already been used. Review a fresh preview before applying again.','STALE');throw error;}
  const files=[],proofs=[];let commitStarted=false;
  try{
    for(const target of core.selection.targets){
      const targetChanges=core.changes.filter(c=>c.target===target);if(!targetChanges.length)continue;
      const input=context.inputs[ROLE_INPUT[target]],inputCopy=path.join(workspace,target+'-input'+path.extname(input.path)),staged=target==='cad'?path.join(workspace,'cad-staged',path.basename(input.path)):path.join(workspace,target+'-corrected'+path.extname(input.path));
      if(target==='cad')await fs.mkdir(path.dirname(staged));
      await fs.copyFile(input.copy_path,inputCopy,constants.COPYFILE_EXCL);if(await sha256(inputCopy)!==input.sha256)fail('A staging input copy did not match the reviewed source hash.');
      let proof;
      if(target==='cad')proof=await stageCadCorrection({inputDwg:inputCopy,inputDxf:context.audit.inputs.baseDxf.path,outputDwg:staged,changes:[{handle:row.records.cad.handle,layer:row.records.cad.layer,before:row.sources.cad.xyz,after:row.sources[core.selection.source].xyz}],autoCadPath:core.autoCadPath,companions:[{path:context.inputs.gasDwg.copy_path,sha256:context.inputs.gasDwg.sha256}]},options);
      else if(path.extname(input.path).toLowerCase()==='.xls')proof=await native('--patch-xls',{inputPath:inputCopy,outputPath:staged,expectedInputSha256:input.sha256,sheet:row.sources[target].sheet,cells:targetChanges.map(c=>({address:c.cell,expected:c.before,value:c.after}))},workspace,options);
      else {proof=await patchXlsxCells(inputCopy,staged,{sheet:row.sources[target].sheet,changes:targetChanges.map(c=>({cell:c.cell,before:c.before,after:c.after})),inputSha256:input.sha256});if(proof.untouchedPartsVerified!==true||proof.outsideTargetXmlVerified!==true||proof.calculationSettingsVerified!==true||(proof.permittedRelatedParts||[]).some(p=>p!=='xl/workbook.xml'))fail('Spreadsheet preservation verification did not pass.');}
      if(await sha256(inputCopy)!==input.sha256)fail('The staging source was changed by its patch worker.');
      const after=await sha256(staged);if(proof.outputSha256&&proof.outputSha256!==after)fail('Staged correction output hash failed.');
      files.push({sourcePath:input.path,stagedPath:staged,backupPath:path.join(workspace,'backups',path.basename(input.path)),beforeSha256:input.sha256,afterSha256:after});proofs.push({target,...proof});
    }
    await fs.mkdir(path.join(workspace,'backups'));
    await readBundle(context.runPath); // Last complete-source freshness check immediately before exclusive commit.
    const guards=['master','survey','baseDwg'].map(role=>({sourcePath:context.inputs[role].path,sha256:context.inputs[role].sha256}));
    await writeJson(path.join(workspace,'reviewed-plan.json'),{profile:core.profile,runId:core.runId,selection:core.selection,changes:core.changes,files,guards,proofs},true);
    commitStarted=true;const committed=await native('--commit-collar-files',{journalPath,guards,files},workspace,options);
    if(committed.state!=='committed')fail('The native worker did not return a verified committed state.','RECOVERY_REQUIRED',{receipt_path:journalPath});
    for(const file of files)if(await sha256(file.sourcePath)!==file.afterSha256)fail('A source changed after the verified correction commit. Inspect the correction receipt before retrying.','RECOVERY_REQUIRED',{receipt_path:journalPath});
    const receipt={ok:true,action:'apply',profile:core.profile,run_id:core.runId,token,changes:core.changes,receipt_path:receiptPath,updated_files:files.map(f=>f.sourcePath),backups:files.map(f=>f.backupPath),journal_path:journalPath,proofs,rerun_required:true,message:'Selected collar coordinates were updated and verified. Run QAQC again to refresh findings. Excel recalculation was requested; cached formula results were preserved.'};
    await writeJson(receiptPath,receipt,true);return receipt;
  }catch(error){const receipt={ok:false,action:'apply',profile:core.profile,run_id:core.runId,token,receipt_path:receiptPath,journal_path:journalPath,state:error.nativeState||(commitStarted?'check_journal_before_retry':'staging_failed'),message:error.message};await writeJson(receiptPath,receipt).catch(()=>{});error.receipt_path=receiptPath;throw error;}
}
export async function correctionCommand(config,request,options={}){
  if(!request||typeof request!=='object'||Array.isArray(request)||Object.keys(request).some(k=>!['action','profile','runPath','selection','token'].includes(k)))fail('Invalid correction request.','INVALID_REQUEST');
  if(request.action==='list')return listCorrections(config,request,options);
  if(request.action==='preview')return previewCorrection(config,request,options);
  if(request.action==='apply')return applyCorrection(config,request,options);
  fail('Choose list, preview or apply.','INVALID_REQUEST');
}
