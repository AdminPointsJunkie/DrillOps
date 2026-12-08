import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {execute,sha256} from '../runner.mjs';
import {canonicalEmptyBlocks} from './cad-empty-blocks.mjs';
import {canonicalDynamicBlockGuids} from './cad-dynamic-guids.mjs';

const group = (entity,code) => entity.groups.find(p=>p.code===code)?.value;
const finite = value => value != null && String(value).trim()!=='' && Number.isFinite(Number(value)) ? Number(value) : null;
export function readCadSnapshot(text) {
  const lines=text.split(/\r?\n/),records=[];let section=null,current=null;
  const finish=()=>{if(current&&['ENTITIES','BLOCKS','TABLES'].includes(section))records.push({...current,section});};
  for(let i=0;i+1<lines.length;i+=2){const code=Number(lines[i].trim()),value=lines[i+1];
    if(code===0&&value.trim()==='SECTION'){finish();current=null;section=Number(lines[i+2]?.trim())===2?lines[i+3]?.trim():null;i+=2;continue;}
    if(code===0&&value.trim()==='ENDSEC'){finish();current=null;section=null;continue;}
    if(!['ENTITIES','BLOCKS','TABLES'].includes(section))continue;
    if(code===0){finish();current={type:value.trim(),groups:[]};}else current?.groups.push({code,value});
  }finish();
  const entities=records.filter(r=>r.section==='ENTITIES').map(r=>({...r,handle:group(r,5)?.trim().toUpperCase()||null,layer:group(r,8)||'',x:finite(group(r,10)),y:finite(group(r,20)),z:finite(group(r,30)),model:Number(group(r,67)||0)!==1&&(!group(r,410)||group(r,410).trim().toUpperCase()==='MODEL'),text:r.groups.filter(p=>p.code===1||p.code===3).map(p=>p.value).join('').replace(/\\P/gi,' ').replace(/\\[A-Za-z][^;]*;/g,'').replace(/[{}]/g,'').trim()}));
  const layers=new Map(records.filter(r=>r.section==='TABLES'&&r.type==='LAYER').map(r=>[group(r,2),{locked:(Number(group(r,70)||0)&4)!==0,frozen:(Number(group(r,70)||0)&1)!==0}]));
  return {records,entities,layers};
}
export const collarPoint = e => e.type==='POINT'&&e.model&&[e.x,e.y,e.z].every(Number.isFinite)&&!/roof\s*intercept|leichart roof/i.test(e.layer);
const close=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-6;
const numericCode=code=>(code>=10&&code<=59)||(code>=110&&code<=149)||(code>=210&&code<=239)||(code>=1010&&code<=1059);
function signature(record,targetHandles) {
  const isTarget=record.section==='ENTITIES'&&record.type==='POINT'&&targetHandles.has(group(record,5)?.trim().toUpperCase());
  return [record.section,record.type,record.groups.filter(p=>!isTarget||![10,20,30].includes(p.code)).map(p=>[p.code,numericCode(p.code)&&finite(p.value)!=null?Number(p.value):p.value])];
}
export function verifyCadPatch(beforeText,afterText,changes) {
  const before=readCadSnapshot(beforeText),after=readCadSnapshot(afterText),handles=new Set(changes.map(c=>c.handle.toUpperCase()));
  if(handles.size!==changes.length)throw new Error('More than one correction targets the same CAD handle.');
  const canonical=canonicalEmptyBlocks(beforeText,afterText);
  const dynamic=canonicalDynamicBlockGuids(beforeText,canonical.afterText);
  const semanticRecords=s=>s.records.filter(r=>r.section==='ENTITIES'||r.section==='BLOCKS'||(r.section==='TABLES'&&['LAYER','BLOCK_RECORD'].includes(r.type)));
  const original=semanticRecords(before).map(r=>signature(r,handles)),staged=semanticRecords(readCadSnapshot(dynamic.afterText)).map(r=>signature(r,handles));
  if(JSON.stringify(original)!==JSON.stringify(staged))throw new Error('The staged drawing changed entities or block definitions outside the selected POINT XYZ.');
  for(const change of changes){
    const prior=before.entities.filter(e=>e.handle===change.handle.toUpperCase()),next=after.entities.filter(e=>e.handle===change.handle.toUpperCase());
    if(prior.length!==1||next.length!==1||!collarPoint(prior[0])||!collarPoint(next[0])||prior[0].layer!==change.layer||next[0].layer!==change.layer)throw new Error('CAD target identity changed or is not one model-space collar POINT.');
    if(!['x','y','z'].every((axis,i)=>close(prior[0][axis],change.before[i])&&close(next[0][axis],change.after[i])))throw new Error('Staged CAD POINT coordinates did not match the reviewed correction.');
  }
  return {selectedPointsVerified:true,unrelatedEntitiesVerified:true,blockDefinitionsVerified:true,layerSettingsVerified:true,emptyAnonymousContainersNormalized:canonical.normalizedCount,dynamicBlockGuidsNormalized:dynamic.normalizedCount,dynamicBlockDefinitionsVerified:dynamic.normalizedBlocks,pointCount:changes.length};
}
function safeAbsolute(value){if(typeof value!=='string'||!path.isAbsolute(value)||/[\r\n\0"]/.test(value))throw new Error('CAD correction requires safe absolute local paths.');return path.resolve(value);}
const lispString=value=>'"'+String(value).replaceAll('\\','\\\\').replaceAll('"','\\"')+'"';
const pointLiteral=values=>`(list ${values.map(v=>{if(!Number.isFinite(v))throw new Error('CAD coordinates must be finite numbers.');return Number(v).toPrecision(17);}).join(' ')})`;
export function correctionLisp(changes,markerPath){
  const expressions=changes.map(c=>{
    if(!/^[0-9A-F]+$/i.test(c.handle)||typeof c.layer!=='string'||/[\r\n\0]/.test(c.layer))throw new Error('Invalid CAD handle or layer.');
    return `(setq e (handent ${lispString(c.handle)})) (setq d (if e (entget e) nil)) (if (and d (= (cdr (assoc 0 d)) "POINT") (= (cdr (assoc 8 d)) ${lispString(c.layer)}) (equal (cdr (assoc 10 d)) ${pointLiteral(c.before)} 0.000001)) (progn (if (not (entmod (subst (cons 10 ${pointLiteral(c.after)}) (assoc 10 d) d))) (setq ok nil)) (if ok (entupd e))) (setq ok nil))`;
  });
  const success=markerPath?`(progn (setq reportFile (open ${lispString(safeAbsolute(markerPath).replaceAll('\\','/'))} "w")) (if reportFile (progn (write-line "DRILLOPS_COLLAR_PATCH_OK" reportFile) (close reportFile)) (setq ok nil)))`:'(princ "DRILLOPS_COLLAR_PATCH_OK")';
  return `(progn (setq ok T) ${expressions.join(' ')} (if ok ${success} (progn (princ "DRILLOPS_COLLAR_PATCH_REJECTED") (exit))) (princ))`;
}
export async function stageCadCorrection({inputDwg,inputDxf,outputDwg,changes,autoCadPath,companions=[]},options={}){
  inputDwg=safeAbsolute(inputDwg);inputDxf=safeAbsolute(inputDxf);outputDwg=safeAbsolute(outputDwg);autoCadPath=safeAbsolute(autoCadPath);
  if(path.basename(autoCadPath).toLowerCase()!=='accoreconsole.exe')throw new Error('Use the configured installed AutoCAD Core Console.');
  if(!changes.length)throw new Error('No CAD corrections were selected.');
  const beforeHash=await sha256(inputDwg),beforeText=await fs.readFile(inputDxf,'utf8');
  verifyCadPatch(beforeText,beforeText,changes.map(c=>({...c,after:c.before})));
  const companionProof=[];
  for(const companion of companions){
    const source=safeAbsolute(companion.path),destination=path.join(path.dirname(outputDwg),path.basename(source));
    if([inputDwg,outputDwg].some(file=>file.toLowerCase()===destination.toLowerCase()))throw new Error('A CAD reference companion conflicts with a staged drawing.');
    const hash=await sha256(source);if(hash!==companion.sha256)throw new Error('A verified CAD companion changed before staging.');
    if(source.toLowerCase()!==destination.toLowerCase())await fs.copyFile(source,destination,constants.COPYFILE_EXCL);
    if(await sha256(destination)!==hash)throw new Error('CAD companion copy verification failed.');
    companionProof.push({path:destination,sha256:hash});
  }
  await fs.copyFile(inputDwg,outputDwg,constants.COPYFILE_EXCL);
  const dxf=outputDwg.replace(/\.dwg$/i,'.verified.dxf'),script=outputDwg+'.scr',marker=outputDwg+'.completed';
  const commands=['FILEDIA','0',correctionLisp(changes,marker),'_.QSAVE','_.DXFOUT',lispString(dxf.replaceAll('\\','/')),'16','_.QUIT','_Y',''];
  await fs.writeFile(script,commands.join('\r\n'),{encoding:'utf8',flag:'wx'});
  const result=await(options.executor||execute)(autoCadPath,['/i',outputDwg,'/s',script,'/l','en-US'],{cwd:path.dirname(outputDwg),timeoutMs:300000,logPath:outputDwg+'.log',label:'Staged collar POINT correction'});
  let markerText;try{markerText=await fs.readFile(marker,'utf8');}catch{}
  if(markerText?.trim()!=='DRILLOPS_COLLAR_PATCH_OK')throw new Error('AutoCAD did not confirm the selected collar correction.');
  verifyCadPatch(beforeText,await fs.readFile(dxf,'utf8'),changes);
  // Verify persisted bytes in a fresh AutoCAD process, not only the modified
  // in-memory document from the write session.
  const savedHash=await sha256(outputDwg),reopened=outputDwg.replace(/\.dwg$/i,'.reopened.dxf'),reopenScript=outputDwg+'.reopen.scr';
  await fs.writeFile(reopenScript,['FILEDIA','0','_.DXFOUT',lispString(reopened.replaceAll('\\','/')),'16','_.QUIT','_Y',''].join('\r\n'),{encoding:'utf8',flag:'wx'});
  await(options.executor||execute)(autoCadPath,['/i',outputDwg,'/s',reopenScript,'/l','en-US'],{cwd:path.dirname(outputDwg),timeoutMs:300000,logPath:outputDwg+'.reopen.log',label:'Reopening staged collar drawing'});
  const proof=verifyCadPatch(beforeText,await fs.readFile(reopened,'utf8'),changes);
  if(await sha256(outputDwg)!==savedHash)throw new Error('The saved drawing changed during its independent verification export.');
  if(await sha256(inputDwg)!==beforeHash)throw new Error('The local source drawing changed while staging its correction.');
  for(const companion of companionProof)if(await sha256(companion.path)!==companion.sha256)throw new Error('A CAD reference companion changed during correction staging.');
  return {...proof,persistedDrawingVerified:true,companionsVerified:companionProof.length,inputSha256:beforeHash,outputSha256:savedHash,outputPath:outputDwg,verificationDxf:reopened};
}
