export const sizes={A4:[210,297],A3:[297,420],A0:[841,1189],Letter:[215.9,279.4],Tabloid:[279.4,431.8]};
export const isCompanyLogo=item=>item.type==='image'&&(item.workspaceLogo||item.label==='Company logo');
export function placeCompanyLogo(page,src,{quick=false,explicit=false}={}){
 if(!src||(!explicit&&page.logoRemoved))return;
 let logo=page.items.find(isCompanyLogo);
 if(logo&&!explicit){
  if(logo.useWorkspaceLogo)logo.src=src;
  return logo;
 }
 if(!logo)logo=page.items.find(i=>i.label==='Company logo placeholder'&&i.text==='COMPANY LOGO');
 if(!logo){
  const w=Math.min(35,page.width*.35),h=Math.min(15,page.height*.25);
  const margin=Math.min(12,page.width*.05);
  logo={id:crypto.randomUUID(),x:quick?margin:page.width-w-margin,y:Math.min(8,page.height*.1),w,h,frame:false};
  page.items.push(logo);
 }
 delete page.logoRemoved;
 return Object.assign(logo,{type:'image',label:'Company logo',workspaceLogo:true,useWorkspaceLogo:true,src,hidden:false});
}
export function exportSize(width,height,dpi){
 if(![width,height,dpi].every(Number.isFinite)||width<25.4||height<25.4||width>2540||height>2540||![150,300,600].includes(dpi))throw Error('Choose a page between 1 and 100 inches and 150, 300 or 600 DPI.');
 const w=width/25.4*dpi,h=height/25.4*dpi,scale=Math.min(1,16384/w,16384/h,Math.sqrt(32000000/(w*h)));
 return {width:Math.max(1,Math.floor(w*scale)),height:Math.max(1,Math.floor(h*scale)),dpi:Math.floor(dpi*scale),reduced:scale<1};
}
export function tokens(text,context,date=new Date()){return String(text).replace(/\{\{\s*(map.title|map.description|current.date)\s*\}\}/g,(_,token)=>token==='map.title'?context.title:token==='map.description'?context.description||'':date.toLocaleDateString());}
// Quick image export uses the original map and legend controls.
export function standardPage(context){const mapId=crypto.randomUUID();return {id:crypto.randomUUID(),name:'Page 1',width:297,height:210,dpi:300,format:'PDF',units:'mm',items:[
 {id:crypto.randomUUID(),type:'text',x:12,y:8,w:232,h:14,text:'{{ map.title }}',fontSize:24},
 {id:mapId,type:'map',x:12,y:28,w:210,h:165,center:context.center,zoom:context.zoom,layers:context.layers.map(l=>l.id),north:true,scale:true,frame:true,measurement:'metric'},
 {id:crypto.randomUUID(),type:'legend',x:229,y:30,w:57,h:92,target:mapId},
 {id:crypto.randomUUID(),type:'locator',x:229,y:133,w:57,h:60,target:mapId},
 {id:crypto.randomUUID(),type:'text',x:12,y:195,w:273,h:9,text:'{{ current.date }}',fontSize:9}
 ]};}
export function paperSize({width,height}){
 return Object.keys(sizes).find(key=>sizes[key][0]===Math.min(width,height)&&sizes[key][1]===Math.max(width,height));
}
export function resizePage(page,width,height){
 const sx=width/page.width,sy=height/page.height;
 const before=page.permitFrame?permitGeometry(page.width,page.height):undefined;
 const after=before&&permitGeometry(width,height);
 for(const item of page.items){
  const from=before?.parts[item.permitPart],to=after?.parts[item.permitPart];
  if(from&&to&&['x','y','w','h'].every(key=>item[key]===from[key])){
   // Reflow the original boxes, keeping edits to their contents and styling.
   for(const [key,value] of Object.entries(to))if(item[key]===from[key])item[key]=value;
  }else{
   item.x*=sx;item.y*=sy;item.w*=sx;item.h*=sy;
  }
  if(item.permitPart==='sheet'&&item.text===(paperSize(page)||''))item.text=paperSize({width,height})||'';
 }
 if(before&&after&&page.name===before.name)page.name=after.name;
 page.width=width;page.height=height;return page;
}
export function moveItem(item,dx,dy,page,resize=false){if(resize){item.w=Math.max(5,Math.min(page.width-item.x,item.w+dx));item.h=Math.max(5,Math.min(page.height-item.y,item.h+dy));}else{item.x=Math.max(0,Math.min(page.width-item.w,item.x+dx));item.y=Math.max(0,Math.min(page.height-item.h,item.y+dy));}}

export function imageExportSize(width,height,resolution){
 if(![width,height,resolution].every(Number.isFinite)||width<96||height<96||width>9600||height>9600||![1,2,3,4].includes(resolution))throw Error('Choose dimensions from 96 to 9,600 pixels and a resolution from 1× to 4×.');
 const scale=Math.min(resolution,16384/width,16384/height,Math.sqrt(32000000/(width*height)));
 return {width:Math.floor(width*scale),height:Math.floor(height*scale),dpi:Math.floor(96*scale),reduced:scale<resolution};
}

const permitSizes=['A4','A3','A0'];
export function sampleLayouts(context){
 return ['Portrait','Landscape'].flatMap(orientation=>permitSizes.map(size=>{
  const page=permitPage(context,size,orientation);
  return {name:page.name,page};
 }));
}

// Preserve the A3 landscape register at its original physical size on smaller
// sheets. A4 portrait needs a separate legend row. Scale the whole register on A0.
function permitGeometry(width,height){
 const size=paperSize({width,height});
 if(!permitSizes.includes(size))return;
 const landscape=width>height,scale=size==='A0'?(landscape?3:2):1;
 const margin=2*scale,inner=width-2*margin,top=height-margin-28*scale;
 const stacked=size==='A4'&&!landscape;
 const legendWidth=stacked?inner:inner-184*scale,legendTop=stacked?top-24:top;
 const left=stacked?margin:margin+legendWidth;
 const box=(x,y,w,h)=>({x,y,w,h,frameWidth:.7*scale});
 const cell=(x,y,w,h,font,padding=4)=>({
  ...box(left+x*scale,top+y*scale,w*scale,h*scale),fontSize:font*scale,textPadding:padding*scale
 });
 return {name:`Permit map frame (${size} ${landscape?'Landscape':'Portrait'})`,parts:{
  map:box(margin,margin,inner,legendTop-margin),
  legend:{...box(margin,legendTop,legendWidth,stacked?24:28*scale),columns:legendWidth<150?2:3,fontSize:9*scale},
  drawn:cell(0,0,29,7,7),date:cell(0,7,29,7,7),revision:cell(0,14,29,7,7),revisionDate:cell(0,21,29,7,7),
  site:cell(29,0,87,10,17),title:cell(29,10,87,11,13),
  scale:cell(29,21,31,7,8),number:cell(60,21,44,7,8),sheet:cell(104,21,12,7,9),
  logo:cell(116,0,stacked?inner-116:68,28,15,24)
 }};
}

export function permitPage(context,size='A3',orientation='Landscape'){
 const [short,long]=sizes[size], [width,height]=orientation==='Portrait'?[short,long]:[long,short];
 const {name,parts}=permitGeometry(width,height);
 const id=()=>crypto.randomUUID(),mapId=id(),items=[];
 const box=(permitPart,type,label,extra)=>items.push({id:id(),type,label,permitPart,...parts[permitPart],frame:true,frameColor:'#000000',...extra});
 const text=(part,label,value,textAlign='left')=>box(part,'text',label,{text:value,textAlign,textColor:'#000000',textBackground:true,backgroundColor:'#ffffff'});
 box('map','map','Permit map',{id:mapId,center:[...context.center],zoom:context.zoom,layers:context.layers.map(l=>l.id),north:false,scale:false,measurement:'metric'});
 box('legend','legend','Services / features legend',{target:mapId,title:'LEGEND - SERVICES / FEATURES',compact:true});
 text('drawn','Drawn by','DRAWN BY:');
 text('date','Drawing date','DATE: {{ current.date }}');
 text('revision','Revision number','REVISION:');
 text('revisionDate','Revision date','REVISION DATE:');
 text('site','Site / company','SITE / COMPANY','center');
 text('title','Drawing title','{{ map.title }}','center');
 text('scale','Scale','SCALE: NTS');
 text('number','Drawing number','DRAWING No.:');
 text('sheet','Sheet size',size,'center');
 text('logo','Company logo placeholder','COMPANY LOGO','center');
 const page={id:id(),name,width,height,dpi:300,format:'PDF',units:'mm',items,permitFrame:true};
 placeCompanyLogo(page,context.workspaceLogo);
 return page;
}

// Shared by the page preview and vector output so printed frames match the editor.
export function itemFrame(item){return {enabled:item.frame!==false,color:/^#[0-9a-f]{6}$/i.test(item.frameColor||'')?item.frameColor:'#555555',width:Math.max(.25,Math.min(10,Number(item.frameWidth)||1))};}
export function resizeItem(item,start,dx,dy,page,corner='se'){
 const west=corner.includes('w'),north=corner.includes('n');
 const right=start.x+start.w,bottom=start.y+start.h;
 const left=west?Math.max(0,Math.min(right-5,start.x+dx)):start.x;
 const top=north?Math.max(0,Math.min(bottom-5,start.y+dy)):start.y;
 item.x=left;item.y=top;
 item.w=west?right-left:Math.max(5,Math.min(page.width-left,start.w+dx));
 item.h=north?bottom-top:Math.max(5,Math.min(page.height-top,start.h+dy));
}

export function orderedPrintLayers(item,layers,includeHidden=false){
 const byId=new Map(layers.map(l=>[l.id,l]));
 const ids=[...new Set([...(item?.layerOrder||item?.layers||[]),...layers.map(l=>l.id)])];
 return ids.filter(id=>byId.has(id)&&(includeHidden||(item?.layers||[]).includes(id))).map(id=>byId.get(id));
}
export function reorderPrintLayer(item,layers,id,direction){
 const ids=orderedPrintLayers(item,layers,true).map(l=>l.id),index=ids.indexOf(id),next=index+direction;
 if(index<0||next<0||next>=ids.length)return false;
 [ids[index],ids[next]]=[ids[next],ids[index]];item.layerOrder=ids;return true;
}
