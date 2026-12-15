/* Same georeferenced DXF images as Project, with a fixed print-safe map frame. */
const renderEosReportMap=(()=>{
 const width=920,height=540,rad=Math.PI/180;
 let serial=0,requestId,locations;
 const key=r=>JSON.stringify([r.workspace_id,r.contractor,r.project,r.program,r.hole_num].map(v=>String(v||'').trim().toUpperCase()));
 const planFor=site=>['Ironbark No.1','Carborough Downs'].includes(site)?mapOverlayAssetsForProject(site)[0]:null;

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
  return {scale,px,py};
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
    lines.push('<path d="M'+x+' '+y+' L'+(a>x?a:c)+' '+(b+10)+'" stroke="#294942" fill="none"/>');
    names.push('<rect x="'+a+'" y="'+b+'" width="'+w+'" height="20" rx="3" fill="white" fill-opacity=".94"/><text x="'+(a+w/2)+'" y="'+(b+15)+'" text-anchor="middle"'+(hole.length>21?' textLength="192" lengthAdjust="spacingAndGlyphs"':'')+'>'+esc(hole)+'</text>');
   }else omitted.push(hole);
   dots.push('<circle cx="'+x+'" cy="'+y+'" r="6.8" fill="#00665a" stroke="#fff" stroke-width="2"><title>'+esc(hole)+'</title></circle>');
  }
  return {svg:lines.concat(dots,names).join(''),omitted};
 }

 function draw(figure,points,plan,full){
  const {px,py,scale}=frame(points,plan,full);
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
   '<g transform="translate(895 27)" text-anchor="middle"><text y="-3">N</text><path d="M0 1l-7 19 7-4 7 4z"/></g>'+
   '<g transform="translate(20 517)"><rect x="-6" y="-24" width="'+(length+12)+'" height="34" fill="white" fill-opacity=".9"/><text y="-7">'+(metres>=1000?metres/1000+' km':metres+' m')+'</text><path d="M0 -3V3H'+length+'V-3" stroke="#294942" stroke-width="3" fill="none"/></g>';
  figure.querySelector('.eos-map-extra').textContent=omitted.length?'Additional markers without labels · '+omitted.join(', '):'';
 }

 function siteMap(site,points){
  const plan=planFor(site),figure=document.createElement('figure');
  figure.className='eos-site-map';
  const planned=points.filter(p=>p.source==='Plan').length;
  figure.innerHTML='<figcaption><strong>'+esc(site)+'</strong><span>'+points.length+' mapped'+(planned?' · '+planned+' using plan coordinates':'')+'</span>'+
    (plan?'<button class="btn-ghost" type="button">Show full plan</button>':'')+'</figcaption>'+
    '<div class="eos-map-scroll"><div class="eos-map-frame">'+(plan?'<img alt="" src="'+attr(plan.path)+'">':'')+
    '<svg viewBox="0 0 '+width+' '+height+'" role="img" aria-label="'+attr(site+' completed boreholes · '+points.map(p=>p.hole).join(', '))+'"></svg></div></div>'+
    '<div class="eos-map-key"><span>Completed borehole</span><span>'+(plan?esc(plan.name)+' mine plan · DXF':'No mine plan available')+'</span></div><div class="eos-map-extra"></div>';
  let full=false;
  draw(figure,points,plan,full);
  if(plan){
   const button=figure.querySelector('button');
   button.onclick=()=>{full=!full;button.textContent=full?'Fit boreholes':'Show full plan';draw(figure,points,plan,full);};
  }
  return figure;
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
   for(const [site,points] of sites)plans.append(siteMap(site,points));
   await Promise.all([...plans.querySelectorAll('img')].map(async image=>{
    try{await image.decode();}catch{
     const figure=image.closest('figure');
     figure.querySelector('.eos-map-key span:last-child').textContent='Mine plan unavailable · Refresh to retry';
     figure.querySelector('button').hidden=true;image.remove();
    }
   }));
  }catch{
   if(current())status.textContent='Could not load borehole locations. Refresh the report to retry.';
  }finally{if(current())print.disabled=false;}
 };
})();
