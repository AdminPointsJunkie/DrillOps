import {labelText} from './label-style.js';
import {layerStyle,geometryKinds,vectorStyle} from './layer-style.js';
import {featureAppearance,categoryKey,continuousStops,continuousScale} from './attribute-style.js';
export const xml=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
export const bearing=value=>((Number(value)||0)%360+360)%360;
export function rotatePoint(x,y,degrees){const a=degrees*Math.PI/180;return [x*Math.cos(a)-y*Math.sin(a),x*Math.sin(a)+y*Math.cos(a)];}
export function framePoint(map,latlng){const p=map.latLngToContainerPoint(latlng),f=map._printFrame,s=map.getSize();if(!f)return [p.x,p.y];const [x,y]=rotatePoint(p.x-s.x/2,p.y-s.y/2,f.bearing);return [x+f.width/2,y+f.height/2];}
export function frameLatLng(map,x,y){const f=map._printFrame,s=map.getSize(),[dx,dy]=rotatePoint(x-f.width/2,y-f.height/2,-f.bearing);return map.containerPointToLatLng([dx+s.x/2,dy+s.y/2]);}
export function footprint(map){const f=map._printFrame;return [[0,0],[f.width,0],[f.width,f.height],[0,f.height]].map(p=>frameLatLng(map,...p));}
const n=value=>Number(Number(value).toFixed(3));
export function symbolSVG(style,x,y){const size=style.pointSize||12,r=size/2,color=xml(style.color||'#147d72'),attrs=`fill="${color}" stroke="white" stroke-width="1.5" opacity="${style.opacity??1}"`;
 if(style.symbol==='circle'||!style.symbol)return `<circle cx="${n(x)}" cy="${n(y)}" r="${r}" ${attrs}/>`;
 const paths={square:'M2 2H22V22H2Z',triangle:'M12 2L22 22H2Z',diamond:'M12 1L23 12L12 23L1 12Z',cross:'M8 2H16V8H22V16H16V22H8V16H2V8H8Z'};
 return `<svg x="${n(x-r)}" y="${n(y-r)}" width="${size}" height="${size}" viewBox="0 0 24 24"><path d="${paths[style.symbol]||paths.square}" ${attrs}/></svg>`;
}
// Inspect geometry in the same projected, rotated frame as the printed map.
// A line can cross the frame without a vertex inside it. A polygon can also
// enclose the whole frame, or have a hole that contains the whole frame.
function frameIntersection(map){
 const {width,height}=map._printFrame;
 const project=([lng,lat])=>framePoint(map,[lat,lng]);
 const inside=([x,y])=>x>=0&&x<=width&&y>=0&&y<=height;
 function crosses(a,b){
  let start=0,end=1;
  for(let axis=0;axis<2;axis++){
   const max=axis===0?width:height,delta=b[axis]-a[axis];
   if(delta===0){if(a[axis]<0||a[axis]>max)return false;continue;}
   const t0=-a[axis]/delta,t1=(max-a[axis])/delta;
   start=Math.max(start,Math.min(t0,t1));
   end=Math.min(end,Math.max(t0,t1));
   if(start>end)return false;
  }
  return true;
 }
 function line(coords){
  let previous;
  for(const c of coords){
   const p=project(c);
   if(inside(p)||previous&&crosses(previous,p))return true;
   previous=p;
  }
  return false;
 }
 function polygon(rings){
  let containsCorner=false;
  for(const ring of rings){
   if(!ring.length)continue;
   let a=project(ring.at(-1));
   for(const c of ring){
    const b=project(c);
    if(inside(b)||crosses(a,b))return true;
    if((a[1]>0)!==(b[1]>0)&&a[0]-a[1]*(b[0]-a[0])/(b[1]-a[1])>0)containsCorner=!containsCorner;
    a=b;
   }
  }
  return containsCorner;
 }
 function intersects(g){
  const c=g?.coordinates;
  switch(g?.type){
   case 'Point':return inside(project(c));
   case 'MultiPoint':return c.some(p=>inside(project(p)));
   case 'LineString':return line(c);
   case 'MultiLineString':return c.some(line);
   case 'Polygon':return polygon(c);
   case 'MultiPolygon':return c.some(polygon);
   case 'GeometryCollection':return g.geometries.some(intersects);
   default:return false;
  }
 }
 return intersects;
}

const visibleFeatures=Symbol('visible features');
export function legendLayersInView(layers,map){
 if(!map?._printFrame)return [];
 const intersects=frameIntersection(map),visible=[];
 for(const layer of layers){
  if(layer.opacity===0)continue;
  if(layer.kind==='raster'||layer.metadata?.xyz||!layer.fc){
   if(layer.bounds?.length===4){
    const [w,s,e,n]=layer.bounds;
    if(!intersects({type:'Polygon',coordinates:[[[w,s],[e,s],[e,n],[w,n]]]}))continue;
   }
   visible.push(layer);
  }else{
   const features=layer.fc.features.filter(f=>intersects(f.geometry));
   // Retain the original rules and class indices for custom labels and hidden entries.
   if(features.length)visible.push({...layer,[visibleFeatures]:features});
  }
 }
 return visible;
}

export function legendEntries(layer,collapsed=false){
 const rules=layer.metadata?.style?.rules,features=layer[visibleFeatures]||layer.fc?.features||[],kinds=[...geometryKinds({features})],base=layerStyle(layer);
 const entry=(key,label,appearance,count)=>({...base,color:layer.color,...appearance,key:`${layer.id}:${key}`,label,count,kinds:kinds.length?kinds:['raster']});
 if(!rules||rules.mode==='single')return [entry('single',layer.name,{},features.length)];
 if(collapsed)return [entry('summary',layer.name,{},features.length)];
 if(rules.mode==='continuous'){continuousScale(rules);return [{...entry('continuous',rules.field,{},features.length),gradient:continuousStops(rules),min:rules.min,max:rules.max}];}
 if(['categorized','graduated'].includes(rules.mode)){
  const classes=rules.classes||[],counts=classes.map(()=>0);let missing=0;
  for(const f of features){const v=f.properties?.[rules.field],i=rules.mode==='categorized'?classes.findIndex(c=>c.key===categoryKey(v)):v==null||String(v).trim()===''||!Number.isFinite(Number(v))?-1:classes.findIndex((c,i)=>Number(v)>=c.min&&(Number(v)<c.max||(i===classes.length-1&&Number(v)<=c.max)));if(i<0)missing++;else counts[i]++;}
  const entries=classes.map((c,i)=>entry(String(i),c.label||(rules.mode==='graduated'?`${c.min} – ${c.max}${i===classes.length-1?' (inclusive)':''}`:c.key),c,counts[i]));
  if(missing)entries.push(entry('other','Other / missing',{},missing));
  return layer[visibleFeatures]?entries.filter(e=>e.count>0):entries;
 }
 // Expression rules may produce continuous styles: enumerate the actual displayed combinations.
 const styles=new Map();for(const f of features){const a=featureAppearance(layer,f),s=layerStyle(a),key=[a.color,s.symbol,s.pointSize].join('/');const existing=styles.get(key);if(existing)existing.count++;else styles.set(key,entry(key,`${a.color} · ${s.symbol} · ${s.pointSize}px`,{...s,color:a.color},1));}
 return [...styles.values()];
}
export function wrapText(text,maxWidth,size=12){const result=[];for(const paragraph of String(text??'').split('\n')){let line='';for(const char of paragraph){if((line.length+1)*size*.56>maxWidth&&line){result.push(line);line='';}line+=char;}result.push(line);}return result;}
export function textSVG(text,x,y,width,size=12,extra=''){return wrapText(text,width,size).map((line,i)=>`<text x="${x}" y="${y+i*size*1.25}" font-family="Arial" font-size="${size}" fill="#17382b" ${extra}>${xml(line)}</text>`).join('');}
// Build the visible rows once per render. Trying a different width must not
// recount features or change the keys used for hidden entries and custom labels.
function legendRows(layers,item){
 const rows=[];
 for(const layer of layers){
  if(item.hiddenLayers?.includes(layer.id))continue;
  const rules=layer.metadata?.style?.rules;
  let heading=!item.collapsed&&rules&&rules.mode!=='single'?layer.name:'';
  for(const entry of legendEntries(layer,item.collapsed)){
   if(item.hiddenEntries?.includes(entry.key))continue;
   const label=(item.entryLabels?.[entry.key]??entry.label)+(item.showCounts?` (${entry.count})`:'');
   rows.push({layer,entry,label,heading,index:rows.length});
   heading='';
  }
 }
 return rows;
}

// Split in reading order at the smallest height that can hold all the rows.
// Each heading is part of its first row and each colour ramp is indivisible.
function balanceRows(rows,count){
 let total=0,tallest=0;
 for(const row of rows){total+=row.h;tallest=Math.max(tallest,row.h);}
 let low=Math.max(tallest,Math.ceil(total/count)),high=Math.ceil(total);
 while(low<high){
  const limit=Math.floor((low+high)/2);
  let used=0,columns=1;
  for(const row of rows){
   if(used+row.h>limit){columns++;used=0;}
   used+=row.h;
  }
  if(columns>count)low=limit+1;else high=limit;
 }
 // Reserve enough room for the last columns, then break near the average
 // instead of packing every earlier column and leaving a single trailing row.
 const earliest=[],columns=[];
 let cursor=rows.length;
 for(let i=count-1;i>=0;i--){
  let space=low;
  while(cursor&&rows[cursor-1].h<=space)space-=rows[--cursor].h;
  earliest[i]=cursor;
 }
 cursor=0;
 for(let c=0;c<count&&cursor<rows.length;c++){
  const start=cursor,target=total/(count-c);
  let height=rows[cursor++].h;
  while(cursor<rows.length-(count-c-1)&&height+rows[cursor].h<=low){
   if(cursor>=earliest[c+1]&&(height+rows[cursor].h/2>=target||rows[cursor].heading&&height>=target*.75))break;
   height+=rows[cursor++].h;
  }
  columns.push({rows:rows.slice(start,cursor)});
  total-=height;
 }
 return {columns,height:low};
}

function renderLegend(layers,item,width,height,{title='Legend',description=''}={},fit=false){
 const rows=legendRows(layers,item),size=item.fontSize||12,line=size*1.25;
 // One classified layer has a common heading above all its columns.
 const common=rows.length&&rows.every(r=>r.layer===rows[0].layer)?rows[0].heading:'';
 if(common)rows[0].heading='';
 const auto=item.autoColumns!==false;
 const symbolWidth=rows.reduce((w,{entry})=>entry.kinds.includes('point')?Math.max(w,entry.pointSize||12):w,30);
 const labelX=symbolWidth+14;
 // Allow for the slightly wider PDF font. Cache repeated measurements while
 // comparing columns, including wrapped labels, in the same render.
 const ctx=globalThis.document?.createElement('canvas').getContext('2d'),widths=new Map();
 if(ctx)ctx.font=`${size}px Arial`;
 function measure(text){
  if(!widths.has(text))widths.set(text,ctx?ctx.measureText(text).width*1.12:text.length*size*.56);
  return widths.get(text);
 }
 function wrap(text,space){
  const lines=[];
  for(let part of String(text).split('\n')){
   while(part.length>1&&measure(part)>space){
    let end=1,high=part.length;
    while(end+1<high){
     const mid=Math.floor((end+high)/2);
     if(measure(part.slice(0,mid))<=space)end=mid;else high=mid;
    }
    const gap=part.lastIndexOf(' ',end);
    if(gap>0)end=gap;
    lines.push(part.slice(0,end));part=part.slice(end).trimStart();
   }
   lines.push(part);
  }
  return lines;
 }
 // Avoid squeezing short names and counts into tall slivers just to add
 // another column. Longer labels can wrap at word boundaries.
 const widest=rows.reduce((w,{label})=>Math.max(w,measure(label)),0);
 const natural=labelX+6+Math.min(12*size,Math.max(5*size,widest));
 // Keep the manual count stable throughout fitting. Recomputing it at each
 // scale can introduce a narrower column and more rows as the text shrinks.
 const fixed=Math.max(1,Math.min(16,rows.length,Math.floor(Number(item.columns)||1)));
 const maxScale=auto?1:Math.min(1,width/(fixed*(labelX+size*5)));
 function layout(scale){
  const w=width/scale,h=height/scale;
  const heading=item.hideTitle?[]:wrap(item.title??title,w-16);
  const detail=description?wrap(description,w-16):[];
  const subtitle=common?wrap(common,w-16):[];
  const top=6+(heading.length+detail.length+subtitle.length)*line+(heading.length||detail.length?5:0);
  const max=Math.max(1,Math.min(16,rows.length,Math.floor(w/natural)));
  let best;
  for(let count=auto?1:fixed;count<=(auto?max:fixed);count++){
   const colWidth=w/count;
   let wraps=0;
   const cells=rows.map(row=>{
    const {entry}=row;
    const header=row.heading?wrap(row.heading,colWidth-16):[];
    const lines=entry.gradient?[]:wrap(row.label,colWidth-labelX-6);
    wraps+=Math.max(0,lines.length-1)+Math.max(0,header.length-1);
    const markHeight=entry.kinds.includes('point')?(entry.pointSize||12)+4:18;
    const body=entry.gradient?line+20:Math.max(lines.length*line,markHeight);
    return {...row,header,lines,body,h:header.length*line+body+(item.compact?0:4)};
   });
   const balanced=balanceRows(cells,count);
   const used=top+balanced.height+5;
   // Prefer full-size text, then unbroken labels and a balanced use of both
   // dimensions. Permit boxes can take more than four columns when crowded.
   const overflow=used>h||w<(rows.length?labelX+size+6:16+size);
   const score=overflow?1000+used/h:wraps+Math.max(balanced.height/Math.max(1,h-top-5),(labelX+size*10)/colWidth);
   if(!best||score<best.score)best={w,h,scale,heading,detail,subtitle,top,colWidth,columns:balanced.columns,used,score,overflow};
  }
  return best;
 }
 let plan=layout(fit?maxScale:1);
 if(fit&&plan.overflow){
  // Re-evaluate both axes as the available width grows at a smaller scale.
  let high=maxScale,low=Math.min(maxScale,height/plan.used,width/(labelX+size+6))*.99;
  plan=layout(low);
  for(let i=0;i<8;i++){
   const trial=layout((low+high)/2);
   if(trial.overflow)high=trial.scale;
   else{low=trial.scale;plan=trial;}
  }
 }
 const {w,h,scale,heading,detail,subtitle,top,colWidth,columns,used}=plan;
 const text=(lines,x,y,bold=false)=>lines.map((value,i)=>`<text x="${x}" y="${y+i*line+size}" font-family="Arial" font-size="${size}" fill="#17382b"${bold?' font-weight="bold"':''}>${xml(value)}</text>`).join('');
 let markup=`<rect width="${w}" height="${h}" fill="white" fill-opacity="${item.compact?1:.94}"/>`;
 markup+=text(heading,8,6,true)+text(detail,8,6+heading.length*line);
 markup+=text(subtitle,8,top-subtitle.length*line,true);
 for(const [c,column] of columns.entries()){
  markup+=`<g transform="translate(${c*colWidth} ${top})">`;
  const gap=auto&&w>h?Math.min(line,Math.max(0,h-used)/(column.rows.length+1)):0;
  let y=gap;
  for(const {entry,header,lines,body,index,h:rowHeight} of column.rows){
   markup+=text(header,8,y,true);
   const start=y+header.length*line,cy=start+body/2,cx=6+symbolWidth/2;
   if(entry.gradient){
    const id='gradient-'+(item.gradientPrefix||'')+index;
    markup+=`<defs><linearGradient id="${id}">${entry.gradient.map((v,i)=>`<stop offset="${i/(entry.gradient.length-1)*100}%" stop-color="${xml(v)}"/>`).join('')}</linearGradient></defs><rect x="8" y="${start}" width="${colWidth-16}" height="12" fill="url(#${id})"/>`;
    markup+=text([entry.min],8,start+16)+`<text x="${colWidth-8}" y="${start+16+size}" text-anchor="end" font-family="Arial" font-size="${size}">${xml(entry.max)}</text>`;
   }else{
    if(entry.kinds.includes('point'))markup+=symbolSVG(entry,cx,cy);
    else if(entry.kinds.includes('shape')||entry.kinds.includes('raster'))markup+=`<rect x="${cx-14}" y="${cy-6}" width="28" height="12" fill="${xml(entry.fillColor||entry.color)}" fill-opacity="${entry.kinds.includes('raster')?1:entry.fillOpacity}" stroke="${xml(entry.color)}" stroke-width="${entry.lineWidth}" stroke-dasharray="${entry.lineStyle==='dashed'?'8 6':entry.lineStyle==='dotted'?'2 5':''}"/>`;
    else markup+=`<path d="M${cx-14} ${cy}h28" fill="none" stroke="${xml(entry.color)}" stroke-width="${entry.lineWidth}" stroke-dasharray="${entry.lineStyle==='dashed'?'8 6':entry.lineStyle==='dotted'?'2 5':''}" opacity="${entry.opacity}"/>`;
    markup+=text(lines,labelX,cy-lines.length*line/2);
   }
   y+=rowHeight+gap;
  }
  markup+='</g>';
 }
 if(scale<1)markup=`<g transform="scale(${scale})">${markup}</g>`;
 return {markup,height:used*scale,overflow:plan.overflow,columns:columns.length,...(fit?{scale}:{})};
}

export function legendSVG(layers,item,width,height,options){
 return renderLegend(layers,item,width,height,options);
}
export function fittedLegendSVG(layers,item,width,height,options){
 return renderLegend(layers,item,width,height,options,true);
}
export function geometrySVG(geometry,project,style){
 if(!geometry)return '';const {type,coordinates:c}=geometry;if(type==='GeometryCollection')return geometry.geometries.map(g=>geometrySVG(g,project,style)).join('');
 if(type==='Point'){const p=project(c);return p.every(Number.isFinite)?`<g transform="rotate(${style.bearing||0} ${p[0]} ${p[1]})">${symbolSVG(style,...p)}</g>`:'';}
 if(type==='MultiPoint')return c.map(p=>geometrySVG({type:'Point',coordinates:p},project,style)).join('');
 const line=points=>points.map((p,i)=>{const [x,y]=project(p);return `${i?'L':'M'}${n(x)} ${n(y)}`;}).join('');
 const polygon=type.includes('Polygon'),d=type==='LineString'?line(c):type==='MultiLineString'?c.map(line).join(''):type==='Polygon'?c.map(r=>line(r)+'Z').join(''):type==='MultiPolygon'?c.flatMap(p=>p.map(r=>line(r)+'Z')).join(''):'';
 if(!d||/NaN|Infinity/.test(d))return '';return `<path d="${d}" fill="${polygon?xml(style.fillColor||style.color):'none'}" fill-opacity="${style.fillOpacity??.2}" fill-rule="evenodd" stroke="${xml(style.color)}" stroke-width="${style.weight??style.lineWidth??2}" stroke-opacity="${style.opacity??1}" stroke-linejoin="round" stroke-linecap="round"${style.dashArray?` stroke-dasharray="${style.dashArray}"`:''}/>`;
}
export function layerSVG(layer,map){let result='',labels=0;const project=c=>framePoint(map,[c[1],c[0]]),f=map._printFrame;
 for(const feature of layer.fc?.features||[]){const appearance=featureAppearance(layer,feature),s=layerStyle(appearance),v=vectorStyle(layer,feature),annotation=layer.metadata?.annotation;
  if(annotation?.type!=='text')result+=geometrySVG(feature.geometry,project,{...s,...v,...(annotation?.type==='highlighter'?{weight:12,opacity:.35*(layer.opacity??.85)}:annotation?.type==='marker'?{weight:3}:{}),color:appearance.color,bearing:f.bearing});
  const g=feature.geometry;let points=g?.type==='Point'?[g.coordinates]:g?.type==='MultiPoint'?g.coordinates:[];
  if(annotation&&g?.type==='LineString')points=[g.coordinates.at(-1)];
  if(annotation&&g?.type==='Polygon')points=[g.coordinates[0][0]];
  const value=annotation?(annotation.type==='highlighter'?null:feature.properties?.note||layer.name):labelText(layer,feature.properties);
  if(value!=null&&String(value)!=='')for(const c of points){const [x,y]=project(c);if(x<0||y<0||x>f.width||y>f.height||labels>=500)continue;labels++;result+=`<g transform="translate(${x} ${y}) rotate(${f.bearing||0})">${textSVG(typeof value==='object'?JSON.stringify(value):String(value),8,-5,300,annotation?.type==='text'?20:11)}</g>`;}
  if(annotation?.type==='arrow'&&g?.type==='LineString'&&g.coordinates.length>1){const a=project(g.coordinates.at(-2)),b=project(g.coordinates.at(-1)),angle=Math.atan2(b[1]-a[1],b[0]-a[0])*180/Math.PI;result+=`<path d="M0 0L-14 -6L-14 6Z" transform="translate(${b[0]} ${b[1]}) rotate(${angle})" fill="${xml(layer.color)}"/>`;}
 }return result;
}
