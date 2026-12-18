// Related records stay with the original feature through saves, edits and publishing.
const summaries=new WeakMap();
export function recordsOf(feature){
 const tables=feature?.properties?._fieldmaps_joins;
 if(!Array.isArray(tables))return [];
 return tables.filter(t=>typeof t?.name==='string'&&typeof t.rowKey==='string'&&Array.isArray(t.rows));
}
export function relatedTables(fc){
 if(!fc)return [];
 if(summaries.has(fc))return summaries.get(fc);
 const tables=new Map();
 for(const feature of fc.features)for(const {name,layerKey,rowKey,rows} of recordsOf(feature)){
  if(!tables.has(name))tables.set(name,{name,layerKey,rowKey,fields:new Set([rowKey]),count:0});
  const entry=tables.get(name);
  for(const row of rows){
   if(!row||typeof row!=='object')continue;
   entry.count++;
   for(const key of Object.keys(row))entry.fields.add(key);
  }
 }
 const result=Array.from(tables.values(),t=>({...t,fields:[...t.fields]}));
 summaries.set(fc,result);
 return result;
}
export function rowsFor(feature,name){
 return recordsOf(feature).find(t=>t.name===name)?.rows||[];
}

// Keep a long series of samples readable even on a phone.
export function appendRelatedInfo(element,feature,doc){
 for(const group of recordsOf(feature)){
  if(!group.rows.length)continue;
  const details=doc.createElement('details'),summary=doc.createElement('summary'),body=doc.createElement('table');
  summary.textContent=group.name+' · '+group.rows.length+(group.rows.length===1?' row':' rows');
  details.append(summary);
  const draw=index=>{
   body.replaceChildren();
   for(const [key,value] of Object.entries(group.rows[index]||{})){
    if(value==null||value==='')continue;
    const tr=body.insertRow();
    tr.insertCell().textContent=key;tr.insertCell().textContent=String(value);
   }
  };
  if(group.rows.length>1){
   const select=doc.createElement('select');
   select.setAttribute('aria-label',group.name+' record');
   for(let i=0;i<group.rows.length;i++){
    const option=doc.createElement('option');
    option.textContent='Record '+(i+1)+' of '+group.rows.length;
    select.append(option);
   }
   select.onchange=()=>draw(select.selectedIndex);
   details.append(select);
  }
  draw(0);details.append(body);element.append(details);
 }
}
