import {readSpecial,ROW_LIMIT,tableItem} from './file-readers.js';
import {analyzeCSVRows} from './geo.js';

export const spreadsheetFile=file=>/\.(xlsx|xlsm|xls|ods|csv|tsv)$/i.test(file.name);
const text=v=>String(v??'').trim();
export function guessPlacement(fields,project={}){
 const x=fields.find(k=>/^(lon|lng|longitude|easting|x)$/i.test(k.trim()));
 const y=fields.find(k=>/^(lat|latitude|northing|y)$/i.test(k.trim()));
 const geographic=x&&y&&/^(lon|lng|longitude)$/i.test(x.trim())&&/^lat(itude)?$/i.test(y.trim());
 return {mode:x&&y?'coordinates':'table',x:x||fields[0],y:y||fields[1],crs:geographic?'EPSG:4326':project?.default_crs||''};
}

// Resolve Excel table definitions through the workbook's own relationships. Never fetch external targets.
function excelTables(book){
 if(!book.files||!globalThis.DOMParser)return [];
 const read=(path,tag)=>{
  const raw=book.files[path]?.content;
  if(!raw)return [];
  const doc=new DOMParser().parseFromString(new TextDecoder().decode(raw),'application/xml');
  return [...doc.getElementsByTagNameNS('*',tag)];
 };
 function targets(path){
  const rel=path.replace(/([^/]+)$/,'_rels/$1.rels');
  return new Map(read(rel,'Relationship').filter(r=>r.getAttribute('TargetMode')!=='External').map(r=>{
   const url=new URL(r.getAttribute('Target'),'https://workbook.invalid/'+path);
   return [r.getAttribute('Id'),url.origin==='https://workbook.invalid'?url.pathname.slice(1):''];
  }));
 }
 const paths=targets('xl/workbook.xml'),out=[];
 for(const sheet of read('xl/workbook.xml','sheet')){
  const path=paths.get(sheet.getAttribute('r:id'));
  if(!path)continue;
  for(const target of targets(path).values()){
   if(!target.startsWith('xl/tables/'))continue;
   const [table]=read(target,'table');
   if(!table)continue;
   const name=table.getAttribute('displayName'),ref=table.getAttribute('ref');
   if(name&&ref&&table.getAttribute('headerRowCount')!=='0')out.push({sheet:sheet.getAttribute('name'),table:name,ref,totals:Number(table.getAttribute('totalsRowCount')||0)});
  }
 }
 return out;
}

export async function workbookSources(file){
 if(file.size>50*1024*1024)throw Error('Choose a workbook under 50 MB.');
 if(/\.(csv|tsv)$/i.test(file.name)){
  const [data]=await readSpecial(file);
  return [{sheet:'',label:file.name,count:data.count,read:()=>({...data,sheet:''})}];
 }
 const XLSX=await import('xlsx'),format=file.name.split('.').pop().toUpperCase();
 const book=XLSX.read(await file.arrayBuffer(),{type:'array',cellDates:true,sheetRows:ROW_LIMIT+2,bookFiles:/^XLS[XM]$/.test(format)});
 const tables=excelTables(book),sources=[];
 for(const [i,sheet] of book.SheetNames.entries()){
  const ws=book.Sheets[sheet];
  if(!ws?.['!ref'])continue;
  const hidden=!!book.Workbook?.Sheets?.[i]?.Hidden;
  for(const part of [{ref:ws['!fullref']||ws['!ref']},...tables.filter(t=>t.sheet===sheet)]){
   const range=XLSX.utils.decode_range(part.ref);range.e.r-=part.totals||0;
   const count=range.e.r-range.s.r,header=range.s.r+1;
   const label=part.table||sheet;
   function read(start=header){
    if(!Number.isInteger(start)||start<header||start>range.e.r)throw Error('Choose a header row above the data.');
    if(range.e.r-start+1>ROW_LIMIT||range.e.r>ROW_LIMIT+1)throw Error('Split this worksheet into at most 20,000 rows.');
    if((range.e.c-range.s.c+1)*(range.e.r-start+2)>3000000)throw Error('Reduce the used range in this worksheet before importing.');
    const rows=XLSX.utils.sheet_to_json(ws,{range:{s:{r:start-1,c:range.s.c},e:range.e},defval:null});
    const data=tableItem(label,rows,[],format,sheet);
    return {...data,sheet,table:part.table,header:start};
   }
   sources.push({sheet,label,table:part.table,hidden,header,count,read});
  }
 }
 if(!sources.length)throw Error('This workbook has no worksheets with data.');
 return sources;
}

export function validateChoice(data,options,targets){
 const {mode,x,y,crs,skipInvalid,key,live}=options;
 if(!text(options.name))throw Error('Enter a layer name.');
 if(data.rowIssues?.some(Boolean))throw Error('Fix the malformed spreadsheet rows before importing.');
 if(data.fields.some(f=>/^(_fieldmaps_|__proto__$|prototype$|constructor$)/i.test(f)))throw Error('Rename reserved column headings before importing.');
 if(mode==='coordinates'){
  if(!x||!y||x===y)throw Error('Choose different X and Y columns.');
  if(!/^EPSG:\d+$/i.test(crs))throw Error('Choose a coordinate system or enter an EPSG code.');
  const report=analyzeCSVRows(data.rows,x,y,{geographic:/^EPSG:4326$/i.test(crs)});
  if(!report.fc.features.length)throw Error('No usable coordinates. Check X, Y and the coordinate system.');
  if(!skipInvalid&&report.issues.length)throw Error(`${report.issues.length} invalid coordinate rows. Check the columns or enable Skip invalid rows.`);
 }
 if(mode==='join'){
  const layer=targets.find(l=>l.id===options.target);
  if(!layer||!options.featureKey||!options.rowKey)throw Error('Choose a layer and two match columns.');
  const ids=new Set(data.rows.map(r=>text(r[options.rowKey])).filter(Boolean));
  if(!layer.fc.features.some(f=>ids.has(text(f.properties?.[options.featureKey]))))throw Error('No matching IDs in this layer.');
 }
 if(live){
  const source=mode==='join'?options.rowKey:key;
  if(!source||!data.fields.includes(source))throw Error('Choose an ID for the live link.');
  const ids=data.rows.map(r=>text(r[source]));
  if(ids.includes('')||new Set(ids).size!==ids.length)throw Error('Live links need unique IDs with no blanks.');
  if(mode==='join'){
   const matches=targets.find(l=>l.id===options.target).fc.features.map(f=>text(f.properties?.[options.featureKey])).filter(Boolean);
   if(new Set(matches).size!==matches.length)throw Error('The layer match column must be unique for live links.');
  }
  if(!linkedColumns(data,options).length)throw Error('Choose an ID with at least one other attribute to update.');
 }
}
export function linkedColumns(data,options){
 const join=options.mode==='join',source=join?options.rowKey:options.key;
 return data.fields.filter(f=>f!==source&&!f.startsWith('_')&&(options.mode!=='coordinates'||(f!==options.x&&f!==options.y)))
  .map(f=>[f,join?'table_'+f:f]);
}
export function encodeTable(fc){
 const fields=[...new Set(fc.features.flatMap(f=>Object.keys(f.properties)))];
 return {fields,rows:fc.features.map(f=>fields.map(k=>f.properties[k]??null)),revision:crypto.randomUUID()};
}
export function tableCollection(rows){
 return {type:'FeatureCollection',features:rows.map((properties,index)=>({type:'Feature',id:index+1,geometry:null,properties}))};
}
export function restoreTable(layer){
 const table=layer.metadata?.spreadsheet_table;
 if(!table)return;
 layer.fc=tableCollection(table.rows.map(row=>Object.fromEntries(table.fields.map((k,i)=>[k,row[i]]))));
 layer.feature_count=table.rows.length;
}
