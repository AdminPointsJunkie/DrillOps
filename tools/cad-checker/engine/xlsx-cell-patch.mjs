// Narrow numeric-cell editing: retain every other ZIP member and worksheet byte.
// This stages a NEW file. Original-file replacement and rollback belong to the
// correction transaction, which must verify row identity and original hashes.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {inflateRawSync, deflateRawSync} from 'node:zlib';

const MAX_ARCHIVE = 256 * 1024 * 1024, MAX_PART = 128 * 1024 * 1024;
const hash = data => crypto.createHash('sha256').update(data).digest('hex').toUpperCase();
const fail = text => { throw new Error(text); };
const crcTable = Array.from({length:256},(_,n)=>{for(let k=0;k<8;k++)n=n&1?0xEDB88320^(n>>>1):n>>>1;return n>>>0;});
function crc32(bytes) { let n=0xFFFFFFFF;for(const b of bytes)n=crcTable[(n^b)&255]^(n>>>8);return (n^0xFFFFFFFF)>>>0; }
function bounds(bytes,start,size) { if(!Number.isSafeInteger(start)||!Number.isSafeInteger(size)||start<0||size<0||start+size>bytes.length)fail('Truncated or invalid XLSX ZIP structure.'); }
function extraFields(extra) {
  for(let p=0;p<extra.length;){bounds(extra,p,4);const id=extra.readUInt16LE(p),size=extra.readUInt16LE(p+2);bounds(extra,p+4,size);if(id===1)fail('ZIP64 workbooks are not supported for targeted correction.');p+=4+size;}
}
function archive(bytes) {
  if(bytes.length>MAX_ARCHIVE)fail('Workbook exceeds the targeted correction size limit.');
  let end=-1;
  for(let p=bytes.length-22;p>=Math.max(0,bytes.length-65557);p--)if(bytes.readUInt32LE(p)===0x06054B50&&p+22+bytes.readUInt16LE(p+20)===bytes.length){end=p;break;}
  if(end<0)fail('Workbook is not a supported XLSX ZIP archive.');
  const count=bytes.readUInt16LE(end+10),size=bytes.readUInt32LE(end+12),offset=bytes.readUInt32LE(end+16);
  if(bytes.readUInt16LE(end+4)||bytes.readUInt16LE(end+6)||bytes.readUInt16LE(end+8)!==count||count===65535||offset===0xFFFFFFFF||size===0xFFFFFFFF||count>10000)fail('Multipart or ZIP64 workbooks are not supported.');
  if(offset+size!==end)fail('Unexpected ZIP central-directory data.');
  const entries=[],names=new Set();let p=offset,total=0;
  for(let i=0;i<count;i++){
    bounds(bytes,p,46);if(bytes.readUInt32LE(p)!==0x02014B50)fail('Invalid ZIP central directory.');
    const flags=bytes.readUInt16LE(p+8),method=bytes.readUInt16LE(p+10),crc=bytes.readUInt32LE(p+16),compressedSize=bytes.readUInt32LE(p+20),uncompressedSize=bytes.readUInt32LE(p+24);
    const nameLength=bytes.readUInt16LE(p+28),extraLength=bytes.readUInt16LE(p+30),commentLength=bytes.readUInt16LE(p+32),recordSize=46+nameLength+extraLength+commentLength,localOffset=bytes.readUInt32LE(p+42);
    bounds(bytes,p,recordSize);
    const name=bytes.subarray(p+46,p+46+nameLength).toString('utf8');
    if(!name||name.includes('\\')||name.startsWith('/')||name.split('/').some(v=>v==='..'||v==='.')||names.has(name.toLowerCase()))fail('Invalid or duplicate workbook ZIP member.');
    names.add(name.toLowerCase());
    if(flags&0x2041||![0,8].includes(method)||bytes.readUInt16LE(p+34)||compressedSize===0xFFFFFFFF||uncompressedSize===0xFFFFFFFF||localOffset===0xFFFFFFFF)fail('Encrypted or unsupported workbook ZIP member.');
    if(uncompressedSize>MAX_PART||(total+=uncompressedSize)>512*1024*1024)fail('Workbook expands beyond the correction size limit.');
    extraFields(bytes.subarray(p+46+nameLength,p+46+nameLength+extraLength));
    bounds(bytes,localOffset,30);if(bytes.readUInt32LE(localOffset)!==0x04034B50)fail('Invalid ZIP local member.');
    const localName=bytes.readUInt16LE(localOffset+26),localExtra=bytes.readUInt16LE(localOffset+28),dataStart=localOffset+30+localName+localExtra;
    bounds(bytes,localOffset,30+localName+localExtra);bounds(bytes,dataStart,compressedSize);
    if(bytes.subarray(localOffset+30,localOffset+30+localName).toString('utf8')!==name||bytes.readUInt16LE(localOffset+6)!==flags||bytes.readUInt16LE(localOffset+8)!==method)fail('Workbook ZIP local and central identities differ.');
    if(!(flags&8)&&(bytes.readUInt32LE(localOffset+14)!==crc||bytes.readUInt32LE(localOffset+18)!==compressedSize||bytes.readUInt32LE(localOffset+22)!==uncompressedSize))fail('Workbook ZIP local checksums differ.');
    extraFields(bytes.subarray(localOffset+30+localName,dataStart));
    entries.push({name,flags,method,crc,compressedSize,uncompressedSize,localOffset,dataStart,central:bytes.subarray(p,p+recordSize)});
    p+=recordSize;
  }
  if(p!==end)fail('Workbook ZIP directory length differs.');
  const physical=[...entries].sort((a,b)=>a.localOffset-b.localOffset);
  if(!physical.length||physical[0].localOffset!==0)fail('Prefixed XLSX archives are not supported.');
  for(let i=0;i<physical.length;i++){
    const e=physical[i],next=physical[i+1]?.localOffset??offset;
    if(e.dataStart+e.compressedSize>next)fail('Workbook ZIP members overlap.');
    e.localRecord=bytes.subarray(e.localOffset,next);
    e.compressed=bytes.subarray(e.dataStart,e.dataStart+e.compressedSize);
  }
  if(entries.some(e=>/^_xmlsignatures\//i.test(e.name)))fail('Digitally signed workbooks cannot be patched without invalidating their signature.');
  const byName=new Map(entries.map(e=>[e.name,e]));
  return {bytes,entries,physical,byName,endRecord:bytes.subarray(end),read(name){
    const e=byName.get(name);if(!e)fail('Missing workbook ZIP member: '+name);
    const data=e.method===0?e.compressed:inflateRawSync(e.compressed,{maxOutputLength:MAX_PART});
    if(data.length!==e.uncompressedSize||crc32(data)!==e.crc)fail('Workbook ZIP checksum does not match: '+name);
    return data;
  }};
}
function xml(data) {
  const text=new TextDecoder('utf-8',{fatal:true}).decode(data);
  if(/<!DOCTYPE|<!ENTITY/i.test(text)||/<\?xml[^>]*encoding\s*=\s*["'](?!utf-8["'])[^"']+/i.test(text))fail('Unsupported workbook XML encoding or entities.');
  return text;
}
function decode(value) {
  return String(value).replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi,(_,v)=>{
    if(v[0]==='#'){const n=v[1].toLowerCase()==='x'?parseInt(v.slice(2),16):Number(v.slice(1));if(!Number.isInteger(n)||n<0||n>0x10FFFF)fail('Invalid XML character.');return String.fromCodePoint(n);}
    return {amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"}[v.toLowerCase()];
  });
}
function attributes(tag) {
  const result={};for(const m of tag.matchAll(/([A-Za-z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)){
    if(Object.hasOwn(result,m[1]))fail('Duplicate XML attribute.');result[m[1]]=decode(m[2]??m[3]);
  }return result;
}
function address(value) {
  if(typeof value!=='string'||!/^[A-Z]{1,3}[1-9]\d{0,6}$/.test(value))fail('A correction cell must be an uppercase A1 address.');
  const [,letters,rowText]=/^([A-Z]+)(\d+)$/.exec(value),row=Number(rowText),col=[...letters].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0);
  if(row>1048576||col>16384)fail('Correction cell is outside Excel worksheet bounds.');
  return {row,col};
}
function contains(range,cell) {
  const parts=range.replaceAll('$','').split(':');if(parts.length>2)fail('Invalid workbook range.');
  const a=address(parts[0]),b=address(parts[1]||parts[0]),c=address(cell);
  if(a.row>b.row||a.col>b.col)fail('Reversed workbook range.');
  return c.row>=a.row&&c.row<=b.row&&c.col>=a.col&&c.col<=b.col;
}
function sheetModel(zip,sheet) {
  if(typeof sheet!=='string'||!sheet.trim())fail('A worksheet name is required.');
  const workbook=xml(zip.read('xl/workbook.xml')),rels=xml(zip.read('xl/_rels/workbook.xml.rels'));
  const sheets=[...workbook.matchAll(/<sheet\b[^>]*\/?>/g)].map(m=>attributes(m[0])).filter(a=>a.name===sheet);
  if(sheets.length!==1)fail('The requested worksheet is missing or duplicated: '+sheet);
  const relationship=[...rels.matchAll(/<Relationship\b[^>]*\/?>/g)].map(m=>attributes(m[0])).filter(a=>a.Id===sheets[0]['r:id']);
  if(relationship.length!==1||relationship[0].TargetMode==='External'||!relationship[0].Type?.endsWith('/worksheet'))fail('Worksheet relationship is not a local worksheet.');
  const target=relationship[0].Target;
  if(!target||/[\\:\0]/.test(target)||target.split('/').some(p=>p==='..'))fail('Invalid worksheet ZIP relationship.');
  const worksheetPart=target.startsWith('/')?target.slice(1):path.posix.join('xl',target);
  const text=xml(zip.read(worksheetPart));
  if(!/<worksheet\b/.test(text))fail('Unsupported worksheet XML.');
  const mergedRanges=[...text.matchAll(/<mergeCell\b[^>]*\/?>/g)].map(m=>attributes(m[0]).ref).filter(Boolean);
  const formulaRanges=[...text.matchAll(/<f\b[^>]*>/g)].map(m=>attributes(m[0]).ref).filter(Boolean);
  const data=/(<sheetData\b[^>]*>)([\s\S]*?)(<\/sheetData>)/.exec(text),cells=new Map();
  if(data){
    const start=data.index+data[1].length;
    for(const m of data[2].matchAll(/<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g)){
      const opening=/^<c\b[^>]*>/.exec(m[0])?.[0],a=attributes(opening||m[0]);if(!a.r)fail('Worksheet contains a cell without its explicit address.');
      address(a.r);if(cells.has(a.r))fail('Worksheet contains duplicate cell addresses.');
      cells.set(a.r,{cell:a.r,attrs:a,raw:m[0],start:start+m.index,end:start+m.index+m[0].length});
    }
  }
  const calculation=attributes(/<calcPr\b[^>]*\/?>/.exec(workbook)?.[0]||'');
  const hasFormulas=zip.entries.some(e=>/^xl\/worksheets\/[^/]+\.xml$/.test(e.name)&&/<f\b/.test(xml(zip.read(e.name))));
  return {sheet,worksheetPart,text,workbookText:workbook,cells,mergedRanges,formulaRanges,protected:/<sheetProtection\b/.test(text)||/<workbookProtection\b/.test(workbook),calculation:{...calculation,hasFormulas,requiresRecalculation:hasFormulas}};
}
function stringValue(raw) { return [...raw.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(m=>decode(m[1])).join(''); }
function cellValue(zip,item) {
  const type=item.attrs.t,match=/<v\b[^>]*>([\s\S]*?)<\/v>/.exec(item.raw),raw=match?decode(match[1]).trim():null;
  if(type==='inlineStr')return stringValue(item.raw);
  if(type==='s'){
    if(raw===null||!/^\d+$/.test(raw))fail('Invalid shared-string cell index.');
    const shared=xml(zip.read('xl/sharedStrings.xml')),items=[...shared.matchAll(/<si\b[^>]*?(?:\/>|>[\s\S]*?<\/si>)/g)];
    if(!items[Number(raw)])fail('Missing shared string for workbook cell.');return stringValue(items[Number(raw)][0]);
  }
  if(type==='b')return raw==='1';
  if(type==='str'||type==='e'||type==='d')return raw;
  if(type&&type!=='n')fail('Unsupported workbook cell type: '+type);
  if(raw===null||raw==='')return null;
  if(!/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][-+]?\d+)?$/.test(raw)||!Number.isFinite(Number(raw)))fail('Invalid numeric workbook cell.');
  return Number(raw);
}
function describe(zip,model,cell) {
  address(cell);const item=model.cells.get(cell);
  if(!item)return {cell,exists:false,value:null,formula:false,style:null,editable:false,reason:'The worksheet cell does not exist.'};
  const formula=/<f\b/.test(item.raw)||model.formulaRanges.some(r=>contains(r,cell)),merged=model.mergedRanges.some(r=>contains(r,cell));
  const type=item.attrs.t||'n',value=cellValue(zip,item);
  const reason=model.protected?'The workbook or worksheet is protected.':merged?'The cell is part of a merged range.':formula?'The cell is a formula or part of a formula range.':type!=='n'?'The cell is not a numeric input.':null;
  return {cell,exists:true,value,formula,formulaText:/<f\b[^>]*>([\s\S]*?)<\/f>/.exec(item.raw)?.[1]??null,style:item.attrs.s??null,type,merged,protected:model.protected,editable:!reason,reason};
}
async function readInput(file) {
  const stat=await fs.lstat(file);if(!stat.isFile()||stat.isSymbolicLink())fail('Correction input must be a regular XLSX file.');
  if(stat.size>MAX_ARCHIVE)fail('Workbook exceeds the targeted correction size limit.');
  const bytes=await fs.readFile(file);return {bytes,zip:archive(bytes)};
}
export async function inspectXlsxCells(file,{sheet,cells}) {
  if(!Array.isArray(cells)||!cells.length||new Set(cells).size!==cells.length)fail('Choose distinct worksheet cells to inspect.');
  const {bytes,zip}=await readInput(file),model=sheetModel(zip,sheet);
  return {inputSha256:hash(bytes),sheet,worksheetPart:model.worksheetPart,cells:Object.fromEntries(cells.map(cell=>[cell,describe(zip,model,cell)])),calculation:model.calculation};
}
function numericPatch(item,after) {
  if(!Number.isFinite(after)||typeof after!=='number')fail('Replacement coordinates must be finite numbers.');
  const text=String(after),matches=[...item.raw.matchAll(/<v\b[^>]*>([\s\S]*?)<\/v>/g)];
  if(matches.length>1)fail('The numeric cell has duplicate value elements.');
  if(matches.length){const m=matches[0],start=m.index+m[0].indexOf('>')+1;return item.raw.slice(0,start)+text+item.raw.slice(start+m[1].length);}
  if(/^<c\b[^>]*\/>$/.test(item.raw))return item.raw.replace(/\/>$/,'><v>'+text+'</v></c>');
  if(/^<c\b[^>]*>\s*<\/c>$/.test(item.raw))return item.raw.replace(/<\/c>$/,'<v>'+text+'</v></c>');
  fail('A blank numeric cell has unsupported content.');
}
function requestRecalculation(workbook) {
  const tags=[...workbook.matchAll(/<calcPr\b[^>]*\/?>/g)];
  if(tags.length>1)fail('Workbook contains duplicate calculation settings.');
  if(tags.length){
    const tag=tags[0];let replacement=tag[0];
    for(const name of ['fullCalcOnLoad','forceFullCalc']){
      const expression=new RegExp('(\\b'+name+'\\s*=\\s*)(["\'])([^"\']*)\\2');
      if(expression.test(replacement))replacement=replacement.replace(expression,(_,prefix,quote)=>prefix+quote+'1'+quote);
      else replacement=replacement.replace(/\/?>$/,ending=>' '+name+'="1"'+ending);
    }
    return workbook.slice(0,tag.index)+replacement+workbook.slice(tag.index+tag[0].length);
  }
  // calcPr precedes these optional top-level workbook elements in OOXML.
  const following=new Set(['oleSize','customWorkbookViews','pivotCaches','smartTagPr','smartTagTypes','webPublishing','fileRecoveryPr','webPublishObjects','extLst']);
  let depth=0;
  for(const tag of workbook.matchAll(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<\/?[A-Za-z_][\w:.-]*\b[^>]*>/g)){
    if(tag[0].startsWith('<!')||tag[0].startsWith('<?'))continue;
    const closing=tag[0].startsWith('</'),name=/^<\/?([\w:.-]+)/.exec(tag[0])[1];
    if(depth===1&&((closing&&name==='workbook')||(!closing&&following.has(name)))){
      return workbook.slice(0,tag.index)+'<calcPr fullCalcOnLoad="1" forceFullCalc="1"/>'+workbook.slice(tag.index);
    }
    if(closing)depth--;else if(!tag[0].endsWith('/>'))depth++;
  }
  fail('Workbook calculation settings cannot be inserted safely.');
}
function rebuild(zip,parts) {
  const locals=[],central=[],offsets=new Map(),changed=new Map();let position=0;
  for(const e of zip.physical){
    offsets.set(e.name,position);let local=e.localRecord;
    if(parts.has(e.name)){
      const newData=parts.get(e.name);
      const compressed=e.method===0?newData:deflateRawSync(newData),crc=crc32(newData),header=Buffer.from(e.localRecord.subarray(0,e.dataStart-e.localOffset));
      header.writeUInt16LE(e.flags&~8,6);header.writeUInt32LE(crc,14);header.writeUInt32LE(compressed.length,18);header.writeUInt32LE(newData.length,22);
      local=Buffer.concat([header,compressed]);changed.set(e.name,{crc,compressedSize:compressed.length,uncompressedSize:newData.length,flags:e.flags&~8});
    }
    locals.push(local);position+=local.length;
  }
  const centralOffset=position;
  for(const e of zip.entries){
    const c=Buffer.from(e.central);c.writeUInt32LE(offsets.get(e.name),42);
    if(changed.has(e.name)){const value=changed.get(e.name);c.writeUInt16LE(value.flags,8);c.writeUInt32LE(value.crc,16);c.writeUInt32LE(value.compressedSize,20);c.writeUInt32LE(value.uncompressedSize,24);}
    central.push(c);position+=c.length;
  }
  const end=Buffer.from(zip.endRecord);end.writeUInt32LE(position-centralOffset,12);end.writeUInt32LE(centralOffset,16);
  return Buffer.concat([...locals,...central,end]);
}
function mask(model,cells) {
  let text=model.text;for(const cell of cells.map(c=>model.cells.get(c)).sort((a,b)=>b.start-a.start))text=text.slice(0,cell.start)+'<TARGET '+cell.cell+'>'+text.slice(cell.end);
  return text;
}
export async function patchXlsxCells(input,output,{sheet,changes,inputSha256}) {
  if(path.resolve(input).toLowerCase()===path.resolve(output).toLowerCase())fail('Corrections must be staged in a new workbook, never written over the input.');
  if(!Array.isArray(changes)||!changes.length||changes.length>10000||changes.some(c=>!c||typeof c!=='object')||new Set(changes.map(c=>c.cell)).size!==changes.length)fail('Choose distinct numeric cell changes.');
  const {bytes,zip}=await readInput(input),model=sheetModel(zip,sheet);
  if(inputSha256&&hash(bytes)!==String(inputSha256).toUpperCase())fail('Workbook changed after the correction preview.');
  let patched=model.text;
  const edits=changes.map(change=>{
    const info=describe(zip,model,change.cell);
    if(!info.editable)fail(change.cell+': '+info.reason);
    if(!Object.hasOwn(change,'before')||info.value!==change.before)fail(change.cell+': coordinate changed after the correction preview.');
    const item=model.cells.get(change.cell);return {...change,item,replacement:numericPatch(item,change.after)};
  });
  for(const edit of [...edits].sort((a,b)=>b.item.start-a.item.start))patched=patched.slice(0,edit.item.start)+edit.replacement+patched.slice(edit.item.end);
  const parts=new Map([[model.worksheetPart,Buffer.from(patched,'utf8')]]),permittedRelatedParts=[];
  const workbook=model.calculation.hasFormulas?requestRecalculation(model.workbookText):model.workbookText;
  if(workbook!==model.workbookText){parts.set('xl/workbook.xml',Buffer.from(workbook,'utf8'));permittedRelatedParts.push('xl/workbook.xml');}
  const result=rebuild(zip,parts),verified=archive(result),next=sheetModel(verified,sheet);
  for(const e of zip.entries)if(!parts.has(e.name)&&!e.localRecord.equals(verified.byName.get(e.name)?.localRecord))fail('An unrelated workbook ZIP member changed.');
  if(next.workbookText!==workbook)fail('Workbook settings outside the permitted recalculation flags changed.');
  if(mask(model,changes.map(c=>c.cell))!==mask(next,changes.map(c=>c.cell)))fail('Worksheet XML outside selected cells changed.');
  for(const change of changes){const info=describe(verified,next,change.cell);if(info.value!==change.after||!info.editable)fail('Staged numeric-cell verification failed.');}
  // The source may have changed while the ZIP was inspected and patched.
  if(hash(await fs.readFile(input))!==hash(bytes))fail('Workbook changed while corrections were staged.');
  const handle=await fs.open(output,'wx');
  try{await handle.writeFile(result);await handle.sync();}finally{await handle.close();}
  if(hash(await fs.readFile(output))!==hash(result))fail('Staged workbook bytes changed after writing.');
  return {inputSha256:hash(bytes),outputSha256:hash(result),sheet,worksheetPart:model.worksheetPart,changes:changes.map(c=>({cell:c.cell,before:c.before,after:c.after})),
    untouchedPartsVerified:true,outsideTargetXmlVerified:true,permittedRelatedParts,calculationSettingsVerified:true,
    requiresRecalculation:model.calculation.requiresRecalculation,recalculationRequired:model.calculation.hasFormulas,
    recalculateOnNextExcelOpen:model.calculation.hasFormulas,calculation:next.calculation};
}
