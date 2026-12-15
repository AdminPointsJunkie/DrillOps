import {restoreTree,flattenTree,ancestorGroups} from './layer-tree.js';
import './ui-consistency.css';
import {cloudDEMLayer} from './cloud-dem-layer.js';
import {installBasemaps} from './basemaps.js';
import {applyMapConstraints} from './project-controls.js';
import {installViewerTable,downloadMapData} from './viewer-data.js';
import {xyzLayer} from './xyz.js';
import L from 'leaflet';import 'leaflet/dist/leaflet.css';
import {SUPABASE_URL,SUPABASE_KEY} from './config.js';
import {vectorStyle,pointMarker} from './layer-style.js';
import {annotationLayer} from './field-tools.js';
import {pointLabels} from './point-labels.js';
import {matchesView,featureInfo} from './explore-data.js';
import './shared-viewer.css';
import {workspaceIcon} from './workspace-layout.js';
import {printIcon} from './print-toolbar.js';
import {canCreateMap,installSharedLocation,sharedPrintContext} from './shared-tools.js';

const $=s=>document.querySelector(s),token=location.hash.slice(1),map=L.map('map',{zoomAnimation:false}).setView([-25,134],4);
const baseSelect=document.createElement('select'),baseLabel=document.createElement('span'),basemaps=installBasemaps(L,map,baseSelect,baseLabel);
let version=null,rendered=[],loading=false,currentProject=null;
let editor=null,opening=false;
const table=installViewerTable({getLayers:()=>rendered.map(r=>r.item)});
const create=$('#create-map'),toggle=$('#toggle-layers'),panel=$('#shared-panel');
const tableButton=$('#open-table'),copyButton=$('#download-data');
for(const [id,icon] of Object.entries({'toggle-layers':'layers',locate:'locate','create-map':'map','open-table':'table','download-data':'download','clear-location':'close'})){
 const button=document.getElementById(id);
 button.title=button.textContent;button.setAttribute('aria-label',button.title);
 button.innerHTML=icon==='map'?printIcon(icon):workspaceIcon(icon);
}
const locationTool=installSharedLocation({L,map,getProject:()=>currentProject});
new ResizeObserver(()=>map.invalidateSize()).observe($('#map'));
function showLayers(open){
 panel.classList.toggle('open',open);
 toggle.setAttribute('aria-expanded',String(open));
}
toggle.onclick=()=>showLayers(!panel.classList.contains('open'));
$('#locate').addEventListener('click',()=>{showLayers(false);table.close();});
map.on('click',()=>showLayers(false));
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&panel.classList.contains('open')){showLayers(false);toggle.focus();}});
tableButton.onclick=()=>{if(currentProject?.map_settings?.table?.enabled!==false)table.open();};
copyButton.onclick=()=>downloadMapData(currentProject,rendered.map(r=>r.item));
create.onclick=async()=>{
 if(opening||editor||!canCreateMap(currentProject))return;
 const project=currentProject;
 opening=true;create.disabled=true;
 try{
  const {openPrintEditor}=await import('./print-layout.js');
  if(project!==currentProject||!canCreateMap(project))return;
  const context=sharedPrintContext({project,rendered,map,basemap:basemaps.get(),marker:locationTool.getMarker()});
  table.close();showLayers(false);
  editor=await openPrintEditor({...context,onClose:()=>{editor=null;create.focus();}},{temporary:true});
 }catch(error){
  $('#message').textContent='Could not open Create Map. '+error.message;showLayers(true);
 }finally{opening=false;create.disabled=!canCreateMap(currentProject);}
};
function clear(){
 currentProject=null;locationTool.reset();editor?.close();
 for(const r of rendered)map.removeLayer(r.layer);
 rendered=[];$('#shared-layers').replaceChildren();table.close();
 tableButton.hidden=copyButton.hidden=true;create.disabled=true;
 $('#version').textContent=$('#description').textContent='';
}
async function refresh(){
 if(loading)return;
 loading=true;
 let response;
 try{
  response=await fetch(SUPABASE_URL+'/functions/v1/maps-public',{method:'POST',headers:{'Content-Type':'application/json',apikey:SUPABASE_KEY},body:JSON.stringify({token}),cache:'no-store'});
  const data=await response.json();
  if(!response.ok)throw Error(data.error||'Shared map unavailable');
  if(version===data.version){
   // Signed image URLs expire even while the published version is unchanged.
   const urls=new Map((data.layers||[]).filter(l=>l.url).map(l=>[l.id,l.url]));
   for(const {item} of rendered)if(urls.has(item.id))item.url=urls.get(item.id);
   return;
  }
  // Keep an in-progress layout intact across a sync, unless access changed.
  if(editor&&canCreateMap(data.project))return;
  const first=version===null;
  clear();version=data.version;currentProject=data.project;
  $('#title').title=$('#title').textContent=currentProject?.name||'Shared map';
  document.title=$('#title').textContent+' · DrillOps FieldMaps';
  $('#version').textContent='Synced '+new Date(data.published_at).toLocaleString();
  $('#message').textContent='Pan, zoom, toggle layers and click features to view details.';
  const settings=currentProject?.map_settings;
  $('#description').textContent=settings?.description||'';
  tableButton.hidden=settings?.table?.enabled===false;
  copyButton.hidden=create.hidden=!canCreateMap(currentProject);
  create.disabled=opening||create.hidden;
  $('#locate').disabled=!currentProject;
  basemaps.apply(settings?.basemap);applyMapConstraints(map,settings);
  const all=L.latLngBounds([]);
  const tree=restoreTree(data.layer_layout),order=flattenTree(tree),items=[...(data.layers||[])].sort((a,b)=>order.indexOf(b.id)-order.indexOf(a.id));
 for(const item of items){let layer;
  if(item.metadata?.cloud_dem){layer=cloudDEMLayer(L,item,message=>$('#message').textContent=message);}
  else if(item.metadata?.xyz){layer=xyzLayer(L,item,message=>$('#message').textContent=message);}
  else if(item.kind==='raster'&&item.url){layer=L.imageOverlay(item.url,[[item.bounds[1],item.bounds[0]],[item.bounds[3],item.bounds[2]]],{opacity:item.opacity??.85});}
  else if(item.metadata?.annotation){layer=annotationLayer(L,item,{onClick:(f,e)=>L.popup().setLatLng(e.latlng).setContent(featureInfo(item,f,document)).openOn(map)});}
  else if(item.fc){const fc={...item.fc,features:item.fc.features.filter(f=>matchesView(item,f,item.metadata?.style?.view||{}))};layer=L.geoJSON(fc,{style:f=>vectorStyle(item,f),pointToLayer:(f,ll)=>pointMarker(L,item,ll,{},f),onEachFeature:(f,l)=>l.bindPopup(()=>featureInfo(item,f,document))});}
  if(!layer)continue;const shown=item.visible!==false&&ancestorGroups(tree,item.id).every(g=>g.visible!==false);if(shown)layer.addTo(map);if(layer.getBounds)all.extend(layer.getBounds());rendered.push({layer,item});
  const label=document.createElement('label'),checkbox=document.createElement('input');checkbox.type='checkbox';checkbox.checked=shown;checkbox.onchange=()=>checkbox.checked?layer.addTo(map):map.removeLayer(layer);label.append(checkbox,document.createTextNode(item.name));$('#shared-layers').prepend(label);
 }
  if(settings?.table?.enabled!==false&&settings?.table?.defaultLayer)table.open(settings.table.defaultLayer);
  if(first&&all.isValid())map.fitBounds(all,{padding:[30,30],maxZoom:17,animate:false});
 }catch(e){
  if(editor&&(!response||response.status>=500))return;
  clear();version=null;
  $('#title').title=$('#title').textContent='Shared map';
  document.title='Shared map · DrillOps FieldMaps';
  $('#message').textContent=e.message;showLayers(true);
 }finally{loading=false;}
}
map.on('moveend',()=>rendered.forEach(({layer,item})=>{if(map.hasLayer(layer))pointLabels(layer,item,map.getBounds(),document);}));
refresh();setInterval(refresh,30000);
