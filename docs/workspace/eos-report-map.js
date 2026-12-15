/* Same georeferenced DXF images as Project, with a fixed print-safe map frame. */
const renderEosReportMap=(()=>{
 const width=920,height=880,rad=Math.PI/180;
 let serial=0,requestId,locations;
 const key=r=>JSON.stringify([r.workspace_id,r.contractor,r.project,r.program,r.hole_num].map(v=>String(v||'').trim().toUpperCase()));
 const planFor=site=>['Ironbark No.1','Carborough Downs'].includes(site)?mapOverlayAssetsForProject(site)[0]:null;

 // Fixed 8 November survey, bounds and XYZ zoom range from each Worker's TileJSON.
 const survey={
  'Ironbark No.1':['ironbark',148.1492615,-21.8535327,148.2247925,-21.7205935],
  'Carborough Downs':['carborough',148.1873703,-22.037594,148.3082199,-21.9201152],
  'Broadlea':['broadlea',148.1427383,-21.9510066,148.2165528,-21.8417421],
  'New Burton':['burton',148.0994796,-21.9430456,148.2450486,-21.5201558]
 };
 const argoWorkspace='a7ecd88b-8ba9-4c5f-80c8-872fcc50f34f';

 // Use the same projection for imagery, DXF and collars. Snap shared tile
 // edges only at the final canvas resolution to avoid seams in printed PDFs.
 async function imagery(figure,source,{px,py,world}){
  const canvas=figure.querySelector('canvas'),credit=figure.querySelector('.eos-map-source');
  if(!source)return;
  const [slug,west,south,east,north]=source;
  const z=Math.max(6,Math.min(20,Math.round(Math.log2(world*1.5/256))));
  const side=world/2**z,ox=px(0)-world/2,oy=py(0)-world/2;
  const left=Math.max(0,px(west)),right=Math.min(width,px(east));
  const top=Math.max(0,py(north)),bottom=Math.min(height,py(south));
  const ratio=2,ctx=canvas.getContext('2d');
  canvas.width=width*ratio;canvas.height=height*ratio;
  if(left>=right||top>=bottom){credit.textContent='Outside aerial coverage';return;}
  credit.textContent='Loading aerial imagery…';
  const tasks=[];
  for(let x=Math.floor((left-ox)/side);x<(right-ox)/side;x++){
   for(let y=Math.floor((top-oy)/side);y<(bottom-oy)/side;y++){
    const image=new Image();
    image.crossOrigin='anonymous';
    image.referrerPolicy='no-referrer';
    image.src='https://'+slug+'-20261108.raspy-credit-4b2a.workers.dev/'+z+'/'+x+'/'+y+'.webp';
    tasks.push({image,x,y});
   }
  }
  const deadline=AbortSignal.timeout(12000);
  const tile=async({image,x,y})=>{
   const stop=()=>image.removeAttribute('src');
   deadline.addEventListener('abort',stop,{once:true});
   try{
    await image.decode();
    const u=Math.round((ox+x*side)*ratio),v=Math.round((oy+y*side)*ratio);
    ctx.drawImage(image,u,v,Math.round((ox+(x+1)*side)*ratio)-u,Math.round((oy+(y+1)*side)*ratio)-v);
    return true;
   }catch{return false;}
   finally{deadline.removeEventListener('abort',stop);}
  };
  const loaded=(await Promise.all(tasks.map(tile))).filter(Boolean).length;
  credit.textContent=loaded?'Aerial imagery · 8 Nov 2026'+(loaded<tasks.length?' · Some tiles unavailable':''):'Aerial imagery unavailable';
 }

 // Project the collar and both image corners in the same Web Mercator plane
 // as the original Leaflet image overlay. Use local ground metres for scale.
 function frame(points,plan,full){
  const origin=points[0],unit=6378137*Math.cos(origin.lat*rad);
  const north=lat=>Math.asinh(Math.tan(lat*rad));
  const x=lng=>unit*(lng-origin.lng)*rad,y=lat=>unit*(north(origin.lat)-north(lat));
  const bounds=full&&plan?points.concat(plan.bounds.map(([lat,lng])=>({lat,lng}))):points;
  const xs=bounds.map(p=>x(p.lng)),ys=bounds.map(p=>y(p.lat));
  const left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys),bottom=Math.max(...ys);
  const scale=Math.min((width-190)/Math.max(1600,right-left),(height-140)/(bottom-top||1));
  const px=lng=>width/2+(x(lng)-(left+right)/2)*scale,py=lat=>height/2+(y(lat)-(top+bottom)/2)*scale;
  return {scale,px,py,world:2*Math.PI*unit*scale};
 }

 function labels(pins){
  const occupied=pins.map(({x,y})=>[x-9,y-9,x+9,y+9]);
  const lines=[],dots=[],names=[],omitted=[];
  for(const {x,y,hole} of pins){
   const w=Math.min(210,hole.length*9+14);
   let box;
   // Search outwards so labels stay readable even for coincident collars.
   for(let d=0;d<height&&!box;d+=23){
    for(const dy of d?[d,-d]:[0]){
     for(const left of [x+14,x-14-w]){
      const top=y+dy-10;
      if(left<5||left+w>width-5||top<36||top+20>height-40)continue;
      if(occupied.some(([a,b,c,e])=>a<left+w+2&&c>left-2&&b<top+22&&e>top-2))continue;
      box=[left,top,left+w,top+20];break;
     }
     if(box)break;
    }
   }
   if(box){
    occupied.push(box);
    const [a,b,c]=box;
    const path='M'+x+' '+y+' L'+(a>x?a:c)+' '+(b+10);
    lines.push('<path class="eos-map-leader" d="'+path+'"/><path d="'+path+'" stroke="#294942"/>');
    names.push('<rect x="'+a+'" y="'+b+'" width="'+w+'" height="20" rx="3" fill="white" fill-opacity=".94"/><text x="'+(a+w/2)+'" y="'+(b+15)+'" text-anchor="middle"'+(hole.length>21?' textLength="192" lengthAdjust="spacingAndGlyphs"':'')+'>'+esc(hole)+'</text>');
   }else omitted.push(hole);
   dots.push('<circle cx="'+x+'" cy="'+y+'" r="6.8" fill="#00665a" stroke="#fff" stroke-width="2"><title>'+esc(hole)+'</title></circle>');
  }
  return {svg:lines.concat(dots,names).join(''),omitted};
 }

 function draw(figure,points,plan,full,source){
  const projection=frame(points,plan,full),{px,py,scale}=projection;
  const pins=points.map(p=>({...p,x:px(p.lng),y:py(p.lat)}));
  const metres=[10000,5000,2000,1000,500,200,100,50].find(v=>v*scale<=160)||50;
  const length=metres*scale;
  const image=figure.querySelector('img');
  if(image){
   const [[south,west],[north,east]]=plan.bounds;
   Object.assign(image.style,{left:px(west)/width*100+'%',top:py(north)/height*100+'%',
    width:(px(east)-px(west))/width*100+'%',height:(py(south)-py(north))/height*100+'%'});
  }
  const {svg,omitted}=labels(pins);
  figure.querySelector('svg').innerHTML=svg+
   '<g transform="translate(895 27)" text-anchor="middle"><rect x="-15" y="-22" width="30" height="47" rx="3" fill="white" fill-opacity=".9"/><text y="-3">N</text><path d="M0 1l-7 19 7-4 7 4z"/></g>'+
   '<g transform="translate(20 '+(height-23)+')"><rect x="-6" y="-24" width="'+(length+12)+'" height="34" fill="white" fill-opacity=".9"/><text y="-7">'+(metres>=1000?metres/1000+' km':metres+' m')+'</text><path d="M0 -3V3H'+length+'V-3" stroke="#294942" stroke-width="3" fill="none"/></g>';
  figure.querySelector('.eos-map-extra').textContent=omitted.length?'Additional markers without labels · '+omitted.join(', '):'';
  return imagery(figure,source,projection);
 }

 function siteMap(site,points,redraw){
  const source=points[0].workspace_id===argoWorkspace?survey[site]:null;
  const plan=planFor(site),figure=document.createElement('figure');
  figure.className='eos-site-map';
  const planned=points.filter(p=>p.source==='Plan').length;
  figure.innerHTML='<figcaption><strong>'+esc(site)+'</strong><span>'+points.length+' mapped'+(planned?' · '+planned+' using plan coordinates':'')+'</span>'+
    (plan?'<button class="btn-ghost" type="button">Show full plan</button>':'')+'</figcaption>'+
    '<div class="eos-map-scroll"><div class="eos-map-frame">'+(source?'<canvas aria-hidden="true"></canvas>':'')+(plan?'<img alt="" src="'+attr(plan.path)+'">':'')+
    '<svg viewBox="0 0 '+width+' '+height+'" role="img" aria-label="'+attr(site+' completed boreholes · '+points.map(p=>p.hole).join(', '))+'"></svg></div></div>'+
    '<div class="eos-map-key"><span>Completed borehole</span><span class="eos-map-dxf">'+(plan?esc(plan.name)+' mine plan · DXF':'No mine plan available')+'</span><span class="eos-map-source"></span></div><div class="eos-map-extra"></div>';
  let full=false;
  const render=()=>draw(figure,points,plan,full,source);
  if(plan){
   const button=figure.querySelector('button');
   button.onclick=async()=>{
    button.disabled=true;
    full=!full;button.textContent=full?'Fit boreholes':'Show full plan';
    try{await redraw(render);}finally{button.disabled=false;}
   };
  }
  const ready=async()=>{
   const image=figure.querySelector('img'),button=figure.querySelector('button');
   if(button)button.disabled=true;
   const decodePlan=async()=>{
    if(!image)return;
    try{await image.decode();}catch{
     figure.querySelector('.eos-map-dxf').textContent='Mine plan unavailable · Refresh to retry';
     button.hidden=true;image.remove();
    }
   };
   await Promise.all([render(),decodePlan()]);
   if(button)button.disabled=false;
  };
  return {figure,ready};
 }

 async function load(contractor){
  const response=await fetch(API+'/eos/report-map?contractor='+encodeURIComponent(contractor),{cache:'no-store',signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw Error();
  const rows=await response.json();
  return new Map(rows.map(row=>[key(row),row]));
 }

 return async function(completed,request,contractor){
  const ticket=++serial,section=document.getElementById('eos-map-section');
  if(!section)return;
  const status=document.getElementById('eos-map-status'),plans=document.getElementById('eos-map-plans'),print=document.getElementById('eos-period-print');
  section.hidden=!completed.length;plans.replaceChildren();status.textContent='';
  if(!completed.length)return;
  const current=()=>ticket===serial&&request===eosPeriodRequest&&contractor===activeContractor&&!!eosPeriodSummary;
  status.textContent='Locating completed boreholes…';print.disabled=true;
  try{
   if(request!==requestId){requestId=request;locations=load(contractor);}
   const index=await locations;
   if(!current())return;
   const sites=new Map(),missing=[];
   for(const h of completed){
    const point=index.get(key(h.completion));
    if(!point?.site||!Number.isFinite(point.lat)||!Number.isFinite(point.lng)){missing.push(h.hole_num);continue;}
    if(!sites.has(point.site))sites.set(point.site,[]);
    sites.get(point.site).push({...point,hole:h.hole_num});
   }
   status.textContent=(completed.length-missing.length)+' of '+completed.length+' mapped · Current status of holes worked in the selected period.'+
     (missing.length?' No confirmed location for '+missing.join(', ')+'.':'');
   let pending=0;
   async function redraw(render){
    pending++;print.disabled=true;
    try{await render();}finally{pending--;if(current()&&!pending)print.disabled=false;}
   }
   const maps=[];
   for(const [site,points] of sites){
    const {figure,ready}=siteMap(site,points,redraw);
    plans.append(figure);maps.push(ready);
   }
   await redraw(()=>Promise.all(maps.map(ready=>ready())));
  }catch{
   if(current()){status.textContent='Could not load borehole locations. Refresh the report to retry.';print.disabled=false;}
  }
 };
})();
