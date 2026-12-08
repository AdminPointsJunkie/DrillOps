import {parseCadComparison} from './cad-empty-blocks.mjs';

// A no-change AutoCAD DXF export of the Carborough source proved that this
// specific generated GUID can change on open. Its identity, complete remaining
// BLOCK_RECORD content and dynamic definition graph must still match exactly.
const APP = 'AcDbDynamicBlockGUID';
const GUID = /^\{[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}\}$/i;
const one = (record, code) => {
  const pairs=record.groups.filter(p=>p.code===code);
  if(pairs.length!==1)throw new Error('Dynamic block identity is missing or duplicated.');
  return pairs[0];
};
const handle=value=>{
  const text=value.trim().toUpperCase();
  if(!/^[A-F0-9]+$/.test(text)||/^0+$/.test(text))throw new Error('Dynamic block has an invalid handle.');
  return text;
};
const referenceCode=code=>(code>=320&&code<=369)||(code>=390&&code<=399)||code===480||code===481||code===1005;
function appFields(record,name){
  const positions=record.groups.flatMap((p,i)=>p.code===1001&&p.value===name?[i]:[]);
  if(positions.length!==1)throw new Error('Dynamic block XData application is missing or duplicated.');
  const start=positions[0]+1,end=record.groups.findIndex((p,i)=>i>=start&&p.code===1001);
  return record.groups.slice(start,end<0?undefined:end);
}
function descriptor(record){
  const name=one(record,2).value,id=handle(one(record,5).value),fields=appFields(record,APP),trueName=appFields(record,'AcDbDynamicBlockTrueName');
  if(!name||name.startsWith('*')||fields.length!==1||fields[0].code!==1000||!GUID.test(fields[0].value))throw new Error('Dynamic block GUID must be one validated generated GUID value.');
  if(trueName.length!==1||trueName[0].code!==1000||trueName[0].value!==name)throw new Error('Dynamic block true name does not match its stable identity.');
  const starts=record.groups.flatMap((p,i)=>p.code===102&&p.value==='{ACAD_XDICTIONARY'?[i]:[]);
  if(starts.length!==1)throw new Error('Dynamic block extension dictionary is missing or duplicated.');
  const at=starts[0];
  if(record.groups[at+1]?.code!==360||record.groups[at+2]?.code!==102||record.groups[at+2]?.value!=='}')throw new Error('Dynamic block extension dictionary structure is unsupported.');
  return {record,name,id,guid:fields[0],root:handle(record.groups[at+1].value)};
}
function indexHandles(snapshot){
  const result=new Map();
  for(const record of snapshot.records){
    if(record.section==='HEADER')continue;
    for(const pair of record.groups.filter(p=>p.code===5||p.code===105)){
      const id=pair.value.trim().toUpperCase(),matches=result.get(id)||[];matches.push(record);result.set(id,matches);
    }
  }return result;
}
function definitionGraph(index,root){
  const result=new Map(),pending=[root];
  while(pending.length){
    const id=pending.pop();if(result.has(id))continue;
    const matches=index.get(id);
    if(matches?.length!==1)throw new Error('Dynamic block definition has a missing or ambiguous handle reference.');
    const record=matches[0];result.set(id,record);
    for(const pair of record.groups){
      // Owner links point out of the definition. They remain part of the exact
      // record comparison; only outward content/pointer links are traversed.
      if(pair.code===330||!referenceCode(pair.code))continue;
      const next=pair.value.trim().toUpperCase();if(/^0+$/.test(next))continue;
      pending.push(handle(next));
    }
  }return result;
}
const recordSignature=record=>JSON.stringify([record.section,record.type,record.groups.map(p=>[p.code,p.value])]);
function sameGraph(beforeIndex,afterIndex,root){
  const a=definitionGraph(beforeIndex,root),b=definitionGraph(afterIndex,root);
  if(a.size!==b.size||[...a].some(([id,r])=>!b.has(id)||recordSignature(r)!==recordSignature(b.get(id))))throw new Error('Dynamic block definition graph changed outside the selected collar POINT.');
  return a.size;
}
function guidTokens(text){
  const core=text.slice(1,-1).toUpperCase(),compact=core.replaceAll('-','');
  const reverse=hex=>hex.match(/../g).reverse().join('');
  const littleEndian=reverse(compact.slice(0,8))+reverse(compact.slice(8,12))+reverse(compact.slice(12,16))+compact.slice(16);
  return [core,compact,littleEndian,...[text.toUpperCase(),text.toLowerCase(),core,core.toLowerCase()].map(s=>Buffer.from(s,'utf16le').toString('hex').toUpperCase())];
}
function noExternalGuid(snapshot,entry,tokens){
  for(const record of snapshot.records){
    let binary='';
    for(const pair of record.groups){
      if(pair===entry.guid)continue;
      const text=pair.value.toUpperCase();
      if(tokens.some(token=>text.includes(token)))throw new Error('Dynamic block GUID is referenced outside its generated XData field.');
      if(pair.code>=310&&pair.code<=319)binary+=text;else{
        if(tokens.some(token=>binary.includes(token)))throw new Error('Dynamic block GUID has an external binary reference.');
        binary='';
      }
    }
    if(tokens.some(token=>binary.includes(token)))throw new Error('Dynamic block GUID has an external binary reference.');
  }
}

export function canonicalDynamicBlockGuids(beforeText,afterText){
  const before=parseCadComparison(beforeText),after=parseCadComparison(afterText),beforeIndex=indexHandles(before),afterIndex=indexHandles(after),normalizedBlocks=[];
  const candidates=before.records.filter(r=>r.section==='TABLES'&&r.type==='BLOCK_RECORD'&&r.groups.some(p=>p.code===1001&&p.value===APP));
  for(const record of candidates){
    const identity=handle(one(record,5).value),matches=afterIndex.get(identity);
    if(matches?.length!==1||beforeIndex.get(identity)?.length!==1)throw new Error('Dynamic block identity is missing or ambiguous after saving.');
    const next=matches[0];
    if(next.section!=='TABLES'||next.type!=='BLOCK_RECORD')throw new Error('Dynamic block record changed type or section.');
    if(recordSignature(record)===recordSignature(next))continue;
    const a=descriptor(record),b=descriptor(next);
    if(a.guid.value===b.guid.value)continue;
    const signature=entry=>JSON.stringify(entry.record.groups.map(p=>[p.code,p===entry.guid?'GENERATED_DYNAMIC_BLOCK_GUID':p.value]));
    if(a.id!==b.id||a.name!==b.name||a.root!==b.root||signature(a)!==signature(b))throw new Error('Dynamic block identity or non-GUID XData changed.');
    const tokens=[...new Set([...guidTokens(a.guid.value),...guidTokens(b.guid.value)])];noExternalGuid(before,a,tokens);noExternalGuid(after,b,tokens);
    const definitionObjectsVerified=sameGraph(beforeIndex,afterIndex,a.root);
    after.lines[b.guid.line]=a.guid.value;
    normalizedBlocks.push({handle:a.id,name:a.name,definitionObjectsVerified});
  }
  return {beforeText,afterText:normalizedBlocks.length?after.lines.join(after.newline):afterText,normalizedCount:normalizedBlocks.length,normalizedBlocks};
}
