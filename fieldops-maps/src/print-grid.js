import proj4 from 'proj4';
import {framePoint,frameLatLng} from './print-cartography.js';

export function gridSettings(item){
 const lines=item.grid==='lines',ticks=item.grid==='ticks',utm=item.gridSystem==='utm';
 const interval=utm?'gridMetres':'gridDegrees';
 const choices=utm?[10,20,25,50,100,200,250,500,1000,2000,5000,10000,50000,100000]:[.0001,.0002,.0005,.001,.002,.005,.01,.02,.05,.1,.2,.5,1,2,5,10,15,30];
 return `<fieldset><legend>Coordinate grid</legend><label>Grid style<select data-field="grid">
  <option value="off">Off</option><option value="ticks" ${ticks?'selected':''}>Edge ticks</option><option value="lines" ${lines?'selected':''}>Grid lines</option>
 </select></label>${lines||ticks?`
 <label>Coordinates<select data-field="gridSystem"><option value="degrees">Latitude / longitude (WGS 84)</option><option value="utm" ${utm?'selected':''}>UTM (WGS 84, metres)</option></select></label>
 <label>Spacing<select data-field="${interval}"><option value="0">Automatic</option>${choices.map(value=>`<option value="${value}" ${Number(item[interval])===value?'selected':''}>${value}${utm?' m':'°'}</option>`).join('')}</select></label>
 <label><input type="checkbox" data-field="gridLabels" ${item.gridLabels!==false?'checked':''}>Coordinate labels</label>
 <p class="print-help" data-grid-info></p>`:''}</fieldset>`;
}

function niceStep(value){
 const base=10**Math.floor(Math.log10(value));
 return [1,2,5,10].find(n=>base*n>=value)*base;
}

// Clip each segment in the rotated frame's own pixel space. The same
// intersections drive the ends of full lines and the short edge ticks.
function clip([x,y],[x2,y2],width,height){
 const dx=x2-x,dy=y2-y;
 let start=0,end=1;
 for(const [p,q] of [[-dx,x],[dx,width-x],[-dy,y],[dy,height-y]]){
  if(!p){if(q<0)return;continue;}
  if(p<0)start=Math.max(start,q/p);
  else end=Math.min(end,q/p);
  if(start>=end)return;
 }
 return [[x+dx*start,y+dy*start],[x+dx*end,y+dy*end]];
}

const number=value=>Number(value.toFixed(2));
const point=xy=>xy.map(number).join(' ');
const wrap=lng=>((lng+180)%360+360)%360-180;

function coordinates(map,utm){
 const {width,height}=map._printFrame;
 const centre=frameLatLng(map,width/2,height/2);
 const zone=Math.floor((wrap(centre.lng)+180)/6)+1,south=centre.lat<0;
 const crs=utm&&proj4('EPSG:4326',`+proj=utm +zone=${zone} ${south?'+south':''} +datum=WGS84 +units=m +no_defs`);
 const samples=[];
 // Sample all four sides because the extreme UTM values can fall between corners.
 for(let i=0;i<=8;i++){
  const t=i/8;
  for(const [x,y] of [[t*width,0],[t*width,height],[0,t*height],[width,t*height]]){
   const {lat,lng}=frameLatLng(map,x,y);
   if(utm&&(lat< -80||lat>84||Math.abs(lng-centre.lng)>6))return;
   samples.push(utm?crs.forward([wrap(lng),lat]):[lng,lat]);
  }
 }
 const bounds=[0,1].map(axis=>{
  const values=samples.map(p=>p[axis]);
  return [Math.min(...values),Math.max(...values)];
 });
 function project(pair){
  let [lng,lat]=utm?crs.inverse(pair):pair;
  if(utm)lng+=360*Math.round((centre.lng-lng)/360);
  return framePoint(map,[lat,lng]);
 }
 return {bounds,project,name:utm?`WGS 84 / UTM ${zone}${south?'S':'N'}`:'WGS 84'};
}

export function mapGrid(map,item){
 if(!['ticks','lines'].includes(item.grid))return {markup:'',info:''};
 const {width:w,height:h}=map._printFrame,utm=item.gridSystem==='utm';
 const grid=coordinates(map,utm);
 if(!grid)return {markup:'',info:'UTM needs a local view between 80°S and 84°N. Zoom in or choose latitude / longitude.'};
 const {bounds,project,name}=grid;
 const span=Math.max(...bounds.map(([min,max])=>max-min));
 if(!Number.isFinite(span)||span<=0)return {markup:'',info:'Grid unavailable at this extent.'};
 const requested=Number(utm?item.gridMetres:item.gridDegrees);
 const automatic=niceStep(span/Math.max(2,Math.hypot(w,h)/115));
 const dense=requested>0&&span/requested>Math.min(200,Math.max(w,h)/8);
 const step=requested>0&&!dense?requested:automatic;
 const precision=Math.max(0,Math.min(9,Math.ceil(-Math.log10(step))));
 const info=`${name} · ${Number(step.toFixed(precision))}${utm?' m':'°'}${dense?' · Using automatic spacing to avoid crowding.':''}`;
 const paths=[],labels=[],occupied=[];
 function label(text,x,y){
  if(item.gridLabels===false)return;
  const width=text.length*6.3+6,height=15;
  if(x<2||x+width>w-2||y<2||y+height>h-2)return;
  if(item.north&&y<60&&x+width>w-50)return;
  if(item.scale&&y+height>h-38&&x<125)return;
  if(occupied.some(b=>x<b.right+3&&x+width>b.left-3&&y<b.bottom+2&&y+height>b.top-2))return;
  occupied.push({left:x,top:y,right:x+width,bottom:y+height});
  labels.push(`<rect x="${number(x)}" y="${number(y)}" width="${number(width)}" height="15" fill="white" fill-opacity=".86"/><text x="${number(x+3)}" y="${number(y+11)}" font-family="Arial" font-size="10" fill="#162e40">${text}</text>`);
 }
 if(utm)label(name,5,5);
 function edge([x,y],text){
  const half=text.length*3.15+3;
  if(y<.01||y>h-.01){
   const top=y<.01;
   if(item.grid==='ticks')paths.push(`M${point([x,y])}v${top?10:-10}`);
   label(text,x-half,top?12:h-32);
  }else if(x<.01||x>w-.01){
   const left=x<.01;
   if(item.grid==='ticks')paths.push(`M${point([x,y])}h${left?10:-10}`);
   label(text,left?12:w-12-2*half,y-7.5);
  }
 }
 for(const axis of [0,1]){
  const [min,max]=bounds[axis],[a,b]=bounds[1-axis];
  const count=utm?24:1;
  for(let i=Math.ceil(min/step);i<=Math.floor(max/step);i++){
   const value=i*step,v=axis||utm?value:wrap(value);
   const hemisphere=axis?(v<0?'S':'N'):(v<0?'W':'E');
   const text=utm?`${value.toFixed(precision)} ${axis?'N':'E'}`:`${Math.abs(v).toFixed(precision)}°${hemisphere}`;
   let previous,first,last;
   for(let j=0;j<=count;j++){
    const t=a+(b-a)*j/count;
    const current=project(axis?[t,value]:[value,t]);
    const segment=previous&&clip(previous,current,w,h);
    previous=current;
    if(!segment)continue;
    if(!first){first=segment[0];if(item.grid==='lines')paths.push('M'+point(first));}
    last=segment[1];
    if(item.grid==='lines')paths.push('L'+point(last));
   }
   if(first){edge(first,text);edge(last,text);}
  }
 }
 if(!paths.length)return {markup:'',info:info+' · No grid intersections. Choose closer spacing.'};
 const ticks=item.grid==='ticks';
 const markup=`<g data-coordinate-grid="${item.grid}"><path d="${paths.join('')}" fill="none" stroke="white" stroke-opacity=".65" stroke-width="${ticks?3:1.8}"/><path d="${paths.join('')}" fill="none" stroke="#183245" stroke-opacity="${ticks?1:.68}" stroke-width="${ticks?1.4:.7}"/>${labels.join('')}</g>`;
 return {markup,info};
}
