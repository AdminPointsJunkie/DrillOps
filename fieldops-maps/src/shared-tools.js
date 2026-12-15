import {matchesView} from './explore-data.js';

const blue='#146ee0';
export const canCreateMap=project=>!!project&&project.map_settings?.allowDuplicate!==false;

// Build a separate list for the editor. A device fix never goes into the release,
// the attribute table, or the shared data download.
export function sharedPrintContext({project,rendered,map,basemap,marker}){
 if(!canCreateMap(project))throw Error('The map owner has disabled copying this map.');
 const layers=rendered.filter(({layer})=>map.hasLayer(layer)).reverse().map(({item})=>{
  const view=item.metadata?.style?.view;
  if(!item.fc||!view||item.metadata?.annotation)return item;
  return {...item,fc:{...item.fc,features:item.fc.features.filter(f=>matchesView(item,f,view))}};
 });
 if(marker)layers.unshift({
  id:crypto.randomUUID(),name:'My location',kind:'vector',color:blue,opacity:1,
  metadata:{style:{symbol:'circle',pointSize:15}},
  fc:{type:'FeatureCollection',features:[{type:'Feature',properties:{},geometry:{type:'Point',coordinates:[marker.lng,marker.lat]}}]}
 });
 const center=map.getCenter(),size=map.getSize();
 return {
  title:project.name||'Shared map',description:project.map_settings?.description||'',
  center:[center.lat,center.lng],zoom:map.getZoom(),viewSize:[size.x,size.y],
  basemap:basemap.type,basemapSettings:basemap,constraints:project.map_settings?.constraints,layers
 };
}

export function installSharedLocation({L,map,getProject,doc=document,geo=navigator.geolocation}){
 const locate=doc.querySelector('#locate'),clear=doc.querySelector('#clear-location');
 const notice=doc.querySelector('.shared-notice'),status=doc.querySelector('#location-status');
 const include=doc.querySelector('#include-location');
 let request=0,point=null,overlay=null;
 function show(text,action='Dismiss'){
  status.textContent=text;notice.hidden=!text;
  clear.title=action;clear.setAttribute('aria-label',action);
  include.parentElement.hidden=!point||!canCreateMap(getProject());
  locate.disabled=!getProject();
 }
 function reset(){
  request++;
  overlay?.remove();overlay=null;point=null;include.checked=false;
  show('');
 }
 clear.onclick=()=>{reset();locate.focus();};
 locate.onclick=()=>{
  if(!getProject())return;
  reset();
  if(!geo){show('Location is unavailable in this browser.');return;}
  const id=request;
  show('Finding your location…','Cancel location request');
  locate.disabled=true;
  function fail(error){
   if(id!==request)return;
   show(error.code===1?'Location blocked. Allow location in your browser and try again.':
    error.code===3?'Location timed out. Try again.':'Could not find your location. Check device location settings and try again.');
  }
  try{
   geo.getCurrentPosition(({coords})=>{
    if(id!==request)return;
    const ll=L.latLng(coords.latitude,coords.longitude);
    if(map.options.maxBounds&&!map.options.maxBounds.contains(ll)){
     show('Your location is outside the area allowed for this map.');return;
    }
    point=ll;
    const accuracy=Number.isFinite(coords.accuracy)?Math.max(0,coords.accuracy):0;
    overlay=L.layerGroup([
     L.circle(ll,{radius:accuracy,color:blue,weight:1,fillOpacity:.12,interactive:false}),
     L.circleMarker(ll,{pane:'markerPane',radius:8,color:'#fff',weight:2,fillColor:blue,fillOpacity:1}).bindTooltip('My location')
    ]).addTo(map);
    show('My location'+(accuracy?' · Accurate to about '+Math.ceil(accuracy)+' m':''),'Remove location');
    map.invalidateSize({pan:false});
    map.setView(ll,Math.max(15,map.getZoom()),{animate:false});
   },fail,{enableHighAccuracy:true,maximumAge:0,timeout:15000});
  }catch(error){fail(error);}
 };
 return {reset,getMarker:()=>include.checked?point:null};
}
