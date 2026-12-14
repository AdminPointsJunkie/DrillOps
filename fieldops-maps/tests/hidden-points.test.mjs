import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {installMapExplorer} from '../src/map-explorer.js';
import {installLayerControl} from '../src/layer-control.js';
import {createSelectionDeletion} from '../src/selection-delete.js';
import {confirmRemoveHiddenPoints,hiddenPointPlan,isPointLayer} from '../src/hidden-points.js';

function fixture(t){
 const dom=new JSDOM('<aside id="sidebar"><div class="tabs"><span class="active">Layers <b id="layer-count">1</b></span></div><div id="layers"><article class="layer-card" data-id="holes"><div class="layer-top"><span class="geometry-symbol"></span><strong>Holes</strong><button class="layer-visibility" data-action="visibility"></button></div></article></div></aside><div class="map-area"><div id="map"></div></div>',{pretendToBeVisual:true});
 const w=dom.window;globalThis.document=w.document;
 t.after(()=>{w.close();delete globalThis.document;});
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
 w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'));};
 const layer={id:'holes',name:'Holes <north>',kind:'vector',color:'#147d72',bounds:[0,1,3,1],
  metadata:{style:{rules:{mode:'categorized',field:'status',classes:[{key:'string:Done',label:'Done'},{key:'string:Open',label:'Open'}]}}},
  fc:{type:'FeatureCollection',features:['Done','Open','Done','Open'].map((status,x)=>({type:'Feature',id:'H'+x,geometry:{type:'Point',coordinates:[x,1]},properties:{status}}))}};
 let editable=true,busy=false,layers=[layer],message='',action;
 const getLayers=()=>layers,canEdit=()=>editable,notify=m=>message=m;
 const explorer=installMapExplorer({map:{on(){},getBounds:()=>({getWest:()=>0,getEast:()=>0.5,getSouth:()=>0,getNorth:()=>2})},getLayers,isVisible:l=>l.visible!==false,canEdit,redraw(){},saveStyle:async()=>{}});
 const deletion=createSelectionDeletion({getLayers,getScope:()=>1,canEdit,replace:async(l,next)=>Object.assign(l,next),remove:async()=>{layers=[];},restore:async l=>{layers=[l];}});
 const remove=targets=>action=deletion.delete(targets);
 installLayerControl({getLayers,canEdit,isBusy:()=>busy,onError:err=>notify(err.message),onRemoveHiddenPoints:l=>confirmRemoveHiddenPoints(l,{getPlan:()=>explorer.hiddenPoints(l),canRemove:()=>editable&&!busy,remove,notify})});
 explorer.refresh();
 const q=selector=>document.querySelector(selector);
 const menu=()=>{
  q('.layer-card').dispatchEvent(new w.MouseEvent('contextmenu',{bubbles:true,cancelable:true}));
  return [...document.querySelectorAll('.layer-context-menu button')].find(b=>b.textContent==='Remove hidden points…');
 };
 return {layer,q,menu,explorer,deletion,getLayers,get message(){return message;},get action(){return action;},set editable(v){editable=v;},set busy(v){busy=v;},
  hide:()=>q('[data-legend-key="string:Done"]').click(),submit:()=>q('dialog [type=submit]').click()};
}

test('right-click uses live eye controls, confirms the count and supports cancel, remove and undo',async t=>{
 const h=fixture(t),{layer,hide,q,menu}=h,before=structuredClone(layer.fc);
 hide();menu().click();
 assert.equal(q('dialog h2').textContent,'Remove hidden points · Holes <north>');
 assert.equal(q('dialog [type=submit]').textContent,'Remove 2 point features');
 assert.match(q('[data-summary]').textContent,/2 of 4/);
 q('.dialog-actions [data-dismiss]').click();
 assert.deepEqual(layer.fc,before);assert.equal(h.action,undefined);
 menu().click();h.submit();assert.equal((await h.action).count,2);
 assert.deepEqual(layer.fc.features.map(f=>f.id),['H1','H3']);
 assert.deepEqual(layer.bounds,[1,1,3,1]);
 assert.equal((await h.deletion.undo()).count,2);assert.deepEqual(layer.fc,before);
});

test('whole-layer visibility and table extent do not select points, component filters require opt-in',async t=>{
 const h=fixture(t),{layer,explorer,q,menu}=h;layer.visible=false;
 explorer.openTable();q('[data-extent]').click();menu().click();
 assert.match(h.message,/No hidden points/);assert.equal(q('dialog'),null);
 explorer.setComponentFilter((l,f)=>f.id!=='H1');menu().click();
 assert.equal(q('dialog [type=submit]').disabled,true);
 q('[name=filtered]').click();h.submit();assert.equal((await h.action).count,1);
 assert.deepEqual(layer.fc.features.map(f=>f.id),['H0','H2','H3']);
});

test('group, KML and legend visibility count each feature once, including multipoints',t=>{
 const h=fixture(t),{layer,explorer}=h;
 const f=layer.fc.features;f[0].properties._fieldmaps_group={visible:false};
 f[1].properties._fieldmaps_kml_visible=false;
 f[2].geometry={type:'MultiPoint',coordinates:[[2,1],[2,2]]};
 assert.deepEqual(explorer.hiddenPoints(layer),{hidden:[0],filtered:[]});
 layer.metadata.style.useKMLStyle=true;h.hide();
 explorer.setComponentFilter(()=>false);
 assert.deepEqual(explorer.hiddenPoints(layer),{hidden:[0,1,2],filtered:[3]});
 h.menu().click();h.q('[name=filtered]').click();
 assert.match(h.q('[data-summary]').textContent,/layer itself/);
 assert.equal(h.q('dialog [type=submit]').textContent,'Remove layer and all points');
 h.submit();return h.action.then(async r=>{assert.equal(r.count,4);assert.equal(h.getLayers().length,0);await h.deletion.undo();assert.deepEqual(h.getLayers(),[layer]);});
});

test('viewers, non-point, mixed, annotation and busy layers cannot use the command',t=>{
 const h=fixture(t),{layer,menu}=h;
 h.editable=false;assert.equal(menu(),undefined);
 h.editable=true;layer.metadata.annotation=true;assert.equal(menu(),undefined);
 layer.metadata.annotation=false;layer.fc.features[0].geometry.type='Polygon';assert.equal(menu(),undefined);
 assert.equal(isPointLayer({...layer,kind:'raster'}),false);
 layer.fc.features[0].geometry.type='Point';const button=menu();h.busy=true;button.click();
 assert.equal(h.q('dialog'),null);
});

test('changing permissions, data or visibility while reviewing prevents removal',t=>{
 const h=fixture(t);h.hide();h.menu().click();h.editable=false;h.submit();
 assert.match(h.message,/access changed/);h.editable=true;
 h.menu().click();h.hide();h.submit();assert.match(h.message,/visibility changed/);
 h.hide();h.menu().click();h.layer.fc=structuredClone(h.layer.fc);h.submit();
 assert.equal(h.action,undefined);assert.equal(h.layer.fc.features.length,4);
});

test('a saved search cannot silently delete more than the classes requested',async t=>{
 const h=fixture(t),{layer}=h;
 layer.metadata.style.view={search:'missing',hiddenClasses:['string:Done']};
 h.explorer.reset();h.menu().click();
 assert.equal(h.q('[name=filtered]').checked,false);
 assert.equal(h.q('dialog [type=submit]').textContent,'Remove 2 point features');
 h.submit();assert.equal((await h.action).count,2);
 assert.deepEqual(layer.fc.features.map(f=>f.id),['H1','H3']);
});

test('graduated ranges and missing values remain distinct from temporary filters',t=>{
 const {layer}=fixture(t);
 layer.metadata.style.rules={mode:'graduated',field:'depth',classes:[{min:0,max:10},{min:10,max:20}]};
 layer.fc.features.forEach((f,i)=>f.properties.depth=[0,10,20,null][i]);
 assert.deepEqual(hiddenPointPlan(layer,{hiddenClasses:['range:1','other']},()=>false),{hidden:[1,2,3],filtered:[0]});
});
