export const sizes={A4:[210,297],A3:[297,420],Letter:[215.9,279.4],Tabloid:[279.4,431.8]};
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
export function standardPage(context){const mapId=crypto.randomUUID();return {id:crypto.randomUUID(),name:'Page 1',width:297,height:210,dpi:300,format:'PDF',units:'mm',items:[
 {id:crypto.randomUUID(),type:'text',x:12,y:8,w:232,h:14,text:'{{ map.title }}',fontSize:24},
 {id:mapId,type:'map',x:12,y:28,w:210,h:165,center:context.center,zoom:context.zoom,layers:context.layers.map(l=>l.id),north:true,scale:true,frame:true,measurement:'metric'},
 {id:crypto.randomUUID(),type:'legend',x:229,y:30,w:57,h:92,target:mapId},
 {id:crypto.randomUUID(),type:'locator',x:229,y:133,w:57,h:60,target:mapId},
 {id:crypto.randomUUID(),type:'text',x:12,y:195,w:273,h:9,text:'{{ current.date }}',fontSize:9}
 ]};}
export function resizePage(page,width,height){const sx=width/page.width,sy=height/page.height;for(const item of page.items){item.x*=sx;item.y*=sy;item.w*=sx;item.h*=sy;}page.width=width;page.height=height;return page;}
export function moveItem(item,dx,dy,page,resize=false){if(resize){item.w=Math.max(5,Math.min(page.width-item.x,item.w+dx));item.h=Math.max(5,Math.min(page.height-item.y,item.h+dy));}else{item.x=Math.max(0,Math.min(page.width-item.w,item.x+dx));item.y=Math.max(0,Math.min(page.height-item.h,item.y+dy));}}

export function imageExportSize(width,height,resolution){
 if(![width,height,resolution].every(Number.isFinite)||width<96||height<96||width>9600||height>9600||![1,2,3,4].includes(resolution))throw Error('Choose dimensions from 96 to 9,600 pixels and a resolution from 1× to 4×.');
 const scale=Math.min(resolution,16384/width,16384/height,Math.sqrt(32000000/(width*height)));
 return {width:Math.floor(width*scale),height:Math.floor(height*scale),dpi:Math.floor(96*scale),reduced:scale<resolution};
}

export function sampleLayouts(context){
 const report=standardPage(context);report.name='Field report';
 const portrait=standardPage(context);portrait.name='Portrait map';portrait.width=210;portrait.height=297;
 Object.assign(portrait.items[0],{w:145});Object.assign(portrait.items[1],{x:12,y:28,w:186,h:205});
 Object.assign(portrait.items[2],{x:12,y:240,w:120,h:40});Object.assign(portrait.items[3],{x:145,y:240,w:53,h:40});Object.assign(portrait.items[4],{x:12,y:285,w:186,h:8});
 const figure=standardPage(context);figure.name='Report figure';figure.items=figure.items.filter(i=>['map','text'].includes(i.type));Object.assign(figure.items.find(i=>i.type==='map'),{x:12,y:28,w:273,h:165});
 for(const page of [report,portrait,figure])for(const item of page.items)if(item.type==='map')item.frame=true;
 return [report,portrait,figure,permitPage(context)].map(page=>({name:page.name,page}));
}

// A3 engineering sheet: large map above an editable drawing register.
export function permitPage(context){
 const id=()=>crypto.randomUUID(),mapId=id(),items=[];
 const box=(type,label,x,y,w,h,extra={})=>items.push({id:id(),type,label,x,y,w,h,frame:true,frameColor:'#000000',frameWidth:.7,...extra});
 const text=(label,x,y,w,h,value,size=10,extra={})=>box('text',label,x,y,w,h,{text:value,fontSize:size,textColor:'#000000',textPadding:4,textBackground:true,backgroundColor:'#ffffff',...extra});
 box('map','Permit map',2,2,416,265,{id:mapId,center:[...context.center],zoom:context.zoom,layers:context.layers.map(l=>l.id),north:false,scale:false,measurement:'metric'});
 box('legend','Services / features legend',2,267,232,28,{target:mapId,fontSize:9,columns:3,title:'LEGEND - SERVICES / FEATURES',compact:true});
 text('Drawn by',234,267,29,7,'DRAWN BY:',7);
 text('Drawing date',234,274,29,7,'DATE: {{ current.date }}',7);
 text('Revision number',234,281,29,7,'REVISION:',7);
 text('Revision date',234,288,29,7,'REVISION DATE:',7);
 text('Site / company',263,267,87,10,'SITE / COMPANY',17,{textAlign:'center'});
 text('Drawing title',263,277,87,11,'{{ map.title }}',13,{textAlign:'center'});
 text('Scale',263,288,31,7,'SCALE: NTS',8);
 text('Drawing number',294,288,44,7,'DRAWING No.:',8);
 text('Sheet size',338,288,12,7,'A3',9,{textAlign:'center'});
 if(context.workspaceLogo)box('image','Company logo',350,267,68,28,{src:context.workspaceLogo,workspaceLogo:true});
 else text('Company logo placeholder',350,267,68,28,'COMPANY LOGO',15,{textAlign:'center',textPadding:24});
 return {id:id(),name:'Permit map frame (A3)',width:420,height:297,dpi:300,format:'PDF',units:'mm',items};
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
