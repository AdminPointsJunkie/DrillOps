import {encodeTable,tableCollection,linkedColumns} from './workbook.js';
import {joinRows} from './table-join.js';
import {validateCollection} from './geo.js';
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
  const target=layers.find(l=>l.id===o.target);
  if(!target?.fc)throw Error('The join layer is no longer available.');
  const joined=joinRows(target.fc,data.rows,o.featureKey,o.rowKey);
  fc=joined.fc;
  for(const feature of fc.features){
   delete feature.id;
   for(const name of Object.keys(feature.properties||{}))if(name.startsWith('_fieldmaps_'))delete feature.properties[name];
  }
  bounds=validateCollection(fc);
 }else{
  ({fc,bounds}=await convert({...data,layerName:undefined},{x:o.x,y:o.y,crs:o.crs,skipInvalid:o.skipInvalid},progress));
 }
 const crs=o.mode==='table'?'None':o.mode==='join'?'EPSG:4326':o.crs;
 return {id:crypto.randomUUID(),name:o.name.trim(),kind:'vector',opacity:.85,visible:true,source_crs:crs,crsLabel:crs,
  vertical_datum:'Unknown',metadata,files:[],fc,bounds,saved:false,feature_count:fc.features.length};
}
export async function openWorkbook(file,context){
 const {pickWorkbook}=await import('./workbook-dialog.js');
 const handle=await handles.get(file);
 await pickWorkbook(file,{...context,handle,importItems:async(selected,fileHandle,progress)=>{
  const layers=[];
  for(const choice of selected){
   progress('Preparing '+choice.options.name+'…');
   const layer=await prepareLayer(choice,context.layers,context.convert,progress);
   if(!context.valid())throw Error('Map changed. Reopen the spreadsheet.');
   layers.push(layer);
  }
  const group=layers.length>1?{id:crypto.randomUUID(),name:file.name.replace(/\.[^.]+$/,''),visible:true,collapsed:false,children:[]}:null;
  const warnings=[];
  for(const [i,layer] of layers.entries()){
   if(!context.valid()){warnings.push('Map changed. Remaining sheets were skipped.');break;}
   const {data,options:o}=selected[i];
   try{
    await context.add(layer,group,progress);
    if(o.live){
     const join=o.mode==='join';
     await context.link(layer,{handle:fileHandle,sheet:data.sheet,header:data.header,table:data.table,stamp:fileStamp(file),
      layerKey:join?o.featureKey:o.key,rowKey:join?o.rowKey:o.key,columns:linkedColumns(data,o)},data);
    }
   }catch(e){warnings.push(layer.name+' · '+(layer.saved?'Saved. Check the live link or layer. ':'Save needs attention. ')+(e.message||String(e)));}
  }
  if(context.valid())context.finish(layers,warnings);
 }});
}
