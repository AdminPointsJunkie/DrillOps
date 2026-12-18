import {recordsOf,rowsFor,appendRelatedInfo} from './related-rows.js';
import {formatField} from './number-format.js';
import {formatDistance,formatArea} from './display-units.js';
import {attributeFields as readFields,categoryKey} from './attribute-style.js';
const fieldCache=new WeakMap(),categoryCache=new WeakMap(),collator=new Intl.Collator(undefined,{numeric:true});
export function attributeFields(fc){if(!fc)return [];if(!fieldCache.has(fc))fieldCache.set(fc,readFields(fc));return fieldCache.get(fc);}
export const textValue=v=>v==null?'':typeof v==='object'?JSON.stringify(v):String(v);
export const numericValue=v=>v==null||String(v).trim()===''?NaN:Number(v);
export const filterOperators={eq:'equals',ne:'does not equal',contains:'contains',starts:'starts with',gt:'greater than',gte:'at least',lt:'less than',lte:'at most',empty:'is empty',notempty:'is not empty'};
function matchesCondition(properties,c){
  const value=properties?.[c.field],a=textValue(value).toLowerCase(),b=textValue(c.value).toLowerCase();
  switch(c.op){case 'eq':return a===b;case 'ne':return a!==b;case 'contains':return a.includes(b);case 'starts':return a.startsWith(b);case 'gt':return numericValue(value)>numericValue(c.value);case 'gte':return numericValue(value)>=numericValue(c.value);case 'lt':return numericValue(value)<numericValue(c.value);case 'lte':return numericValue(value)<=numericValue(c.value);case 'empty':return a.trim()==='';case 'notempty':return a.trim()!=='';default:return false;}
}
// Conditions on one related table must hold for the same sample when matching all.
export function matchesFilter(feature,filter,table,record){
 const conditions=filter?.conditions||[];if(!conditions.length)return true;
 const any=filter.match==='any';
 let groups;
 for(const condition of conditions){
  if(!condition.table){
   if(matchesCondition(feature.properties,condition)===any)return any;
   continue;
  }
  groups??=new Map();
  if(!groups.has(condition.table))groups.set(condition.table,[]);
  groups.get(condition.table).push(condition);
 }
 if(groups)for(const [name,tests] of groups){
  const rows=table===name?[record]:rowsFor(feature,name);
  const passes=rows.some(row=>any?tests.some(c=>matchesCondition(row,c)):tests.every(c=>matchesCondition(row,c)));
  if(passes===any)return any;
 }
 return !any;
}
export function relatedTableRows(points,table,filter,field,direction){
 const rows=[];
 for(const point of points)for(const record of rowsFor(point.feature,table)){
  if(matchesFilter(point.feature,filter,table,record))rows.push({...point,record});
 }
 if(field)rows.sort((x,y)=>direction*collator.compare(textValue(x.record[field]),textValue(y.record[field])));
 return rows;
}
export function matchesSearch(feature,term){
 const query=term.toLowerCase(),includes=v=>textValue(v).toLowerCase().includes(query);
 return Object.entries(feature.properties||{}).some(([key,val])=>key==='_fieldmaps_joins'?
  recordsOf(feature).some(t=>t.rows.some(r=>Object.values(r||{}).some(includes))):includes(val));
}
export function featureClass(layer,feature){
 const rules=layer.metadata?.style?.rules;if(!rules||!['categorized','graduated'].includes(rules.mode))return 'all';
 const value=feature.properties?.[rules.field];
 if(rules.mode==='categorized'){if(!categoryCache.has(rules))categoryCache.set(rules,new Set((rules.classes||[]).map(c=>c.key)));const key=categoryKey(value);return categoryCache.get(rules).has(key)?key:'other';}
 const index=(rules.classes||[]).findIndex((c,i)=>numericValue(value)>=c.min&&(numericValue(value)<c.max||(i===rules.classes.length-1&&numericValue(value)<=c.max)));
 return index<0?'other':rules.mode==='categorized'?rules.classes[index].key:`range:${index}`;
}
export function matchesView(layer,feature,view={}){
 return matchesFilter(feature,view.filter)&&!(view.hiddenClasses||[]).includes(featureClass(layer,feature))&&(!view.search||matchesSearch(feature,view.search));
}
export function isPointLayer(layer){
 const features=layer?.fc?.features;
 return layer?.kind==='vector'&&!layer.metadata?.annotation&&!layer.metadata?.cloud_dem&&
  !!features?.length&&features.every(f=>['Point','MultiPoint'].includes(f.geometry?.type));
}
export function legendItems(layer,view={},componentFilter=()=>true){
 const rules=layer.metadata?.style?.rules,base={color:layer.color||'#147d72',symbol:layer.metadata?.style?.symbol||'circle',pointSize:layer.metadata?.style?.pointSize||12};
 const entries=rules&&['categorized','graduated'].includes(rules.mode)?[...(rules.classes||[]).map((c,i)=>({...base,...c,key:rules.mode==='categorized'?c.key:`range:${i}`,label:c.label??`${Number(c.min).toLocaleString()} – ${Number(c.max).toLocaleString()}`})),{...base,key:'other',label:'Other / missing values'}]:[{...base,key:'all',label:rules?.mode==='expression'?'Formula style':layer.name}];
 // A search or component filter may temporarily reduce a class to zero.
 // Only suppress empty point classes when the source itself has no members.
 const counts=new Map();
 for(const f of layer.fc?.features||[]){
  const key=featureClass(layer,f);
  if(!counts.has(key))counts.set(key,0);
  if(componentFilter(layer,f)&&matchesFilter(f,view.filter)&&(!view.search||matchesSearch(f,view.search)))counts.set(key,counts.get(key)+1);
 }
 const points=isPointLayer(layer);
 return entries.filter(c=>!points||counts.has(c.key)).map(c=>({...c,count:counts.get(c.key)||0,visible:!(view.hiddenClasses||[]).includes(c.key)}));
}
export function featureBounds(feature){
 const bounds=[Infinity,Infinity,-Infinity,-Infinity];
 function coords(c){if(!Array.isArray(c))return;if(typeof c[0]==='number'){if(Number.isFinite(c[0])&&Number.isFinite(c[1])){bounds[0]=Math.min(bounds[0],c[0]);bounds[1]=Math.min(bounds[1],c[1]);bounds[2]=Math.max(bounds[2],c[0]);bounds[3]=Math.max(bounds[3],c[1]);}}else c.forEach(coords);}
 function visit(g){if(g?.type==='GeometryCollection')g.geometries.forEach(visit);else coords(g?.coordinates);}visit(feature?.geometry);return Number.isFinite(bounds[0])?bounds:null;
}
export function tableRows(layer,view,{field='',direction=1,search='',bounds=null}={}){
 return (layer.fc?.features||[]).map((feature,index)=>({feature,index})).filter(({feature})=>{
  if(!matchesView(layer,feature,view))return false;
  if(search&&!matchesSearch(feature,search))return false;
  if(bounds){const b=featureBounds(feature);if(!b||b[2]<bounds[0]||b[0]>bounds[2]||b[3]<bounds[1]||b[1]>bounds[3])return false;}return true;
 }).sort((a,b)=>{if(!field)return a.index-b.index;const x=a.feature.properties?.[field],y=b.feature.properties?.[field],nx=numericValue(x),ny=numericValue(y);return direction*(Number.isFinite(nx)&&Number.isFinite(ny)?nx-ny:collator.compare(textValue(x),textValue(y)));});
}
export function displayFields(layer){
 const fields=attributeFields(layer.fc),configured=layer.metadata?.style?.popup?.fields;
 return configured?configured.filter(c=>fields.includes(c.field)&&c.visible!==false):fields.map(field=>({field,label:field,visible:true}));
}
export function featureTitle(layer,feature,index){const key=layer.metadata?.style?.popup?.titleField||attributeFields(layer.fc).find(f=>/^(hole.?id|name|id|label)$/i.test(f));return textValue(feature.properties?.[key])||`${layer.name} · ${index+1}`;}
export function featureInfo(layer,feature,document){
 const el=document.createElement('div');el.className='feature-popup';const table=document.createElement('table');
 for(const {field,label} of displayFields(layer)){const tr=document.createElement('tr');for(const value of [label||field,formatField(layer,field,feature.properties?.[field])||'—']){const td=document.createElement('td');td.textContent=value;tr.append(td);}table.append(tr);}el.append(table);appendRelatedInfo(el,feature,document);return el;
}
const radians=Math.PI/180,R=6371008.8;
export function measureDistance(points){let sum=0;for(let i=1;i<points.length;i++){const [x,y]=points[i-1],[xx,yy]=points[i],a=Math.sin((yy-y)*radians/2)**2+Math.cos(y*radians)*Math.cos(yy*radians)*Math.sin((xx-x)*radians/2)**2;sum+=2*R*Math.atan2(Math.sqrt(Math.min(1,a)),Math.sqrt(Math.max(0,1-a)));}return sum;}
export function measureArea(points){if(points.length<3)return 0;let sum=0;for(let i=0;i<points.length;i++){const a=points[i],b=points[(i+1)%points.length];let dx=(b[0]-a[0])*radians;while(dx>Math.PI)dx-=2*Math.PI;while(dx< -Math.PI)dx+=2*Math.PI;sum+=dx*(2+Math.sin(a[1]*radians)+Math.sin(b[1]*radians));}const area=Math.abs(sum)*R*R/2;return Math.min(area,4*Math.PI*R*R-area);}
export const distanceText=formatDistance;
export const areaText=formatArea;
