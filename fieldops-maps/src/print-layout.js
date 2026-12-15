import {mapGrid,gridSettings} from './print-grid.js';
import {installPrintViewport} from './print-viewport.js';
import {dragFrame} from './print-alignment.js';
import {printToolbar,installPrintToolbar,printIcon} from './print-toolbar.js';
import L from 'leaflet';
import {textFormat,textBoxSVG} from './print-text.js';
import 'leaflet/dist/leaflet.css';
import './print-layout.css';
import {renderPageList} from './print-pages.js';
import {sizes,paperSize,permitPage,isCompanyLogo,placeCompanyLogo,standardPage,sampleLayouts,resizePage,exportSize,imageExportSize,tokens,moveItem,itemFrame,orderedPrintLayers,reorderPrintLayer} from './print-model.js';
import {readPrintLayout,writePrintLayout} from './print-storage.js';
import {vectorStyle,pointMarker} from './layer-style.js';
import {annotationLayer} from './field-tools.js';
import {pointLabels} from './point-labels.js';
import {bearing,rotatePoint,frameLatLng,footprint,legendSVG,fittedLegendSVG,legendEntries,legendLayersInView} from './print-cartography.js';
import {pageSVG,vectorPDF,downloadBlob} from './print-vector.js';
import {workspaceBranding} from './workspace-logo.js';
import {applyMapConstraints} from './project-controls.js';
import {installPrintSplitter} from './print-splitter.js';
import {installPDFProgress} from './print-pdf-progress.js';
import {readImages} from './image-import.js';
const px=96/25.4,esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
export async function openPrintEditor(context,{quick=false,temporary=false}={}){
 const key=`${quick?'export':'pages'}:${context.userId||'guest'}:${context.projectId||'unsaved:'+(context.workspaceId||'personal')}`,templateKey=`templates:${context.userId||'guest'}`;
 // A public viewer must never load or overwrite the browser's private designs.
 const workspaceLogo=temporary?null:(await workspaceBranding(context)).logo;
 let uploadPurpose='image',closeRequested=false;
 const newPage=()=>({...permitPage(context),name:'Page 1'});
 const pages=quick?[standardPage(context)]:temporary?[newPage()]:await readPrintLayout(key)||[newPage()];
 let page=pages[0],selected=null,maps=new Map(),saving=Promise.resolve(),saveTimer,closed=false,editing=null,exporting=false;
 if(temporary&&context.viewSize){
  // Preserve the visible area when the initial print frame is smaller than the viewer.
  const frame=page.items.find(i=>i.type==='map'),[w,h]=context.viewSize;
  const scale=Math.min(1,frame.w*px/w,frame.h*px/h);
  frame.zoom=Math.max(context.constraints?.minZoom||0,context.zoom+Math.floor(Math.log2(scale)));
 }
 if(quick){const [width,height]=context.viewSize||[1000,700];page.width=Math.max(96,Math.min(9600,width))/px;page.height=Math.max(96,Math.min(9600,height))/px;page.format='PNG';page.resolution=2;page.quality=.92;page.title=true;page.description=false;
  const m=page.items.find(i=>i.type==='map'),legend=page.items.find(i=>i.type==='legend');Object.assign(m,{x:0,y:0,w:page.width,h:page.height,north:false});Object.assign(legend,{x:Math.max(0,page.width-65),y:8,w:Math.min(60,page.width),h:Math.min(Math.max(25,18+context.layers.length*7),page.height-16)});page.items=[m,legend];legend.h=Math.min(page.height-legend.y,legendSVG(context.layers,legend,legend.w*px,100000,{title:context.title}).height/px);}
 for(const p of pages)placeCompanyLogo(p,workspaceLogo,{quick});
 const root=document.createElement('section');root.className='print-editor';root.setAttribute('aria-label',quick?'Export image':'Create Map');
 root.innerHTML=`${printToolbar(quick,temporary)}<div class="print-body"><div class="print-pages" id="print-pages" role="region" aria-label="Pages and elements"></div><div class="print-splitter print-pages-splitter" role="separator" aria-label="Resize pages panel" aria-orientation="vertical" aria-controls="print-pages" tabindex="0" title="Drag to resize pages. Double-click to reset."></div><div class="print-stage"><div class="print-paper"><div class="print-sheet"></div><i class="print-guide-x" aria-hidden="true" hidden></i><i class="print-guide-y" aria-hidden="true" hidden></i></div></div><div class="print-splitter print-settings-splitter" role="separator" aria-label="Resize settings panel" aria-orientation="vertical" aria-controls="print-settings" tabindex="0" title="Drag to resize settings. Double-click to reset."></div><div class="print-settings" id="print-settings" role="region" aria-label="Settings"></div></div><input class="print-image-input" type="file" accept="image/*,.heic,.heif" hidden>`;
 installPrintToolbar(root);
 const pdfProgress=installPDFProgress(root);
 if(quick)root.classList.add('quick-export');
 root.setAttribute('role','dialog');root.setAttribute('aria-modal','true');const previousFocus=document.activeElement;const app=document.querySelector(temporary?'#shared-app':'#app');if(app)app.inert=true;
 document.body.append(root);const sheet=root.querySelector('.print-sheet'),settings=root.querySelector('.print-settings'),sidebar=root.querySelector('.print-pages');
 const activeMaps=()=>page.items.filter(i=>i.type==='map');const targetFor=item=>activeMaps().find(m=>m.id===item.target)||activeMaps()[0];
 function status(message){const el=settings.querySelector('.print-status');if(el)el.textContent=message;}
 function persist(){if(temporary)return;clearTimeout(saveTimer);saveTimer=setTimeout(()=>{const snapshot=structuredClone(pages);saving=saving.then(()=>writePrintLayout(key,snapshot)).catch(e=>status('Could not save layouts on this device: '+e.message));},250);}
 function stopEditing(){if(editing){const item=page.items.find(i=>i.id===editing),m=maps.get(editing);if(item&&m){m.stop();item.center=[m.getCenter().lat,m.getCenter().lng];item.zoom=m.getZoom();}}editing=null;root.classList.remove('print-editing-map');root.querySelector('.print-edit-hint').hidden=true;for(const [id,m]of maps){if(quick){m._enablePrintEditing?.();continue;}m.dragging.disable();m.scrollWheelZoom.disable();root.querySelector(`[data-item="${id}"]`)?.classList.remove('editing');}}
 function cleanupMaps(){for(const m of maps.values())m.remove();maps.clear();}
 function select(id){page.items=page.items.filter(i=>i.id===id||i.type!=='text'||i.text.trim());selected=id;stopEditing();for(const el of sheet.querySelectorAll('.print-item'))el.classList.toggle('selected',el.dataset.item===id);renderPages();renderSettings();}
 function renderPages(){
  if(quick){sidebar.hidden=true;return;}
  const scroll=sidebar.dataset.pageId===page.id?sidebar.querySelector('.print-elements-list')?.scrollTop:0;
  sidebar.dataset.pageId=page.id;
  sidebar.innerHTML=`<div class="print-page-list"></div><div class="print-elements-heading"><span>Elements</span><small>${page.items.length}</small></div><div class="print-elements-list">${page.items.map(i=>{const label=i.label||(i.workspaceLogo?'Company logo':i.type==='text'?tokens(i.text,context):({map:'Map',locator:'Locator',legend:'Legend',image:'Image',section:'Section'})[i.type]||i.type);return `<button class="print-element-choice" data-select-item="${i.id}" aria-pressed="${i.id===selected}" title="${esc(label)}${i.hidden?' (hidden)':''}" aria-label="${esc(label)}${i.hidden?' (hidden)':''}">${printIcon(i.workspaceLogo?'brand':i.type)}<span>${esc(label)}</span>${i.hidden?'<small aria-hidden="true">○</small>':''}</button>`;}).join('')}</div><div class="print-element-actions"><button data-command="duplicate" title="Duplicate selected element" aria-label="Duplicate selected element" ${selected?'':'disabled'}>${printIcon('duplicate')}</button><button data-command="delete" title="Remove selected element" aria-label="Remove selected element" ${selected?'':'disabled'}>${printIcon('trash')}</button><button data-command="page-settings" title="Page settings" aria-label="Page settings">${printIcon('settings')}</button></div><small class="print-local-note" title="${temporary?'This layout closes with the editor.':'Layouts are saved in this browser on this device.'}">${temporary?'Export before closing':'Saved on this device'}</small>`;
  sidebar.querySelector('.print-elements-list').scrollTop=scroll||0;
  renderPageList(sidebar.querySelector('.print-page-list'),pages,page,{
   selectPage(next){stopEditing();page=next;selected=null;render();},
   rename(name){page.name=name;const input=settings.querySelector('[data-page-field="name"]');if(input)input.value=name;persist();},
   persist
  });
 }

 let drag;
 const view=installPrintViewport(root,{quick,blocked:()=>exporting||editing||drag,clearSelection:()=>select(null)});
 function renderText(item){return `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 ${item.w*px} ${item.h*px}">${textBoxSVG(item,context,item.w*px,item.h*px)}</svg>`;}
 function renderSheet(){
  if(editing)stopEditing();
  cleanupMaps();sheet.style.width=page.width*px+'px';sheet.style.height=page.height*px+'px';sheet.replaceChildren();
  for(const item of page.items){
   if(item.hidden)continue;const el=document.createElement('div');el.className='print-item'+(item.id===selected?' selected':'');el.dataset.item=item.id;el.setAttribute('role','group');el.setAttribute('aria-label',item.type+' item');el.style.cssText=`left:${item.x*px}px;top:${item.y*px}px;width:${item.w*px}px;height:${item.h*px}px;`;
   const content=document.createElement('div');content.className='print-content';el.append(content);for(const corner of ['nw','ne','sw','se']){const resize=document.createElement('span');resize.className='resize resize-'+corner;resize.dataset.corner=corner;resize.setAttribute('aria-label','Resize '+corner+' corner');el.append(resize);}sheet.append(el);
   if(item.type==='text'){const text=document.createElement('div');text.className='print-formatted-text';text.innerHTML=renderText(item);content.append(text);}
   else if(item.type==='section'){content.style.background=item.color||'#e8eee9';}
   else if(item.type==='image'){const image=document.createElement('img');image.className='print-logo';image.src=item.src;image.alt=item.workspaceLogo?'Company logo':'Layout image';content.append(image);}
   else if(item.type==='map'||item.type==='locator'){renderMap(item,content);}
   const frame=itemFrame(item);if(frame.enabled){const border=document.createElement('div');border.className='print-neatline';border.style.borderColor=frame.color;border.style.borderWidth=frame.width+'px';content.append(border);}
  }
  // A legend may sit behind its linked map in the page order.
  updateLocators();updateLegends();
 }
 function legendLayers(item){
  const target=targetFor(item);
  return legendLayersInView(orderedPrintLayers(target,context.layers),maps.get(target?.id));
 }
 function updateLegends(changedMap){
  for(const item of page.items){
   if(item.type!=='legend'||item.hidden||changedMap&&targetFor(item)?.id!==changedMap)continue;
   const el=sheet.querySelector(`[data-item="${item.id}"]`),content=el.querySelector('.print-content');
   const legend=fittedLegendSVG(legendLayers(item),item,item.w*px,item.h*px,{title:quick&&page.title?context.title:'Legend',description:quick&&page.description?context.description:''});
   content.querySelector('svg')?.remove();
   content.insertAdjacentHTML('afterbegin',`<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 ${item.w*px} ${item.h*px}">${legend.markup}</svg>`);
   if(legend.scale<1){
    el.dataset.fittedLegend='true';
    el.title=`Legend scaled to ${Math.max(1,Math.round(legend.scale*100))}% to fit. Enlarge the box or use Fit legend height for larger text.`;
   }else{
    delete el.dataset.fittedLegend;el.removeAttribute('title');
   }
  }
 }
 function updateLocators(){for(const item of page.items.filter(i=>i.type==='locator')){const m=maps.get(item.id),target=maps.get(targetFor(item)?.id);if(!m||!target)continue;m.setView(target.getCenter(),Math.max(0,target.getZoom()-4));m._footprint?.remove();m._footprint=L.polygon(footprint(target),{color:'#c33',weight:2,fillOpacity:.08}).addTo(m);}}
 function renderMap(item,content){
  const target=item.type==='locator'?targetFor(item):item;if(!target){content.textContent='Add a map view first.';return;}
  const frame=document.createElement('div');frame.className='print-map-frame';content.append(frame);
  const container=document.createElement('div');container.className='print-map';frame.append(container);
  const width=content.clientWidth,height=content.clientHeight,angle=item.type==='map'?bearing(item.bearing):0,side=angle?Math.ceil(Math.hypot(width,height)):0;
  if(angle)container.style.cssText=`width:${side}px;height:${side}px;left:${(width-side)/2}px;top:${(height-side)/2}px;transform:rotate(${angle}deg)`;
  const m=L.map(container,{zoomControl:false,attributionControl:true,dragging:false,scrollWheelZoom:false,doubleClickZoom:false,boxZoom:false,keyboard:false,zoomAnimation:false,fadeAnimation:false,markerZoomAnimation:false});maps.set(item.id,m);m._printFrame={width,height,bearing:angle};content.append(m.getContainer().querySelector('.leaflet-control-container'));
  if(context.constraints)applyMapConstraints(m,{constraints:context.constraints});
  m.setView(target.center||context.center,Math.max(0,(target.zoom??context.zoom)-(item.type==='locator'?4:0)));
  const type=target.basemap||context.basemap||'street',basemapSettings=context.basemapSettings||{},esri='https://services.arcgisonline.com/ArcGIS/rest/services/';
  const url=type==='street'?'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png':type==='custom'?basemapSettings.custom?.url:esri+({light:'Canvas/World_Light_Gray_Base',dark:'Canvas/World_Dark_Gray_Base'}[type]||'World_Imagery')+'/MapServer/tile/{z}/{y}/{x}';
  if(type==='solid')container.style.background=basemapSettings.color||'#e8e8e8';
  if(!['none','solid'].includes(type)&&url)L.tileLayer(url,{crossOrigin:'anonymous',maxNativeZoom:type==='street'?19:type==='custom'?basemapSettings.custom.maxZoom:16,maxZoom:22,attribution:type==='street'?'© OpenStreetMap contributors':type==='custom'?esc(basemapSettings.custom.attribution):'Tiles © Esri, HERE, Garmin, OpenStreetMap contributors'}).addTo(m);
  const reference=type==='hybrid'||type==='satellite'&&basemapSettings.labels?'Reference/World_Boundaries_and_Places':basemapSettings.labels&&type==='light'?'Canvas/World_Light_Gray_Reference':basemapSettings.labels&&type==='dark'?'Canvas/World_Dark_Gray_Reference':null;
  if(reference)L.tileLayer(esri+reference+'/MapServer/tile/{z}/{y}/{x}',{crossOrigin:'anonymous',maxNativeZoom:16,maxZoom:22,attribution:'Labels © Esri, HERE, Garmin, OpenStreetMap contributors'}).addTo(m);
  if(item.type==='map'){
   for(const l of orderedPrintLayers(item,context.layers).slice().reverse()){
    let ml;const pane='print-'+l.id;const layerPane=m.createPane(pane);layerPane.style.zIndex=400+context.layers.length-orderedPrintLayers(item,context.layers).indexOf(l);layerPane.dataset.printLayer=l.id;
    if(l.metadata?.xyz)ml=L.tileLayer(l.metadata.xyz.url,{pane,crossOrigin:'anonymous',opacity:l.opacity??1,maxNativeZoom:l.metadata.xyz.maxZoom,maxZoom:22,attribution:esc(l.metadata.xyz.attribution)});
    else if(l.kind==='raster')ml=L.imageOverlay(l.url,[[l.bounds[1],l.bounds[0]],[l.bounds[3],l.bounds[2]]],{pane,opacity:l.opacity??.8,crossOrigin:'anonymous'});
    else if(l.metadata?.annotation)ml=annotationLayer(L,l,{pane});
    else ml=L.geoJSON(l.fc,{pane,style:f=>vectorStyle(l,f),pointToLayer:(f,ll)=>pointMarker(L,l,ll,{pane},f)});
    ml.addTo(m);if(l.kind==='vector'&&!l.metadata?.annotation)pointLabels(ml,{...l,_pane:pane},m.getBounds(),document);
   }
   if(['ticks','lines'].includes(item.grid)){
    const overlay=document.createElement('div');
    overlay.className='print-grid';content.append(overlay);
    function drawGrid(){
     const {markup,info}=mapGrid(m,item);
     overlay.innerHTML=markup?`<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none">${markup}</svg>`:'';
     overlay.dataset.info=info;
     const hint=settings.querySelector('[data-grid-info]');
     if(hint&&(quick||selected===item.id))hint.textContent=info;
    }
    drawGrid();m.on('moveend',drawGrid);
   }
   if(item.scale)L.control.scale({position:'bottomleft',metric:item.measurement!=='us',imperial:item.measurement==='us'}).addTo(m);
   if(item.north){const arrow=document.createElement('div');arrow.className='print-north';arrow.innerHTML='<span>N<br>▲</span>';arrow.firstChild.style.transform=`rotate(${angle}deg)`;content.append(arrow);}
   m.on('moveend',()=>{if(!quick&&editing!==item.id)return;item.center=[m.getCenter().lat,m.getCenter().lng];item.zoom=m.getZoom();persist();updateLocators();updateLegends(item.id);});
  }
  const cover=document.createElement('div');cover.className='print-map-edit';content.append(cover);
  const interactive=()=>!exporting&&(quick||editing===item.id);
  // Rotate pointer movement into the map's unrotated coordinate space.
  let pan;
  frame.addEventListener('pointerdown',e=>{if(!angle||!interactive()||e.button!==0)return;pan=[e.clientX,e.clientY];frame.setPointerCapture(e.pointerId);e.preventDefault();e.stopPropagation();});
  frame.addEventListener('pointermove',e=>{if(!pan)return;const [dx,dy]=rotatePoint((pan[0]-e.clientX)/view.scale,(pan[1]-e.clientY)/view.scale,-angle);pan=[e.clientX,e.clientY];m.panBy([dx,dy],{animate:false});});
  const end=()=>{pan=null;};frame.addEventListener('pointerup',end);frame.addEventListener('pointercancel',end);
  frame.addEventListener('wheel',e=>{if(!angle||!interactive())return;e.preventDefault();const r=frame.getBoundingClientRect(),ll=frameLatLng(m,(e.clientX-r.left)/view.scale,(e.clientY-r.top)/view.scale);m.setZoomAround(ll,m.getZoom()+(e.deltaY<0?1:-1));},{passive:false});
  m._enablePrintEditing=()=>{if(!angle){m.dragging.enable();m.scrollWheelZoom.enable();}};
  if(quick&&item.type==='map'){cover.style.display='none';m._enablePrintEditing();}
  if(item.type==='map'){const zoom=document.createElement('div');zoom.className='print-zoom';zoom.innerHTML='<button type="button" aria-label="Zoom map in">+</button><button type="button" aria-label="Zoom map out">−</button>';const buttons=zoom.querySelectorAll('button');buttons[0].onclick=()=>m.zoomIn();buttons[1].onclick=()=>m.zoomOut();zoom.onpointerdown=e=>e.stopPropagation();content.append(zoom);}

 }
 function field(label,html){return `<label>${label}${html}</label>`;}
 function number(label,name,value,min=0,max=2540){return field(label,`<input type="number" data-field="${name}" value="${Number.isFinite(value)?Number(value.toFixed(4)):value}" min="${min}" max="${max}" step="any">`);}
 function renderSettings(){
  const item=page.items.find(i=>i.id===selected);let body='';
  if(quick&&!item){const m=activeMaps()[0],legend=page.items.find(i=>i.type==='legend');body='<h3>Export image</h3>'+field('Width (px)',`<input type="number" data-quick="width" min="96" max="9600" value="${Math.round(page.width*px)}">`)+field('Height (px)',`<input type="number" data-quick="height" min="96" max="9600" value="${Math.round(page.height*px)}">`)+field('Resolution',`<select data-page-field="resolution">${[1,2,3,4].map(v=>`<option value="${v}" ${page.resolution===v?'selected':''}>${v}×</option>`).join('')}</select>`)+field('Format',`<select data-page-field="format">${['PNG','JPG','PDF','Vector PDF','SVG'].map(v=>`<option ${page.format===v?'selected':''}>${v}</option>`).join('')}</select>`);
   if(page.format==='JPG')body+=field('JPG quality',`<input type="range" min="0.1" max="1" step="0.05" data-page-field="quality" value="${page.quality}">`);
   for(const [name,label,checked]of [['legend','Legend',!legend.hidden],['scale','Scale bar',m.scale],['frame','Map frame',m.frame],['title','Map title',page.title],['description','Description',page.description]])body+=`<label><input type="checkbox" data-quick="${name}" ${checked?'checked':''}>${label}</label>`;
   body+=gridSettings(m);
   body+=field('Map rotation (° clockwise)',`<input type="number" data-quick="bearing" value="${bearing(m.bearing)}" min="0" max="360">`)+ '<button data-command="north">Point north</button><button data-command="fit-legend">Fit legend height</button>';
   body+=field('Scale units',`<select data-quick="measurement"><option value="metric">Metric</option><option value="us" ${m.measurement==='us'?'selected':''}>US</option></select>`)+'<p class="print-help">Drag or scroll inside the preview to pan and zoom. Drag the legend or its corner to move or resize it.</p>';
  }else if(item){body=`<h3>${esc(item.type[0].toUpperCase()+item.type.slice(1))}</h3>`;
   if(item.type==='legend'){
    body+=`<label><input type="checkbox" data-field="collapsed" ${item.collapsed?'checked':''}>Collapse legend</label><p class="print-help">Show one row per layer without its categories.</p>`;
    const fitted=sheet.querySelector(`[data-item="${item.id}"][data-fitted-legend]`);
    if(fitted)body+=`<p class="print-help">${esc(fitted.title)}</p>`;
   }
   body+=number('X (mm)','x',item.x)+number('Y (mm)','y',item.y)+number('Width (mm)','w',item.w,5)+number('Height (mm)','h',item.h,5);
   const frame=itemFrame(item);body+='<fieldset><legend>Box frame</legend>'+`<label><input type="checkbox" data-field="frame" ${frame.enabled?'checked':''}>Show frame</label>`+field('Frame colour',`<input type="color" data-field="frameColor" value="${frame.color}">`)+number('Frame thickness (px)','frameWidth',frame.width,.25,10)+'</fieldset><p class="print-help">Drag the box to move it. Drag any corner to resize, or enter exact dimensions above. Arrow keys move the selected box. Hold Shift for larger steps.</p>';
   if(!quick)body+='<p class="print-help">Snap aligns edges and centres. Hold Alt while dragging to bypass it.</p>';
   if(item.type==='image')body+='<button data-command="replace-image">Replace image / logo</button><p class="print-help">Images keep their proportions inside the box.</p>';
   if(item.type==='text'){const f=textFormat(item);body+=field('Text box content',`<textarea data-field="text" rows="4">${esc(item.text)}</textarea>`)+field('Font',`<select data-field="fontFamily">${[['sans','Arial'],['serif','Times New Roman'],['mono','Courier New']].map(([key,label])=>`<option value="${key}" ${f.font===key?'selected':''}>${label}</option>`).join('')}</select>`)+number('Text size (px)','fontSize',f.size,6,200);
    body+='<div class="print-text-style">'+[['bold','Bold'],['italic','Italic'],['underline','Underline']].map(([key,label])=>`<label><input type="checkbox" data-field="${key}" ${f[key]?'checked':''}>${label}</label>`).join('')+'</div>'+field('Text colour',`<input type="color" data-field="textColor" value="${f.color}">`)+field('Alignment',`<select data-field="textAlign">${['left','center','right'].map(a=>`<option value="${a}" ${f.align===a?'selected':''}>${a==='center'?'Centre':a[0].toUpperCase()+a.slice(1)}</option>`).join('')}</select>`)+number('Line spacing','lineHeight',f.lineHeight,1,3)+number('Text padding (px)','textPadding',f.padding,0,80)+`<label><input type="checkbox" data-field="textBackground" ${item.textBackground?'checked':''}>Fill text box background</label>`+field('Text background colour',`<input type="color" data-field="backgroundColor" value="${f.background==='none'?'#ffffff':f.background}">`)+'<p class="print-help">Formatting applies to the whole text box. Tokens: {{ map.title }}, {{ map.description }}, {{ current.date }}</p>';
   }
   if(item.type==='section')body+=field('Background',`<input type="color" data-field="color" value="${item.color||'#e8eee9'}">`);
   if(item.type==='map'){body+=gridSettings(item);body+='<button data-command="pan-map">Pan / zoom map</button><p class="print-help">Double-click inside the map to pan and zoom. Double-click outside the map box to finish (or press Esc).</p>'+field('Basemap',`<select data-field="basemap">${['street','satellite','hybrid','light','dark',...(context.basemapSettings?.custom?['custom']:[]),...(context.basemapSettings?.color?['solid']:[]),'none'].map(v=>`<option value="${v}" ${(item.basemap||context.basemap)===v?'selected':''}>${v}</option>`).join('')}</select>`);
    body+=number('Map rotation (° clockwise)','bearing',bearing(item.bearing),0,360)+'<button data-command="north">Point north</button>';
    for(const [name,label] of [['north','North arrow'],['scale','Scale bar']])body+=`<label><input type="checkbox" data-field="${name}" ${item[name]?'checked':''}>${label}</label>`;
    body+=field('Scale units',`<select data-field="measurement"><option value="metric">Metric</option><option value="us" ${item.measurement==='us'?'selected':''}>US</option></select>`)+`<div class="print-layer-list print-layer-order"><strong>Layer order</strong><p class="print-help">Top of list draws on top. Use arrows to reorder.</p>${orderedPrintLayers(item,context.layers,true).map((l,index,all)=>`<div class="print-layer-row"><label><input type="checkbox" data-layer="${esc(l.id)}" ${(item.layers||[]).includes(l.id)?'checked':''}>${esc(l.name)}</label><button type="button" data-layer-up="${esc(l.id)}" aria-label="Move ${esc(l.name)} up" ${index===0?'disabled':''}>↑</button><button type="button" data-layer-down="${esc(l.id)}" aria-label="Move ${esc(l.name)} down" ${index===all.length-1?'disabled':''}>↓</button></div>`).join('')}</div>`;
   }
   if(['legend','locator'].includes(item.type))body+=field('Target map',`<select data-field="target">${activeMaps().map((m,i)=>`<option value="${m.id}" ${targetFor(item)?.id===m.id?'selected':''}>Map ${i+1}</option>`).join('')}</select>`);
   if(item.type==='legend'){body+=`<label><input type="checkbox" data-field="autoColumns" ${item.autoColumns!==false?'checked':''}>Fit columns to legend box</label>`+(item.autoColumns===false?number('Legend columns','columns',item.columns||1,1,16):'')+number('Legend text size','fontSize',item.fontSize||12,6,40)+`<label><input type="checkbox" data-field="showCounts" ${item.showCounts?'checked':''}>Show feature counts</label><div class="print-layer-list"><strong>Legend entries in view</strong>${legendLayers(item).map(l=>`<label><input type="checkbox" data-legend="${esc(l.id)}" ${!(item.hiddenLayers||[]).includes(l.id)?'checked':''}><b>${esc(l.name)}</b></label>${item.collapsed?'':legendEntries(l).map(entry=>`<label><input type="checkbox" data-entry="${esc(entry.key)}" ${!item.hiddenEntries?.includes(entry.key)?'checked':''}>${esc(entry.label)}<input aria-label="Legend label ${esc(entry.label)}" data-entry-label="${esc(entry.key)}" value="${esc(item.entryLabels?.[entry.key]??entry.label)}"></label>`).join('')}`).join('')}</div><button data-command="fit-legend">Fit legend height</button>`;}

   body+='<button data-command="bring-front">Bring to front</button><button data-command="send-back">Send to back</button><button data-command="duplicate">Duplicate</button><button data-command="delete">Remove element</button><button data-command="page-settings">Page settings</button>';
  }else{
   const size=paperSize(page);
   body='<h3>Page settings</h3><p class="print-help">Scroll to zoom the layout. Hold Space or the middle mouse button and drag to pan. Double-click a map to edit its contents.</p>'+field('Page name',`<input data-page-field="name" value="${esc(page.name)}">`)+field('Page size',`<select data-size><option value="custom">Custom</option>${Object.keys(sizes).map(v=>`<option value="${v}" ${size===v?'selected':''}>${v==='Tabloid'?'11 × 17':v}</option>`).join('')}</select>`)+field('Display units',`<select data-page-field="units">${['mm','cm','in','px'].map(v=>`<option ${page.units===v?'selected':''}>${v}</option>`).join('')}</select>`);
   const unit=page.units||'mm',factor={mm:1,cm:10,in:25.4,px:25.4/96}[unit];body+=field(`Width (${unit})`,`<input type="number" data-dimension="width" value="${+(page.width/factor).toFixed(3)}" min="${25.4/factor}" max="${2540/factor}" step="any">`)+field(`Height (${unit})`,`<input type="number" data-dimension="height" value="${+(page.height/factor).toFixed(3)}" min="${25.4/factor}" max="${2540/factor}" step="any">`)+'<button data-command="orientation">Swap orientation</button>';
   body+=field('Format',`<select data-page-field="format">${['PDF','Vector PDF','SVG','PNG','JPG'].map(v=>`<option ${page.format===v?'selected':''}>${v}</option>`).join('')}</select>`)+field('DPI',`<select data-page-field="dpi">${[150,300,600].map(v=>`<option ${page.dpi===v?'selected':''}>${v}</option>`).join('')}</select>`)+`<button data-command="delete-page" ${pages.length===1?'disabled title="Keep at least one page"':''}>Delete page</button>`;
  }
  const dimensions=quick?imageExportSize(Math.round(page.width*px),Math.round(page.height*px),page.resolution):exportSize(page.width,page.height,page.dpi);body+=`<p class="print-status" role="status">${dimensions.width} × ${dimensions.height} px${dimensions.reduced?` · Reduced to ${dimensions.dpi} DPI to stay within this browser’s 32-megapixel / 16,384-pixel limit.`:''}</p><button class="print-export" data-command="export">Export ${page.format}</button>${!quick?'<button class="print-export" data-command="export-all">Export all pages as PDF</button><label>Combined PDF content<select data-page-field="pdfContent"><option value="vector" '+(page.pdfContent!=='raster'?'selected':'')+'>Editable vectors</option><option value="raster" '+(page.pdfContent==='raster'?'selected':'')+'>Raster images</option></select></label>':''}<p class="print-help">SVG and Vector PDF keep geometry and text editable; imagery remains raster. PDF uses a raster page. Credits are retained. ${temporary?'Export before closing. This layout is temporary.':'Layouts save on this device.'}</p>`;settings.innerHTML=body;
  const hint=settings.querySelector('[data-grid-info]');
  if(hint)hint.textContent=sheet.querySelector(`[data-item="${quick?activeMaps()[0].id:selected}"] .print-grid`)?.dataset.info||'';
 }
 function render(){renderPages();renderSheet();renderSettings();if(!exporting)view.update(page);}
 function add(type){if(type==='image'){uploadPurpose='image';root.querySelector('.print-image-input').click();return;}const item={id:crypto.randomUUID(),type,x:15,y:30,w:type==='map'?150:70,h:type==='map'?100:40};if(type==='map')Object.assign(item,{center:context.center,zoom:context.zoom,layers:context.layers.map(l=>l.id),north:true,scale:true,measurement:'metric'});if(type==='text')Object.assign(item,{text:'Enter your text',fontSize:20,h:15});if(type==='section')item.color='#e8eee9';if(['legend','locator'].includes(type))item.target=activeMaps()[0]?.id;if(type==='section')page.items.unshift(item);else page.items.push(item);selected=item.id;render();view.reveal(sheet.querySelector('.selected'));persist();if(type==='text'){const input=settings.querySelector('textarea');input?.focus();input?.select();}}
 root.querySelector('.print-image-input').onchange=async e=>{const file=e.target.files[0];if(!file)return;try{const [image]=await readImages(file);const reader=new FileReader();const src=await new Promise((resolve,reject)=>{reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(image.image.blob);});const existing=uploadPurpose==='replace'?page.items.find(i=>i.id===selected&&i.type==='image'):null;if(existing){existing.src=src;delete existing.useWorkspaceLogo;}
  else if(uploadPurpose==='logo'){
   const placed=placeCompanyLogo(page,src,{quick,explicit:true});
   delete placed.useWorkspaceLogo;selected=placed.id;
  }else{const w=Math.min(50,page.width-15),h=Math.min(page.height-15,w*image.image.height/image.image.width);const item={id:crypto.randomUUID(),type:'image',label:file.name,x:15,y:15,w,h,src,frame:true};page.items.push(item);selected=item.id;}render();view.reveal(sheet.querySelector('.selected'));persist();}catch(error){status(error.message);}finally{e.target.value='';}};
 root.addEventListener('input',e=>{
  if(e.target.dataset.quick==='bearing'||e.target.dataset.field==='bearing'){const item=quick?activeMaps()[0]:page.items.find(i=>i.id===selected);if(item){item.bearing=bearing(e.target.value);renderSheet();persist();}}
  if(e.target.dataset.pageField==='name'){page.name=e.target.value;const label=sidebar.querySelector('[aria-current="page"] .print-page-name');if(label)label.textContent=label.title=page.name||'Untitled page';persist();}
  if(e.target.dataset.field==='text'){const item=page.items.find(i=>i.id===selected);if(item){item.text=e.target.value;const text=sheet.querySelector(`[data-item="${item.id}"] .print-formatted-text`);if(text)text.innerHTML=renderText(item);persist();}}
  if(e.target.dataset.entryLabel){const item=page.items.find(i=>i.id===selected);if(item){item.entryLabels={...item.entryLabels,[e.target.dataset.entryLabel]:e.target.value};renderSheet();persist();}}
  if(e.target.dataset.pageField==='quality'){page.quality=Number(e.target.value);persist();}
 });
 root.addEventListener('change',e=>{try{
  const field=e.target.dataset.field;
  const item=quick&&field?.startsWith('grid')?activeMaps()[0]:page.items.find(i=>i.id===selected);
  if(field&&item){item[field]=e.target.type==='checkbox'?e.target.checked:e.target.type==='number'?Number(e.target.value):e.target.value;if(['x','y','w','h'].includes(field)){if(!Number.isFinite(item[field]))throw Error('Enter a valid dimension.');item.w=Math.min(Math.max(5,item.w),page.width);item.h=Math.min(Math.max(5,item.h),page.height);moveItem(item,0,0,page);}}
  if(e.target.dataset.layer&&item){item.layers=e.target.checked?[...new Set([...item.layers,e.target.dataset.layer])]:item.layers.filter(id=>id!==e.target.dataset.layer);}
  if(e.target.dataset.entry&&item){item.hiddenEntries=e.target.checked?(item.hiddenEntries||[]).filter(k=>k!==e.target.dataset.entry):[...(item.hiddenEntries||[]),e.target.dataset.entry];}
  if(e.target.dataset.entryLabel&&item){item.entryLabels={...item.entryLabels,[e.target.dataset.entryLabel]:e.target.value};}
  if(e.target.dataset.legend&&item){item.hiddenLayers=e.target.checked?(item.hiddenLayers||[]).filter(id=>id!==e.target.dataset.legend):[...(item.hiddenLayers||[]),e.target.dataset.legend];}
  if(e.target.dataset.pageField==='name')return;
  if(e.target.dataset.pageField){const field=e.target.dataset.pageField;page[field]=['dpi','resolution','quality'].includes(field)?Number(e.target.value):e.target.value;}
  if(e.target.dataset.quick){const field=e.target.dataset.quick,m=activeMaps()[0],legend=page.items.find(i=>i.type==='legend');if(['width','height'].includes(field)){const value=Number(e.target.value);if(value<96||value>9600||!Number.isFinite(value))throw Error('Choose 96–9,600 pixels.');page[field]=value/px;m.w=page.width;m.h=page.height;moveItem(legend,0,0,page);for(const logo of page.items.filter(isCompanyLogo)){logo.w=Math.min(logo.w,page.width);logo.h=Math.min(logo.h,page.height);moveItem(logo,0,0,page);}}else if(field==='legend')legend.hidden=!e.target.checked;else if(field==='scale'||field==='frame')m[field]=e.target.checked;else if(field==='measurement')m.measurement=e.target.value;else if(field==='bearing')m.bearing=bearing(e.target.value);else page[field]=e.target.checked;}
  if(e.target.dataset.dimension){const factor={mm:1,cm:10,in:25.4,px:25.4/96}[page.units||'mm'],value=Number(e.target.value)*factor;if(!Number.isFinite(value)||value<25.4||value>2540)throw Error('Page dimensions must be between 1 and 100 inches.');resizePage(page,e.target.dataset.dimension==='width'?value:page.width,e.target.dataset.dimension==='height'?value:page.height);}
  if(e.target.hasAttribute('data-size')&&sizes[e.target.value]){
   const [short,long]=sizes[e.target.value];
   resizePage(page,...(page.width>page.height?[long,short]:[short,long]));
  }
  render();persist();
 }catch(error){renderSettings();status(error.message);}});
 sheet.addEventListener('pointerdown',e=>{
  if(exporting||drag||e.button!==0||editing)return;
  const el=e.target.closest('.print-item');
  if(quick&&el?.dataset.item===activeMaps()[0]?.id)return;
  if(!el){select(null);return;}
  const item=page.items.find(i=>i.id===el.dataset.item);
  select(item.id);
  drag={item,el,pointer:e.pointerId,x:e.clientX,y:e.clientY,start:structuredClone(item),corner:e.target.dataset.corner};
  // Capture on the original target to keep double-clicks on the map cover.
  e.target.setPointerCapture(e.pointerId);
  e.preventDefault();
 });
 sheet.addEventListener('pointermove',e=>{
  if(drag?.pointer!==e.pointerId)return;
  const dx=e.clientX-drag.x,dy=e.clientY-drag.y,unit=px*view.scale;
  if(!drag.moved&&Math.hypot(dx,dy)<3)return;
  drag.moved=true;
  const {frame,guides}=dragFrame(drag.start,page,dx/unit,dy/unit,drag.corner,unit,view.snap&&!e.altKey);
  Object.assign(drag.item,frame);
  Object.assign(drag.el.style,{left:frame.x*px+'px',top:frame.y*px+'px',width:frame.w*px+'px',height:frame.h*px+'px'});
  view.guides({x:guides.x==null?null:guides.x*px,y:guides.y==null?null:guides.y*px});
 });
 function finishDrag(e){
  if(drag?.pointer!==e.pointerId)return;
  const changed=['x','y','w','h'].some(key=>drag.item[key]!==drag.start[key]);
  drag=null;view.guides();
  if(changed){renderSheet();renderSettings();persist();}
 }
 for(const event of ['pointerup','pointercancel','lostpointercapture'])sheet.addEventListener(event,finishDrag);
 function enterMapEditing(item){if(!item||item.type!=='map'||exporting)return;view.releaseHand();select(item.id);editing=item.id;root.classList.add('print-editing-map');maps.get(item.id)?._enablePrintEditing();sheet.querySelector(`[data-item="${item.id}"]`)?.classList.add('editing');root.querySelector('.print-edit-hint').hidden=false;status('Drag to pan and scroll to zoom. Select Done or press Esc to finish.');}
 root.addEventListener('dblclick',e=>{if(exporting||quick||view.panning||e.target.closest('.print-toolbar'))return;const id=e.target.closest('.print-item')?.dataset.item;if(editing&&id!==editing){e.preventDefault();e.stopPropagation();stopEditing();renderSheet();renderSettings();persist();status('Map view saved. Back to layout editing.');return;}if(id&&id!==editing)enterMapEditing(page.items.find(i=>i.id===id));},true);
 async function waitForMaps(signal){
  await document.fonts.ready;for(const m of maps.values())m.invalidateSize();
  const start=Date.now();while(!closeRequested&&[...maps.values()].some(m=>{let loading=false;m.eachLayer(l=>{if(l.isLoading?.())loading=true;});return loading;})){signal?.throwIfAborted();if(Date.now()-start>20000)throw Error('Some map tiles are still loading. Wait or choose another basemap, then retry.');await sleep(100);}
  if(closeRequested)return;
  await Promise.all([...sheet.querySelectorAll('img')].map(img=>img.decode?.().catch(()=>{})));
  if([...sheet.querySelectorAll('img')].some(i=>!i.complete||!i.naturalWidth))throw Error('Some map images could not load. Choose another basemap or remove the unavailable layer.');
 }
 async function exportPage(all=false){
  if(exporting||drag)return;exporting=true;sheet.style.zoom=1;stopEditing();selected=null;let exportStatus='';const original=page,selection=all?[...pages]:[page],vector=all?page.pdfContent!=='raster':page.format==='Vector PDF';
  pdfProgress.clear();
  const signal=all?pdfProgress.start():null;
  let pageLabel='',fittedPages=0;
  root.classList.add('print-exporting');const busy=()=>{for(const b of root.querySelectorAll('.print-body button,.print-body input,.print-body select,.print-body textarea'))b.disabled=true;};busy();
  try{
   let pdf;const pdfOutput=all||page.format.includes('PDF');
   for(let index=0;index<selection.length;index++){
    if(closeRequested)return;
    page=selection[index];
    pageLabel=`Page ${index+1} of ${selection.length} · ${page.name}`;
    if(all){pdfProgress.update(pageLabel);await sleep(16);signal.throwIfAborted();}
    render();busy();status(`Preparing page ${index+1} of ${selection.length}. Keep this tab visible…`);
    if(sheet.querySelector('[data-fitted-legend]'))fittedPages++;
    await waitForMaps(signal);signal?.throwIfAborted();if(closeRequested)return;
    const dimensions=quick?imageExportSize(Math.round(page.width*px),Math.round(page.height*px),page.resolution):exportSize(page.width,page.height,page.dpi),ratio=dimensions.width/(page.width*px);
    if(pdfOutput){if(!pdf){const {jsPDF}=await import('jspdf');pdf=new jsPDF({orientation:page.width>page.height?'landscape':'portrait',unit:'mm',format:[page.width,page.height],compress:true});}else pdf.addPage([page.width,page.height],page.width>page.height?'landscape':'portrait');}
    if(vector||(!all&&page.format==='SVG')){const svg=await pageSVG(page,context,maps,{quick,pixelRatio:ratio});signal?.throwIfAborted();if(closeRequested)return;if(pdfOutput)await vectorPDF(pdf,svg,page.width,page.height);else downloadBlob(new Blob([svg],{type:'image/svg+xml'}),filename(page)+'.svg');}
    else{const {toCanvas}=await import('html-to-image');const canvas=await toCanvas(sheet,{style:{margin:'0',boxShadow:'none',zoom:'1'},width:page.width*px,height:page.height*px,backgroundColor:'#ffffff',pixelRatio:ratio,skipAutoScale:true,filter:node=>!['resize','print-map-edit','print-zoom','leaflet-control-zoom'].some(c=>node.classList?.contains(c)),fontEmbedCSS:''});
     signal?.throwIfAborted();if(closeRequested)return;
     if(pdfOutput)pdf.addImage(canvas.toDataURL('image/png'),'PNG',0,0,page.width,page.height);
     else{const blob=await new Promise(r=>canvas.toBlob(r,page.format==='JPG'?'image/jpeg':'image/png',page.quality??.95));if(closeRequested)return;if(!blob)throw Error('This browser could not encode the page. Choose a lower DPI.');downloadBlob(blob,filename(page)+(page.format==='JPG'?'.jpg':'.png'));}
    }
   }
   if(all){
    signal.throwIfAborted();pdfProgress.update('Finishing PDF…');await sleep(16);signal.throwIfAborted();
    exportStatus=`PDF ready · ${selection.length} ${selection.length===1?'page':'pages'}`;
    if(fittedPages)exportStatus+=` · Legends resized on ${fittedPages} ${fittedPages===1?'page':'pages'}`;
    if(closeRequested)return;
    pdfProgress.download(pdf.output('blob'),filename(null)+' — All pages.pdf',exportStatus);
   }else{
    if(pdf&&!closeRequested)pdf.save(filename(page)+'.pdf');
    exportStatus='Export complete.';
   }
  }catch(error){
   exportStatus=signal?.aborted?'Export cancelled.':(all?pageLabel+' · ':'')+'Export failed: '+(error.message||'Could not render the page.');
   if(all)pdfProgress.finish(exportStatus);
  }
  finally{page=original;exporting=false;root.classList.remove('print-exporting');if(closeRequested)close();else{render();status(exportStatus);}}
 }
 function filename(p){return (context.title+(!quick&&p?' — '+p.name:'')).replace(/[^\p{L}\p{N} ._-]/gu,'_');}

 function removeElement(id){const item=page.items.find(i=>i.id===id);if(!item)return;if(quick&&item.type==='map'){status('The image export needs its map.');return;}stopEditing();if(isCompanyLogo(item))page.logoRemoved=true;if(quick&&item.type==='legend')item.hidden=true;else page.items=page.items.filter(i=>i.id!==id);if(selected===id)selected=null;render();persist();status('Element removed.');}
 function duplicate(){const item=page.items.find(i=>i.id===selected);if(!item)return;const copy=structuredClone(item);copy.id=crypto.randomUUID();moveItem(copy,5,5,page);page.items.push(copy);selected=copy.id;render();persist();}
 async function close(discard=false){
  if(closed)return;
  if(exporting){if(temporary)closeRequested=true;return;}
  closed=true;clearTimeout(saveTimer);
  if(!temporary&&!discard){await saving;try{await writePrintLayout(key,pages);}catch{}}
  pdfProgress.clear();observer.disconnect();view.destroy();cleanupMaps();document.removeEventListener('keydown',keyboard);root.remove();if(app)app.inert=false;previousFocus?.focus();context.onClose?.();}
 function keyboard(e){if(closed||drag)return;if(!exporting&&!editing&&!e.target.closest('input,textarea,select,button')&&['Delete','Backspace'].includes(e.key)&&selected){e.preventDefault();removeElement(selected);return;}if(!exporting&&!editing&&!e.target.closest('input,textarea,select')&&['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){const item=page.items.find(i=>i.id===selected);if(item){e.preventDefault();const step=e.shiftKey?5:1;moveItem(item,e.key==='ArrowLeft'?-step:e.key==='ArrowRight'?step:0,e.key==='ArrowUp'?-step:e.key==='ArrowDown'?step:0,page);renderSheet();renderSettings();persist();}return;}if(exporting){if(e.key==='Escape'||((e.metaKey||e.ctrlKey)&&['p','d'].includes(e.key.toLowerCase())))e.preventDefault();return;}if(e.key==='Escape'){e.preventDefault();if(editing){stopEditing();renderSheet();renderSettings();persist();}else if(view.panning)view.releaseHand();else select(null);}if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='d'){e.preventDefault();duplicate();}if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='p'){e.preventDefault();void exportPage();}}
 document.addEventListener('keydown',keyboard);
 root.addEventListener('click',async e=>{if(exporting)return;const addType=e.target.closest('[data-add]')?.dataset.add;if(addType){add(addType);return;}if(e.target.closest('[data-page-add]')){stopEditing();page=newPage();placeCompanyLogo(page,workspaceLogo);let n=pages.length+1;while(pages.some(p=>p.name==='Page '+n))n++;page.name='Page '+n;pages.push(page);selected=null;render();persist();return;}
  const removeId=e.target.closest('[data-remove-item]')?.dataset.removeItem;if(removeId){removeElement(removeId);return;}
  const orderButton=e.target.closest('[data-layer-up],[data-layer-down]');if(orderButton){const item=page.items.find(i=>i.id===selected);if(item){reorderPrintLayer(item,context.layers,orderButton.dataset.layerUp||orderButton.dataset.layerDown,orderButton.hasAttribute('data-layer-up')?-1:1);render();persist();}return;}
  const picked=e.target.closest('[data-select-item]')?.dataset.selectItem;if(picked){select(picked);view.reveal(sheet.querySelector('.selected'));return;}
  const command=e.target.closest('[data-command]')?.dataset.command;if(!command)return;
  if(command==='upload-logo'||command==='replace-image'){uploadPurpose=command==='upload-logo'?'logo':'replace';root.querySelector('.print-image-input').click();return;}
  if(command==='bring-front'||command==='send-back'){const index=page.items.findIndex(i=>i.id===selected);if(index>=0){const [item]=page.items.splice(index,1);if(command==='bring-front')page.items.push(item);else page.items.unshift(item);}render();persist();return;}
  if(command==='done-map'){stopEditing();renderSheet();renderSettings();persist();return;}
  if(command==='fit-page'){view.reset();return;}if(command==='actual-size'){view.actual();return;}
  if(command==='pan-map'){enterMapEditing(page.items.find(i=>i.id===selected));return;}
  if(command==='workspace-logo'){
   if(!workspaceLogo){uploadPurpose='logo';root.querySelector('.print-image-input').click();return;}
   stopEditing();const logo=placeCompanyLogo(page,workspaceLogo,{quick,explicit:true});
   page.items=page.items.filter(i=>i!==logo);page.items.push(logo);
   selected=logo.id;render();view.reveal(sheet.querySelector('.selected'));persist();return;
  }
  if(command==='close')return close();if(command==='export')return exportPage();if(command==='export-all')return exportPage(true);if(command==='duplicate')return duplicate();
  if(command==='north'){const m=quick?activeMaps()[0]:page.items.find(i=>i.id===selected);if(m)m.bearing=0;}
  if(command==='fit-legend'){const item=quick?page.items.find(i=>i.type==='legend'):page.items.find(i=>i.id===selected);if(item?.type==='legend'){const result=legendSVG(legendLayers(item),item,item.w*px,item.h*px,{title:quick&&page.title?context.title:'Legend',description:quick&&page.description?context.description:''});item.h=Math.min(page.height-item.y,result.height/px);}}
  if(command==='page-settings'){select(null);return;}if(command==='delete'){removeElement(selected);return;}
  if(command==='orientation')resizePage(page,page.height,page.width);
  if(command==='delete-page'){
   if(quick||pages.length<2||exporting)return;
   if(!window.confirm(`Delete “${page.name||'Untitled page'}” and all its elements?`))return;
   stopEditing();const index=pages.indexOf(page);pages.splice(index,1);
   page=pages[Math.min(index,pages.length-1)];selected=null;
   render();persist();sidebar.querySelector('[aria-current="page"]')?.focus();return;
  }
  if(command==='save-template'&&!temporary){
   const dialog=document.createElement('dialog');dialog.className='print-template-picker';
   dialog.innerHTML='<form><h2>Save custom layout</h2><p>Keep this page’s text boxes, logo, frames and arrangement for next time. Saved layouts are available in My layouts on this browser and device.</p><label>Layout name<input name="layoutName" required maxlength="100" autocomplete="off"></label><p role="status"></p><button type="button" data-dismiss>Cancel</button><button type="submit">Save custom layout</button></form>';
   root.append(dialog);dialog.showModal();const input=dialog.querySelector('input');input.value=page.name;input.focus();input.select();
   dialog.oncancel=()=>dialog.remove();dialog.querySelector('[data-dismiss]').onclick=()=>dialog.remove();
   dialog.querySelector('form').onsubmit=async event=>{event.preventDefault();const name=input.value.trim();if(!name){input.setCustomValidity('Enter a layout name.');input.reportValidity();return;}const button=dialog.querySelector('[type=submit]');button.disabled=true;try{const templates=await readPrintLayout(templateKey)||[];templates.push({name,projectId:context.projectId,page:structuredClone(page)});await writePrintLayout(templateKey,templates);dialog.remove();status('Custom layout “'+name+'” saved. Open My layouts to use it again.');}catch(error){dialog.querySelector('[role=status]').textContent='Could not save layout: '+error.message;button.disabled=false;}};
   input.oninput=()=>input.setCustomValidity('');return;
  }
  if(command==='templates'){
   const saved=temporary?[]:await readPrintLayout(templateKey)||[],templates=[...saved,...sampleLayouts({...context,workspaceLogo})],picker=document.createElement('dialog');picker.className='print-template-picker';
   picker.innerHTML=(temporary?'<h2>Sample layouts</h2><p>Choose a layout to add a page using this map.</p>':'<h2>My layouts</h2><p>Your custom layouts are saved in this browser on this device. Choose one to add a page using the current project’s map.</p>'+(!saved.length?'<p>No custom layouts yet. Use Save custom layout to keep your own design.</p>':''))+'<div class="print-template-grid">'+templates.map((t,index)=>`<button data-template="${index}"><span class="print-template-thumb" style="aspect-ratio:${t.page.width}/${t.page.height};max-width:${100*t.page.width/t.page.height}px">${t.page.items.map(item=>`<i style="left:${item.x/t.page.width*100}%;top:${item.y/t.page.height*100}%;width:${item.w/t.page.width*100}%;height:${item.h/t.page.height*100}%;background:${item.type==='map'?'#dce6ed':item.type==='text'?'#8896a2':'#edf0f3'}"></i>`).join('')}</span><strong>${index<saved.length?esc(t.name):paperSize(t.page)+' '+(t.page.width>t.page.height?'Landscape':'Portrait')}</strong><small>${index<saved.length?'Custom layout':'Permit map frame'}</small></button>`).join('')+'</div><button data-dismiss>Cancel</button>';
   root.append(picker);picker.showModal();picker.oncancel=()=>picker.remove();picker.querySelector('[data-dismiss]').onclick=()=>picker.remove();picker.querySelectorAll('[data-template]').forEach(button=>button.onclick=()=>{const template=templates[Number(button.dataset.template)],copy=structuredClone(template.page);copy.id=crypto.randomUUID();copy.name=template.name;for(const item of copy.items)if(item.type==='map'){item.center=context.center;item.zoom=context.zoom;if(template.projectId!==context.projectId&&!(item.layers||[]).some(id=>context.layers.some(l=>l.id===id))){item.layers=context.layers.map(l=>l.id);delete item.layerOrder;}else{item.layers=(item.layers||[]).filter(id=>context.layers.some(l=>l.id===id));item.layerOrder=orderedPrintLayers(item,context.layers,true).map(l=>l.id);}}stopEditing();placeCompanyLogo(copy,workspaceLogo);pages.push(copy);page=copy;selected=null;picker.remove();render();persist();});return;
  }
  render();persist();
 });
 const observer=installPrintSplitter(root,()=>{if(!exporting)view.resize();});
 try{render();}catch(error){await close(true);throw error;}
 if(temporary)root.querySelector('[data-command="close"]').focus();
 else if(!quick)root.querySelector('.print-stage').focus({preventScroll:true});
 return {close};
}
