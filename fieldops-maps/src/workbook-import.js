import {encodeTable,tableCollection,linkedColumns} from './workbook.js';
import {planJoin} from './workbook-join.js';
import {fileStamp} from './spreadsheet-sync.js';

const handles=new WeakMap();
// The drag store is only readable during the drop event. Capture the promise before any awaits.
export function rememberDrop(transfer){
 const files=Array.from(transfer.files);
 const items=Array.from(transfer.items||[]).filter(i=>i.kind==='file');
 for(const [i,file] of files.entries()){
  try{
   const handle=items[i]?.getAsFileSystemHandle?.();
   if(handle)handles.set(file,handle.catch(()=>null));
  }catch{/* One-time imports also work without file handles. */}
 }
 return files;
}
export async function prepareLayer({data,options:o},layers,convert,progress){
 let fc,bounds=null;
 const metadata={format:data.format,source_layer:data.sheet,source_table:data.table};
 if(o.mode==='table'){
  fc=tableCollection(data.rows);
  metadata.spreadsheet_table=encodeTable(fc);
 }else if(o.mode==='join'){
  throw Error('Join the spreadsheet to its existing layer.');
 }else{
  ({fc,bounds}=await convert({...data,layerName:undefined},{x:o.x,y:o.y,crs:o.crs,skipInvalid:o.skipInvalid},progress));
 }
 const crs=o.mode==='table'?'None':o.crs;
 return {id:crypto.randomUUID(),name:o.name.trim(),kind:'vector',opacity:.85,visible:true,source_crs:crs,crsLabel:crs,
  vertical_datum:'Unknown',metadata,files:[],fc,bounds,saved:false,feature_count:fc.features.length};
}
// Prepare every selected sheet before touching the map. Multiple joins to one
// layer share a single save, even when the workbook also creates new layers.
export async function importSelection(selected,file,fileHandle,context,progress){
 const additions=[],updates=new Map(),warnings=[],completed=[];
 const assertCurrent=()=>{if(!context.valid())throw Error('Map changed. Reopen the spreadsheet.');};
 const link=(data,keys)=>({handle:fileHandle,sheet:data.sheet,header:data.header,table:data.table,stamp:fileStamp(file),...keys});
 for(const item of selected){
  assertCurrent();
  const {data,options:o}=item;
  progress('Preparing '+o.name+'…');
  if(o.mode!=='join'){
   const layer=await prepareLayer(item,context.layers,context.convert,progress);
   const options=o.live?link(data,{layerKey:o.key,rowKey:o.key,columns:linkedColumns(data,o)}):null;
   additions.push({layer,options,data});
   continue;
  }
  const layer=context.layers.find(l=>l.id===o.target);
  if(!layer?.fc)throw Error('The join layer is no longer available.');
  const update=updates.get(layer)||{layer,original:layer.fc,fc:layer.fc,changed:false,tables:new Set(),fields:new Set()};
  const plan=planJoin({...layer,fc:update.fc},data,o);
  if(plan.table){
   if(update.tables.has(plan.table))throw Error('Use separate names for related tables in this import.');
   update.tables.add(plan.table);
  }
  for(const [,field] of plan.columns||[]){
   if(update.fields.has(field))throw Error('More than one sheet updates “'+field+'”. Choose the column on just one sheet.');
   update.fields.add(field);
  }
  if(o.live){
   if(update.options||!layer.saved||await context.linked(layer))throw Error('A layer can have one live link. Check the existing link or turn off Spreadsheet live link.');
   update.options=link(data,{layerKey:o.featureKey,rowKey:o.rowKey,columns:plan.columns});update.data=data;
  }
  update.fc=plan.fc;
  update.changed||=!!plan.changed;
  updates.set(layer,update);
 }
 assertCurrent();
 const group=additions.length>1?{id:crypto.randomUUID(),name:file.name.replace(/\.[^.]+$/,''),visible:true,collapsed:false,children:[]}:null;
 for(const item of [...updates.values(),...additions]){
  const {layer,options,data,original}=item;
  if(!context.valid()){warnings.push('Map changed. Remaining sheets were skipped.');break;}
  try{
   if(original){
    if(layer.fc!==original||!context.layers.includes(layer))throw Error('Layer changed. Reopen the spreadsheet.');
    if(item.changed)await context.update(layer,item.fc,progress);
    completed.push(item);
   }else await context.add(layer,group,progress);
  }catch(e){
   if(original&&!completed.length)throw e;
   warnings.push(layer.name+' · '+(e.message||String(e)));continue;
  }
  if(options&&context.valid()){
   try{await context.link(layer,options,data);}
   catch(e){warnings.push(layer.name+' · Saved without a live link. '+(e.message||String(e)));}
  }
 }
 if(context.valid())context.finish(additions.map(a=>a.layer),warnings,completed);
}
export async function openWorkbook(file,context){
 const {pickWorkbook}=await import('./workbook-dialog.js');
 const handle=await handles.get(file);
 await pickWorkbook(file,{...context,handle,importItems:(selected,fileHandle,progress)=>importSelection(selected,file,fileHandle,context,progress)});
}
