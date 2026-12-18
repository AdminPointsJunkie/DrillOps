import {layerColumns,planUpdates} from './spreadsheet-link.js';
import {relatedTables,recordsOf} from './related-rows.js';

const idOf=value=>String(value??'').trim();
const normal=s=>s.toLowerCase().replace(/[\s_-]/g,'');
const reserved=key=>/^(_fieldmaps_|__proto__$|prototype$|constructor$)/i.test(key.trim());

export function inspectJoin(layer,data,o,fields=layer?.fc?layerColumns(layer):[]){
 if(!layer?.fc||!data.fields.includes(o.rowKey)||!fields.includes(o.featureKey))
  throw Error('Choose a layer and two matching ID columns.');
 const groups=new Map(),targets=new Set();
 let blanks=0,repeated=0,matchedRows=0,matched=0,duplicateTarget=false;
 for(const row of data.rows){
  const id=idOf(row[o.rowKey]);
  if(!id){blanks++;continue;}
  if(!groups.has(id))groups.set(id,[]);
  const rows=groups.get(id);
  rows.push(row);if(rows.length===2)repeated++;
 }
 for(const feature of layer.fc.features){
  const id=idOf(feature.properties?.[o.featureKey]);if(!id)continue;
  if(targets.has(id))duplicateTarget=true;
  targets.add(id);
  if(groups.has(id)){matched++;matchedRows+=groups.get(id).length;}
 }
 const name=idOf(o.name),prior=relatedTables(layer.fc).find(t=>t.name===name);
 const records=o.joinMode==='records'||(!o.joinMode&&(repeated>0||!!prior));
 return {groups,matched,matchedRows,blanks,repeated,duplicateTarget,records,prior,name};
}

export function joinFields(layer,data,o){
 const existing=new Set(layerColumns(layer)),all=new Set();
 for(const f of layer.fc.features)for(const key of Object.keys(f.properties||{}))all.add(key);
 return data.fields.filter(key=>key!==o.rowKey&&normal(key)!==normal(o.featureKey)&&!key.trim().startsWith('_')&&
  !reserved(key)&&(!all.has(key)||existing.has(key))).map(key=>({key,existing:existing.has(key)}));
}

export function planJoin(layer,data,o){
 const info=inspectJoin(layer,data,o);
 const {groups,name,prior,matched,records,duplicateTarget,repeated}=info;
 if(!matched)throw Error('No matching IDs. Check the spreadsheet and layer columns.');
 if(duplicateTarget)throw Error('Choose a unique layer ID so each spreadsheet row matches one feature.');
 if(data.fields.some(reserved))throw Error('Rename reserved spreadsheet columns before joining.');
 if(!records){
  if(repeated)throw Error('Repeated spreadsheet IDs need “Keep all matching rows”.');
  const columns=joinFields(layer,data,o).filter(f=>!o.exclude?.includes(f.key)).map(({key})=>[key,key]);
  const plan=planUpdates(layer,data,{layerKey:o.featureKey,rowKey:o.rowKey,columns});
  return {fc:plan.fc,changed:plan.changed,matched,columns};
 }
 if(o.live)throw Error('Live links need one row per ID. Drop the file again to refresh related rows.');
 if(!name||name.length>160)throw Error('Enter a related table name of up to 160 characters.');
 if(prior&&(prior.layerKey!==o.featureKey||prior.rowKey!==o.rowKey))
  throw Error('This table uses other ID columns. Choose a different table name or match its IDs.');
 let changed=0;
 const features=layer.fc.features.map(feature=>{
  const rows=groups.get(idOf(feature.properties?.[o.featureKey]));
  if(!rows)return feature;
  const tables=recordsOf(feature).filter(t=>t.name!==name);
  tables.push({name,layerKey:o.featureKey,rowKey:o.rowKey,rows});
  changed++;
  return {...feature,properties:{...feature.properties,_fieldmaps_joins:tables}};
 });
 return {fc:{...layer.fc,features},changed,matched,table:name};
}
