import {sessionBusyMessage} from './session-lock.js';
import {editPinLabel} from './pin-label.js';
import {drawnPoint,pointFields,fillPointCoordinates} from './drawn-points.js';
import {pointLabels} from './point-labels.js';
import {layerStyle,vectorStyle,pointMarker} from './layer-style.js';
import {bindLineDistance,lineDistanceText} from './line-distance.js';
import {geometrySection} from './dxf-sections.js';
import {drawGeometry,editOperation,vertices,moveVertex,snapCoordinate,validateGeometry} from './geometry-edit.js';
import {escapeHTML as esc} from './explore-dialogs.js';
import {featureBounds} from './explore-data.js';
import {editFeatureAttributes} from './feature-attributes.js';
export function installGeometryEditor({L,map,getEngine,getLayers,isVisible,canEdit,save,notify,onPreviewLayer=()=>{}}){
 map.createPane('geometry-edit-preview').style.zIndex='650';map.createPane('geometry-edit-handles').style.zIndex='651';
 const panel=document.createElement('section');panel.className='geometry-editor';panel.hidden=true;panel.setAttribute('aria-label','Draw and edit layers');document.querySelector('.map-area').append(panel);
 panel.innerHTML=`<div class="info-heading"><strong data-drawing-title>Draw &amp; edit</strong><button data-close aria-label="Close drawing tools">×</button></div><label data-pin-label-row hidden>Pin label (optional)<input data-pin-label maxlength="200" placeholder="Name this pin before placing it"></label><div class="drawing-style-controls"><label>Colour<input type="color" data-draw-color value="#315d49"></label><label>Opacity<span><input type="range" data-draw-opacity min="0" max="1" step="0.05" value="0.9"><output data-opacity-output>90%</output></span></label><label>Width<span><input type="range" data-draw-width min="0" max="12" step="0.5" value="4"><output data-width-output>4</output></span></label><label>Style<select data-draw-line-style><option value="solid">Solid</option><option value="dashed">Dashed</option><option value="dotted">Dotted</option></select></label><label>Distance<input type="checkbox" data-draw-distance role="switch"></label><label>Fill opacity<input type="range" data-draw-fill min="0" max="1" step="0.05" value="0.25"></label><label>Area<input type="checkbox" data-draw-area role="switch"></label><small data-style-scope>Style applies to this drawing layer.</small></div><details data-edit-options><summary>Layer and editing tools</summary><label>Layer<select data-layer></select></label><label>Layer name<input data-name maxlength="160"></label><div class="geometry-actions"><button data-mode="select" title="Select features">↖ Select</button><button data-mode="point">• Point</button><button data-mode="line">╱ Line</button><button data-mode="polygon">⬠ Shape</button><button data-mode="rectangle">▭ Rectangle</button><button data-mode="circle">○ Circle</button><button data-mode="vertices">◇ Vertices</button><button data-mode="cut">✂ Cut</button><button data-mode="inside">▣ Keep inside</button><button data-mode="outside">▧ Trim inside</button><button data-merge>⋈ Merge</button><button data-attributes>☷ Attributes</button></div><label class="snap-option"><input type="checkbox" data-snap checked> Snap to visible points / vertices (12 px)</label></details><p data-hint class="field-note"></p><div class="geometry-actions"><button data-finish>Finish sketch</button><button data-back>Undo point</button><button data-clear>Clear sketch</button><button data-undo>↶ Undo edit</button><button data-redo>↷ Redo edit</button></div><div class="geometry-selection-actions" hidden><span data-selection-count></span><button type="button" data-label-pin hidden>Label pin…</button><button type="button" data-delete>Delete selected</button></div><p data-count class="field-note"></p><p data-coordinate-note class="field-note" hidden></p><p data-error class="error" role="alert"></p><button data-save class="primary">Done</button><small>Save changes here, then SYNC to publish to operators.</small>`;
 const q=s=>panel.querySelector(s),group=L.layerGroup().addTo(map);let layer=null,schema=pointFields(null),fc={type:'FeatureCollection',features:[]},selected=new Set(),points=[],mode='select',history=[],future=[],dirty=false,saving=false,candidates=[],shiftHeld=false,boxZoomWasEnabled=false,doubleZoomWasEnabled=false,hasPinLabels=false;
 const hints={select:'Click features to select or deselect. Merge keeps attributes from the first selected feature.',point:'Click to place a point.',line:'Click vertices, then double-click or press Enter to finish. Hold Shift to select.',polygon:'Click boundary vertices. Click the first vertex, double-click or press Enter to finish.',rectangle:'Drag between opposite corners, or click two corners.',circle:'Drag from the centre to set the radius, or click the centre then the edge.',vertices:'Select a feature first, then drag its vertex handles.',cut:'Select lines or shapes first. Draw a cutting line through them, then Finish sketch.',inside:'Select features first. Draw a boundary, then Finish to keep only the inside.',outside:'Select features first. Draw a boundary, then Finish to remove the inside.'};
 function drawingValues(){return {color:q('[data-draw-color]').value,opacity:Number(q('[data-draw-opacity]').value),metadata:{...layer?.metadata,style:{...layer?.metadata?.style,...(!layer?{symbol:'pin',pointSize:24}:{}),pinLabels:hasPinLabels,lineWidth:Number(q('[data-draw-width]').value),lineStyle:q('[data-draw-line-style]').value,distanceLabels:q('[data-draw-distance]').checked,areaLabels:q('[data-draw-area]').checked,fillOpacity:Number(q('[data-draw-fill]').value)}}};}
 const allowed=()=>canEdit(layer)&&!saving;
 function error(e){q('[data-error]').textContent=e.message||String(e);}
 function snapshot(){history.push(structuredClone(fc));if(history.length>30)history.shift();future=[];dirty=true;}
 function rebuildCandidates(){candidates=[];for(const l of getLayers())if(l.id!==layer?.id&&isVisible(l))for(const f of l.fc?.features||[])candidates.push(...vertices(f.geometry).map(v=>v.coordinate));for(const f of fc.features)candidates.push(...vertices(f.geometry).map(v=>v.coordinate));}
 function snap(ll){const c=[ll.lng,ll.lat];return q('[data-snap]').checked?snapCoordinate(c,candidates,c=>map.latLngToContainerPoint([c[1],c[0]])):c;}
 function stop(e){if(e.originalEvent)L.DomEvent.stopPropagation(e.originalEvent);}
 function updateCursor(){document.body.classList.toggle('geometry-sketching',!panel.hidden&&!shiftHeld&&!['select','vertices'].includes(mode));document.body.classList.toggle('geometry-selecting',!panel.hidden&&(shiftHeld||mode==='select'));}
 function render(){
  hasPinLabels=!!layer?.metadata?.style?.pinLabels||fc.features.some(f=>f.properties?._fieldmaps_pin_label);updateCursor();q('[data-pin-label-row]').hidden=mode!=='point';q('[data-label-pin]').hidden=selected.size!==1||fc.features[[...selected][0]]?.geometry?.type!=='Point';
  group.clearLayers();q('[data-drawing-title]').textContent=({line:'Line',point:'Pin',polygon:'Polygon',rectangle:'Rectangle',circle:'Circle'})[mode]||'Draw & edit';q('[data-opacity-output]').textContent=Math.round(Number(q('[data-draw-opacity]').value)*100)+'%';q('[data-width-output]').textContent=q('[data-draw-width]').value;q('[data-error]').textContent='';q('[data-hint]').textContent=hints[mode];q('[data-count]').textContent=`${fc.features.length} features · ${selected.size} selected${dirty?' · Unsaved edits':''}`;
  q('.geometry-selection-actions').hidden=!selected.size;q('[data-selection-count]').textContent=`${selected.size} selected`;q('[data-delete]').disabled=!allowed();q('[data-undo]').disabled=!history.length;q('[data-redo]').disabled=!future.length;
  panel.querySelectorAll('[data-mode]').forEach(b=>{b.setAttribute('aria-pressed',String(b.dataset.mode===mode));const section={point:'point',line:'line',polygon:'shape',rectangle:'shape',circle:'shape'}[b.dataset.mode];b.disabled=!!(section&&layer?.metadata?.dxf_geometry&&section!==layer.metadata.dxf_geometry)||!!(layer?.metadata?.annotation&&!['select','vertices'].includes(b.dataset.mode));});
  fc.features.forEach((f,index)=>{const values=drawingValues(),color=selected.has(index)?'#eaa51d':values.color;L.geoJSON(f,{pane:'geometry-edit-preview',style:{...vectorStyle(values,f),...(selected.has(index)?{color}:{} )},pointToLayer:(_,ll)=>pointMarker(L,{...values,color,fc},ll,{pane:'geometry-edit-preview'},selected.has(index)?undefined:f),onEachFeature:(_,shape)=>{bindLineDistance(shape,f,q('[data-draw-distance]').checked,q('[data-draw-area]').checked);shape.on('click',e=>{if(!allowed()||(!shiftHeld&&!['select','vertices'].includes(mode)))return;stop(e);selected.has(index)?selected.delete(index):selected.add(index);render();});}}).addTo(group);
   if(mode==='vertices'&&selected.has(index))for(const v of vertices(f.geometry)){
    const marker=L.marker([v.coordinate[1],v.coordinate[0]],{pane:'geometry-edit-handles',draggable:true,icon:L.divIcon({className:'geometry-vertex',iconSize:[12,12]})}).addTo(group);
    marker.on('click',stop);marker.on('dragend',()=>{if(!allowed())return;try{const g=moveVertex(f.geometry,v.path,snap(marker.getLatLng()));snapshot();f.geometry=g;rebuildCandidates();render();}catch(e){render();error(e);}});
   }
  });
  pointLabels(group,{...drawingValues(),_pane:'geometry-edit-preview'},map.getBounds(),document,500,{map});
  if(points.length){if(['rectangle','circle'].includes(mode)&&points.length===2){try{L.geoJSON(drawGeometry(mode,points),{pane:'geometry-edit-preview',style:vectorStyle(drawingValues()),interactive:false}).addTo(group);}catch{}}else L.polyline(points.map(c=>[c[1],c[0]]),{pane:'geometry-edit-preview',...vectorStyle(drawingValues()),interactive:false}).addTo(group);if(q('[data-draw-distance]').checked&&points.length>1){L.marker([points.at(-1)[1],points.at(-1)[0]],{interactive:false,icon:L.divIcon({className:'drawing-live-distance',html:lineDistanceText({type:'LineString',coordinates:points}),iconSize:[95,22]})}).addTo(group);}for(const c of points)L.circleMarker([c[1],c[0]],{pane:'geometry-edit-preview',radius:4,color:'#eaa51d',interactive:false}).addTo(group);}
 }
 function commitFeatures(features){if(layer?.metadata?.dxf_geometry&&features.some(f=>geometrySection(f.geometry)!==layer.metadata.dxf_geometry))throw Error('Keep this DXF section to its own geometry type. Choose another layer to add a different type.');if(features.length>20000)throw Error('A layer can contain up to 20,000 features.');snapshot();fc.features=features;selected.clear();points=[];rebuildCandidates();render();}
 function finish(){if(!allowed())return;try{
  if(['cut','inside','outside'].includes(mode)){const ids=[...selected],source=ids.map(i=>fc.features[i]),tool=drawGeometry(mode==='cut'?'line':'polygon',points),result=editOperation(mode,source,tool);commitFeatures([...fc.features.filter((_,i)=>!selected.has(i)),...result]);}
  else{
   const geometry=drawGeometry(mode,points);
   const feature=mode==='point'?drawnPoint(geometry,q('[data-pin-label]').value,schema):{type:'Feature',properties:{name:''},geometry};
   commitFeatures([...fc.features,feature]);
   if(mode==='point')q('[data-pin-label]').value='';
  }
 }catch(e){error(e);}}
 map.on('click',e=>{if(panel.hidden||!allowed()||ignoreClick||shiftHeld||e.originalEvent?.shiftKey||['select','vertices'].includes(mode))return;if(e.originalEvent?.detail>1)return;const next=snap(e.latlng);if(mode==='polygon'&&points.length>=3){const a=map.latLngToContainerPoint([points[0][1],points[0][0]]),b=map.latLngToContainerPoint(e.latlng);if(Math.hypot(a.x-b.x,a.y-b.y)<=8){finish();return;}}points.push(next);render();if(mode==='point'||['circle','rectangle'].includes(mode)&&points.length===2)finish();});
 let shapeDrag=null,ignoreClick=false;
 const canvas=map.getContainer?.();
 function endShapeDrag(){if(shapeDrag?.panning)map.dragging?.enable();shapeDrag=null;}
 canvas?.addEventListener('pointerdown',e=>{if(panel.hidden||!allowed()||shiftHeld||e.button!==0||!['rectangle','circle'].includes(mode)||points.length)return;shapeDrag={x:e.clientX,y:e.clientY,first:snap(map.mouseEventToLatLng(e)),panning:!!map.dragging?.enabled(),moved:false};map.dragging?.disable();});
 canvas?.addEventListener('pointermove',e=>{if(!shapeDrag||!allowed())return;if(!shapeDrag.moved&&Math.hypot(e.clientX-shapeDrag.x,e.clientY-shapeDrag.y)<4)return;shapeDrag.moved=true;canvas.setPointerCapture?.(e.pointerId);points=[shapeDrag.first,snap(map.mouseEventToLatLng(e))];render();});
 canvas?.addEventListener('pointerup',()=>{const moved=shapeDrag?.moved;endShapeDrag();if(moved){ignoreClick=true;finish();setTimeout(()=>ignoreClick=false,0);}});
 canvas?.addEventListener('pointercancel',()=>{endShapeDrag();points=[];render();});
 map.on('dblclick',e=>{if(panel.hidden||!allowed()||!['line','polygon'].includes(mode)||shiftHeld)return;stop(e);if(points.length>=(mode==='line'?2:3))finish();});
 document.addEventListener('keydown',e=>{if(panel.hidden||!allowed()||e.target.closest?.('input,textarea,select,[contenteditable=true]'))return;if(e.key==='Enter'&&points.length){e.preventDefault();finish();}if(e.key==='Escape'&&points.length){e.preventDefault();points=[];render();}});
 panel.addEventListener('click',async e=>{const b=e.target.closest('button');if(!b)return;if(b.hasAttribute('data-close')){close();return;}if(!allowed()||b.disabled)return;
  try{
   if(b.dataset.mode){if(points.length)throw Error('Finish or clear the current sketch first.');mode=b.dataset.mode;render();}
   if(b.hasAttribute('data-finish')){if(['select','vertices'].includes(mode))throw Error('Choose a drawing or trimming tool first.');finish();}
   if(b.hasAttribute('data-back')){points.pop();render();}if(b.hasAttribute('data-clear')){points=[];render();}
   if(b.hasAttribute('data-undo')&&history.length){future.push(structuredClone(fc));fc=history.pop();dirty=true;selected.clear();points=[];rebuildCandidates();render();}
   if(b.hasAttribute('data-redo')&&future.length){history.push(structuredClone(fc));fc=future.pop();dirty=true;selected.clear();points=[];rebuildCandidates();render();}
   if(b.hasAttribute('data-merge')){const result=editOperation('merge',[...selected].map(i=>fc.features[i]));commitFeatures([...fc.features.filter((_,i)=>!selected.has(i)),...result]);}
   if(b.hasAttribute('data-delete')){if(!selected.size)throw Error('Select features to delete.');commitFeatures(fc.features.filter((_,i)=>!selected.has(i)));}
   if(b.hasAttribute('data-label-pin')){const index=[...selected][0],original=fc.features[index];editPinLabel(original,next=>{if(panel.hidden||!allowed()||fc.features[index]!==original)throw Error('The drawing session changed.');snapshot();fc.features[index]=next;render();});}
   if(b.hasAttribute('data-attributes')){
    if(!selected.size)throw Error('Select features to edit their attributes.');const ids=[...selected];editFeatureAttributes(ids.map(i=>fc.features[i]),changes=>{if(panel.hidden||!allowed())throw Error('The drawing session changed.');snapshot();for(const i of ids)Object.assign(fc.features[i].properties??={},changes);render();},{fields:schema.fields,fieldTypes:layer?.metadata?.field_types});
   }
   if(b.hasAttribute('data-save')){
    if(points.length){finish();if(points.length)throw Error('Complete the sketch before saving.');}const name=q('[data-name]').value.trim();if(!name)throw Error('Enter a layer name.');
    if(!fc.features.length){if(!layer)throw Error('Draw at least one feature before saving this layer.');if(!window.confirm('All features have been deleted. Move this layer to Recently deleted?'))return;}fc.features.forEach(f=>validateGeometry(f.geometry));
    const bounds=fc.features.map(featureBounds).filter(Boolean),extent=[Math.min(...bounds.map(b=>b[0])),Math.min(...bounds.map(b=>b[1])),Math.max(...bounds.map(b=>b[2])),Math.max(...bounds.map(b=>b[3]))];
    saving=true;panel.inert=true;
    const done=q('[data-save]');
    q('[data-error]').textContent='';done.textContent='Saving…';
    const wait=setTimeout(()=>{done.textContent='Still saving… Keep this tab open';},3500);
    try{
     const original=fc,next=structuredClone(fc);
     await fillPointCoordinates(next,schema,getEngine);
     if(panel.hidden||fc!==original||!canEdit(layer))throw Error('The drawing session changed.');
     await save(layer,{name,fc:next,bounds:fc.features.length?extent:layer.bounds,...drawingValues()});
    }catch(e){
     if(e?.message?.includes(sessionBusyMessage))throw Error('Sign-in is busy in another tab. Your drawing is still here. Wait a moment, then click Done again.');
     if(e?.name==='AbortError'||/^AbortError:/i.test(e?.message))throw Error('Saving was interrupted. Your drawing is still here. Check the layer list before trying again.');
     throw e;
    }finally{clearTimeout(wait);done.textContent='Done';saving=false;panel.inert=false;}
    dirty=false;reset();notify('Layer saved. Use SYNC when ready to publish.');
   }
  }catch(e){saving=false;panel.inert=false;error(e);}
 });
 for(const input of panel.querySelectorAll('.drawing-style-controls input,.drawing-style-controls select'))input.oninput=()=>{if(!allowed())return;dirty=true;render();};
 q('[data-name]').oninput=()=>{dirty=true;};
 function choose(id){layer=getLayers().find(l=>l.id===id)||null;onPreviewLayer(layer);
  schema=pointFields(layer);
  const note=q('[data-coordinate-note]'),coords=schema.coordinates;
  note.hidden=!coords;
  note.textContent=coords?'Done fills blank '+coords.x+' and '+coords.y+' pairs from point locations.':'';
  fc=layer?structuredClone(layer.fc):{type:'FeatureCollection',features:[]};q('[data-name]').value=layer?.name||'New drawing';q('[data-pin-label]').value='';q('[data-edit-options]').open=!!layer;const style=layerStyle(layer||{color:'#315d49',opacity:.9,metadata:{style:{lineWidth:4}}});q('[data-draw-color]').value=layer?.color||'#315d49';q('[data-draw-opacity]').value=style.opacity;q('[data-draw-width]').value=style.lineWidth;q('[data-draw-line-style]').value=style.lineStyle;q('[data-draw-distance]').checked=!!layer?.metadata?.style?.distanceLabels;q('[data-draw-area]').checked=!!layer?.metadata?.style?.areaLabels;q('[data-draw-fill]').value=style.fillOpacity;q('[data-style-scope]').textContent=layer?.metadata?.style?.rules?'Layer defaults; attribute styling may override these.':'Style applies to this drawing layer.';selected.clear();points=[];history=[];future=[];dirty=false;mode='select';rebuildCandidates();render();}
 q('[data-layer]').onchange=()=>{if((dirty||points.length)&&!confirm('Discard unsaved drawing edits?')){q('[data-layer]').value=layer?.id||'';return;}choose(q('[data-layer]').value);};
 function reset(){endShapeDrag();if(doubleZoomWasEnabled)map.doubleClickZoom?.enable();doubleZoomWasEnabled=false;if(boxZoomWasEnabled)map.boxZoom?.enable();boxZoomWasEnabled=false;shiftHeld=false;document.body.classList.remove('drawing-active','geometry-sketching','geometry-selecting');onPreviewLayer(null);const cards=document.querySelector('#layers');if(cards)cards.inert=false;panel.hidden=true;group.clearLayers();dirty=false;saving=false;points=[];selected.clear();}
 document.addEventListener('keydown',e=>{if(e.key!=='Shift'||panel.hidden||!allowed())return;shiftHeld=true;updateCursor();});
 document.addEventListener('keyup',e=>{if(e.key==='Shift'){shiftHeld=false;updateCursor();}});
 document.defaultView.addEventListener('blur',()=>{shiftHeld=false;updateCursor();});
 function close(){if(saving)return;if((dirty||points.length)&&!confirm('Discard unsaved drawing edits?'))return;reset();}
 return {selectFeature(index){if(panel.hidden||!fc.features[index])return;selected=new Set([index]);mode='vertices';render();},setMode(next){if(panel.hidden||!allowed()||!Object.hasOwn(hints,next))return;if(points.length){notify('Finish or clear the current sketch first.');return;}const button=q('[data-mode='+next+']');if(button&&!button.disabled)button.click();},get selecting(){return !panel.hidden&&shiftHeld;},get active(){return !panel.hidden;},get pending(){return dirty||points.length>0||saving;},reset,open(target){if(!canEdit(target))return;if(!panel.hidden){notify('Finish or close the current drawing session first.');return;}q('[data-layer]').innerHTML='<option value="">＋ New drawing layer</option>'+getLayers().filter(l=>l.kind==='vector'&&canEdit(l)).map(l=>`<option value="${esc(l.id)}">${esc(l.name)}</option>`).join('');const cards=document.querySelector('#layers');if(cards)cards.inert=true;document.body.classList.add('drawing-active');boxZoomWasEnabled=!!map.boxZoom?.enabled();map.boxZoom?.disable();doubleZoomWasEnabled=!!map.doubleClickZoom?.enabled();map.doubleClickZoom?.disable();panel.hidden=false;q('[data-layer]').value=target?.id||'';choose(target?.id);}};
}
