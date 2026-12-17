import {readSpecial} from './file-readers.js';
import {normaliseDate} from './field-expression.js';

export function linkable(layer){
 return layer?.saved && layer.kind==='vector' && !!layer.fc?.features?.length && !layer.metadata?.annotation && !layer.metadata?.cloud_dem;
}
const allowed=name=>typeof name==='string' && name.trim() && !name.trim().startsWith('_') && !['constructor','prototype'].includes(name.trim());
export function layerColumns(layer){
 const names=new Set(),objects=new Set();
 for(const feature of layer.fc.features)for(const [name,value] of Object.entries(feature.properties||{})){
  if(allowed(name))names.add(name);
  if(value!=null&&typeof value==='object')objects.add(name);
 }
 return [...names].filter(name=>!objects.has(name));
}

export async function readSheets(file,link){
 if(link?.header){
  const {workbookSources}=await import('./workbook.js');
  const sources=await workbookSources(file);
  const source=sources.find(s=>s.sheet===link.sheet&&s.table===link.table);
  if(!source)throw Error('The linked sheet or table is missing. Choose another file.');
  return [source.read(source.table?source.header:link.header)];
 }
 if(!/\.(xlsx|xlsm|xls|ods|csv|tsv)$/i.test(file.name))throw Error('Choose an Excel, CSV or TSV file.');
 if(file.size>50*1024*1024)throw Error('Choose a file under 50 MB.');
 const sheets=await readSpecial(file);
 if(!sheets.length||sheets.some(s=>s.rowIssues?.some(Boolean)))throw Error('Check the column count and quoting in the spreadsheet.');
 return sheets.map(s=>({...s,sheet:s.layerName||''}));
}

function typedValue(value,type,previous,field){
 if(value==null||String(value).trim()==='')return undefined;
 const invalid=()=>{throw Error(`Check the value for “${field}”. It must match the layer field type.`);};
 if(typeof value==='object')invalid();
 switch(type||typeof previous){
  case 'integer': case 'number': {
   const n=Number(value);
   if(typeof value==='boolean'||!Number.isFinite(n)||(type==='integer'&&!Number.isSafeInteger(n)))invalid();
   return n;
  }
  case 'boolean':
   if(!/^(true|false)$/i.test(String(value).trim()))invalid();
   return String(value).trim().toLowerCase()==='true';
  case 'date': return normaliseDate(String(value).replace(/T00:00:00\.000Z$/,''));
  case 'string': case 'text': return String(value);
  default: return value;
 }
}

function matchId(value){return String(value??'').trim();}
function indexRows(items,properties,key,label){
 const byId=new Map();
 for(const item of items){
  const fields=properties(item),id=matchId(fields?.[key]);
  if(!id)continue;
  if(byId.has(id))throw Error(`Duplicate ID “${id}” in the ${label}. Choose a unique match column.`);
  byId.set(id,item);
 }
 return byId;
}

// Joining never changes geometry, IDs or rows. The new collection shares untouched features.
export function planUpdates(layer,sheet,{layerKey,rowKey,columns}){
 const fields=layerColumns(layer);
 if(!fields.includes(layerKey)||!sheet.fields.includes(rowKey))throw Error('Check the two match columns.');
 if(!columns.length)throw Error('Choose at least one column to update.');
 const used=new Set();
 for(const [from,to] of columns){
  if(!sheet.fields.includes(from)||!allowed(from)||!allowed(to)||to===layerKey||from===rowKey||(!fields.includes(to)&&to!==from))
   throw Error(`Check the mapping for “${from}”.`);
  if(used.has(to))throw Error(`Choose only one source for “${to}”.`);
  used.add(to);
 }
 const rows=indexRows(sheet.rows,r=>r,rowKey,'spreadsheet');
 const targets=indexRows(layer.fc.features,f=>f.properties,layerKey,'layer');
 const changes=new Map(),baseline=[],result=[];
 let matched=0;
 for(const [id,feature] of targets){
  const row=rows.get(id);
  if(!row)continue;
  matched++;
  const props=feature.properties,patch={};
  for(const [from,to] of columns){
   const old=props[to];
   if(old!=null&&typeof old==='object')throw Error(`Cannot replace structured field “${to}”.`);
   const value=typedValue(row[from],layer.metadata?.field_types?.[to],old,to);
   if(value===undefined)continue;
   if(old!==value)patch[to]=value;
  }
  if(Object.keys(patch).length)changes.set(feature,{...feature,properties:{...props,...patch}});
 }
 if(!matched)throw Error('No matching IDs. Check the worksheet and match columns.');
 // Compare the mapped layer values to the last successful check, even after reopening.
 // Do not overwrite intervening edits made by another editor without review.
 for(const [id,feature] of targets){
  const next=changes.get(feature)||feature;
  baseline.push([id,...columns.map(([,to])=>feature.properties[to])]);
  result.push([id,...columns.map(([,to])=>next.properties[to])]);
 }
 const fc={...layer.fc,features:layer.fc.features.map(f=>changes.get(f)||f)};
 return {fc,matched,changed:changes.size,skipped:sheet.rows.length-matched,baseline,result};
}

export async function fingerprint(values){
 values.sort(([a],[b])=>a<b?-1:a>b?1:0);
 const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(values)));
 return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
}

// FileSystemFileHandle is structured-cloned by IndexedDB, never included in a layer payload.
export function linkStore(factory=globalThis.indexedDB){
 let ready;
 async function run(mode,operation){
  ready??=new Promise((resolve,reject)=>{
   const request=factory.open('drillops-spreadsheet-links',1);
   request.onupgradeneeded=()=>request.result.createObjectStore('links');
   request.onsuccess=()=>resolve(request.result);
   request.onerror=()=>reject(request.error);
  });
  const db=await ready;
  return new Promise((resolve,reject)=>{
   const tx=db.transaction('links',mode),request=operation(tx.objectStore('links'));
   tx.oncomplete=()=>resolve(request.result);
   tx.onabort=()=>reject(tx.error||Error('Could not save this link in the browser.'));
  });
 }
 return {
  get:(scope,id)=>run('readonly',s=>s.get([scope,id])),
  save:(scope,id,link)=>run('readwrite',s=>s.put(link,[scope,id])),
  remove:(scope,id)=>run('readwrite',s=>s.delete([scope,id])),
  list:scope=>run('readonly',s=>s.getAll(IDBKeyRange.bound([scope],[scope,[]])))
 };
}
