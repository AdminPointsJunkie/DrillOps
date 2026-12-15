import test from 'node:test';import assert from 'node:assert/strict';import {JSDOM} from 'jsdom';import {installGeometryEditor} from '../src/geometry-editor.js';import {areaLabelText} from '../src/line-distance.js';
function fixture(save){
 const dom=new JSDOM('<div class="map-area"><div id="map"></div></div><div id="layers"></div>');globalThis.document=dom.window.document;globalThis.window=dom.window;const w=dom.window,events={},saved=[];let dragging=true,zoom=true;
 const shape=()=>({addTo(){return this;},clearLayers(){},bindTooltip(){return this;},on(){return this;}});
 const L={layerGroup:shape,polyline:shape,circleMarker:shape,marker:shape,divIcon:x=>x,geoJSON:shape,DomEvent:{stopPropagation(){}}};const canvas=document.querySelector('#map');const map={getBounds:()=>({contains:()=>true}),getContainer:()=>canvas,createPane:()=>({style:{}}),on:(n,f)=>events[n]=f,mouseEventToLatLng:e=>({lng:e.clientX/100,lat:e.clientY/100}),latLngToContainerPoint:c=>Array.isArray(c)?{x:c[1]*100,y:c[0]*100}:{x:c.lng*100,y:c.lat*100},dragging:{enabled:()=>dragging,disable:()=>dragging=false,enable:()=>dragging=true},doubleClickZoom:{enabled:()=>zoom,disable:()=>zoom=false,enable:()=>zoom=true}};
 const ui=installGeometryEditor({L,map,getLayers:()=>[],isVisible:()=>true,canEdit:()=>true,notify(){},save:save|| (async(_,v)=>saved.push(v))});ui.open();document.querySelector('[data-snap]').checked=false;
 return {ui,w,canvas,events,saved,q:s=>document.querySelector(s),click:(lng,lat,detail=1)=>events.click({latlng:{lng,lat},originalEvent:{detail}}),dragging:()=>dragging,zoom:()=>zoom,close(){ui.reset();dom.window.close();delete globalThis.document;delete globalThis.window;}};
}
const tick=()=>new Promise(r=>setTimeout(r,0));
test('double-click finishes a line once and Done preserves vertices without an extra duplicate',async()=>{const f=fixture();try{f.ui.setMode('line');f.click(1,1);f.click(2,2);f.click(2,2,2);f.events.dblclick({originalEvent:{}});f.q('[data-save]').click();await tick();assert.equal(f.saved[0].fc.features.length,1);assert.deepEqual(f.saved[0].fc.features[0].geometry.coordinates,[[1,1],[2,2]]);assert.equal(f.zoom(),true);}finally{f.close();}});
test('clicking the first polygon vertex closes a valid ring',async()=>{const f=fixture();try{f.ui.setMode('polygon');for(const p of [[1,1],[2,1],[2,2],[1,1]])f.click(...p);f.q('[data-save]').click();await tick();assert.deepEqual(f.saved[0].fc.features[0].geometry.coordinates[0],[[1,1],[2,1],[2,2],[1,1]]);}finally{f.close();}});
test('dragging a circle creates a closed polygon and restores map dragging',async()=>{const f=fixture();try{f.ui.setMode('circle');for(const [type,x,y] of [['pointerdown',100,100],['pointermove',150,100],['pointerup',150,100]])f.canvas.dispatchEvent(new f.w.MouseEvent(type,{clientX:x,clientY:y,button:0}));f.q('[data-save]').click();await tick();const ring=f.saved[0].fc.features[0].geometry.coordinates[0];assert.equal(ring.length,97);assert.deepEqual(ring[0],ring.at(-1));assert.equal(f.dragging(),true);}finally{f.close();}});
test('polygon area labels subtract holes',()=>{const outer=[[0,0],[2,0],[2,2],[0,2],[0,0]],hole=[[.5,.5],[.5,1.5],[1.5,1.5],[1.5,.5],[.5,.5]];assert.notEqual(areaLabelText({type:'Polygon',coordinates:[outer]}),areaLabelText({type:'Polygon',coordinates:[outer,hole]}));assert.equal(areaLabelText({type:'LineString',coordinates:outer}),'');});

test('a blocked rectangle save keeps its geometry for Done and never adds a second feature',async()=>{
 const {sessionBusyMessage}=await import('../src/session-lock.js');
 const attempts=[];
 const f=fixture(async(_,v)=>{
  attempts.push(structuredClone(v.fc));
  if(attempts.length===1)throw {message:'Error: '+sessionBusyMessage};
 });
 try{
  f.ui.setMode('rectangle');
  for(const [type,x,y] of [['pointerdown',100,100],['pointermove',180,140],['pointerup',180,140]]){
   f.canvas.dispatchEvent(new f.w.MouseEvent(type,{clientX:x,clientY:y,button:0}));
  }
  const done=f.q('[data-save]');
  done.click();await tick();
  assert.equal(f.ui.pending,true);
  assert.equal(done.textContent,'Done');
  assert.match(f.q('[data-error]').textContent,/click Done again/);
  assert.equal(f.q('.geometry-editor').inert,false);
  done.click();await tick();
  assert.equal(f.ui.active,false);
  assert.equal(attempts.length,2);
  assert.deepEqual(attempts[0],attempts[1]);
  assert.equal(attempts[1].features.length,1);
  const ring=attempts[1].features[0].geometry.coordinates[0];
  assert.equal(ring.length,5);
  assert.deepEqual(ring[0],ring.at(-1));
 }finally{f.close();}
});
