import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {IDBFactory} from 'fake-indexeddb';
import {createLocalWorkspace} from '../src/local-workspace.js';
import {draftLayers} from '../src/draft-projects.js';
import {installMapExplorer} from '../src/map-explorer.js';
import {installLayerControl,legendContents} from '../src/layer-control.js';
import {createSelectionDeletion} from '../src/selection-delete.js';
import {confirmRemoveHiddenPoints,hiddenPointPlan,isPointLayer} from '../src/hidden-points.js';

function fixture(t,{replace,waitForSave}={}){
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
 const explorer=installMapExplorer({map:{on(){},getBounds:()=>({getWest:()=>0,getEast:()=>0.5,getSouth:()=>0,getNorth:()=>2})},getLayers,isVisible:l=>l.visible!==false,canEdit,redraw(){},saveStyle:async(l,key,value)=>{l.metadata.style[key]=structuredClone(value);}});
 const deletion=createSelectionDeletion({getLayers,getScope:()=>1,canEdit,replace:replace|| (async(l,next)=>Object.assign(l,next)),remove:async()=>{layers=[];},restore:async l=>{layers=[l];}});
 const remove=(targets,legend)=>action=deletion.delete(targets,legend);
 installLayerControl({getLayers,canEdit,isBusy:()=>busy,onError:err=>notify(err.message),onRemoveHiddenPoints:l=>confirmRemoveHiddenPoints(l,{getPlan:()=>explorer.hiddenPoints(l),canRemove:()=>editable&&!busy,waitForSave,remove,notify})});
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
 assert.deepEqual(explorer.hiddenPoints(layer),{hidden:[0],filtered:[],hiddenClasses:[]});
 layer.metadata.style.useKMLStyle=true;h.hide();
 explorer.setComponentFilter(()=>false);
 assert.deepEqual(explorer.hiddenPoints(layer),{hidden:[0,1,2],filtered:[3],hiddenClasses:['string:Done']});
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
 assert.deepEqual(hiddenPointPlan(layer,{hiddenClasses:['range:1','other']},()=>false),{hidden:[1,2,3],filtered:[0],hiddenClasses:['range:1','other']});
});

test('removal clears hidden categories and visibility in the same save and undo restores both',async t=>{
 const h=fixture(t),{layer,explorer,q}=h;
 const style=layer.metadata.style;
 style.rules.classes[0].color='#b52d24';style.rules.classes[1].color='#00bb99';
 style.view={search:'Open'};explorer.reset();explorer.refresh();h.hide();
 const before=structuredClone(layer.metadata);
 h.menu().click();assert.match(q('[data-summary]').textContent,/1 empty legend entry/);
 h.submit();assert.deepEqual(await h.action,{count:2,legendCount:1,errors:[]});
 explorer.reset();explorer.refresh();
 assert.deepEqual(layer.metadata.style.rules.classes,[before.style.rules.classes[1]]);
 assert.deepEqual(layer.metadata.style.view,{search:'Open',hiddenClasses:[]});
 assert.equal(q('[data-legend-key="string:Done"]'),null);
 assert.doesNotMatch(legendContents(layer),/Done/);
 assert.deepEqual(explorer.hiddenPoints(layer).hidden,[]);
 h.menu().click();assert.match(h.message,/No hidden points/);
 layer.metadata.data_revision='new';layer.metadata.style.pointSize=24;
 assert.equal((await h.deletion.undo()).legendCount,1);
 explorer.reset();explorer.refresh();
 assert.deepEqual(layer.metadata,{...before,data_revision:'new',style:{...before.style,pointSize:24}});
 assert.equal(q('[data-legend-key="string:Done"]').getAttribute('aria-pressed'),'false');
 assert.equal(layer.fc.features.length,4);
});

test('a saved layer with 9 points and 12 leftover hidden categories offers a style-only cleanup',async t=>{
 const h=fixture(t),{layer,explorer,q}=h;
 const keys=Array.from({length:18},(_,i)=>'string:site-'+i);
 const hiddenClasses=[...keys.slice(0,12),'other'];
 layer.metadata.style.rules={...layer.metadata.style.rules,classes:[...keys,'null'].map(key=>({key,label:key}))};
 layer.metadata.style.view={hiddenClasses};
 const old=structuredClone(layer.metadata);
 layer.fc.features=Array.from({length:9},(_,i)=>({...layer.fc.features[0],id:i,properties:i<6?{status:'site-'+(i+12)}:{}}));
 const original=layer.fc;explorer.reset();explorer.refresh();
 assert.equal(document.querySelectorAll('[data-legend-key]').length,7);
 assert.equal([...document.querySelectorAll('[data-legend-key]')].find(b=>b.dataset.legendKey==='null').closest('.legend-class-row').querySelector('small').textContent,'3');
 h.menu().click();assert.equal(q('dialog [type=submit]').textContent,'Remove 12 empty legend entries');
 assert.match(q('[data-summary]').textContent,/No point records/);
 q('[data-dismiss]').click();assert.deepEqual(layer.metadata,old);
 h.menu().click();h.submit();assert.deepEqual(await h.action,{count:0,legendCount:12,errors:[]});
 assert.equal(layer.fc,original);assert.equal(layer.metadata.style.rules.classes.length,7);
 assert.deepEqual(layer.metadata.style.view.hiddenClasses,[]);
 assert.equal(h.deletion.canUndo,true);await h.deletion.undo();
 assert.deepEqual(layer.metadata,old);assert.equal(layer.fc,original);
});

test('temporary filters leave categories available, partial group deletion retains shared category styles',async t=>{
 const h=fixture(t),{layer,explorer,q}=h;
 layer.fc.features[0].properties._fieldmaps_group={visible:false};
 explorer.setComponentFilter((l,f)=>f.properties.status!=='Done');
 assert.equal(q('[data-legend-key="string:Done"]').closest('.legend-class-row').querySelector('small').textContent,'0');
 h.menu().click();h.submit();assert.equal((await h.action).count,1);
 assert.equal(layer.metadata.style.rules.classes.length,2);
 explorer.setComponentFilter(()=>true);
 assert.equal(q('[data-legend-key="string:Done"]').closest('.legend-class-row').querySelector('small').textContent,'1');
});

test('graduated legends omit deleted points without shifting range keys or changing the final boundary',async t=>{
 const h=fixture(t),{layer,explorer,q}=h;
 layer.metadata.style.rules={mode:'graduated',field:'depth',classes:[{min:0,max:10},{min:10,max:20}]};
 layer.fc.features.forEach((f,i)=>f.properties.depth=[0,9,10,20][i]);
 explorer.refresh();q('[data-legend-key="range:0"]').click();h.menu().click();h.submit();
 assert.equal((await h.action).count,2);explorer.reset();explorer.refresh();
 assert.equal(q('[data-legend-key="range:0"]'),null);assert.ok(q('[data-legend-key="range:1"]'));
 assert.deepEqual(layer.metadata.style.view.hiddenClasses,[]);
 assert.equal(layer.metadata.style.rules.classes.length,2);
 assert.doesNotMatch(legendContents(layer),/>0 – 10</);
 await h.deletion.undo();explorer.reset();explorer.refresh();
 assert.equal(q('[data-legend-key="range:0"]').getAttribute('aria-pressed'),'false');
});

test('saved features and legend stay removed on draft reopen and return together on undo',async t=>{
 const db=createLocalWorkspace(new IDBFactory());
 const {data:project}=await db.from('maps').insert({name:'Test'}).select().single();
 const h=fixture(t,{replace:async(l,values)=>{
  const {error}=await db.from('layers').update({...values,feature_count:values.fc.features.length}).eq('id',l.id).select().single();
  if(error)throw error;
  Object.assign(l,values);
 }});
 const {layer}=h;h.hide();
 const {data:id}=await db.rpc('import_vector',{p_layer:{map_id:project.id,kind:'vector',metadata:layer.metadata,bounds:layer.bounds},p_features:layer.fc.features});
 h.explorer.rekey(layer.id,id);layer.id=id;h.q('.layer-card').dataset.id=id;layer.saved=true;
 const reopen=async()=> (await draftLayers(db,project,{cache:{generation:1}}))[0];
 const before=await reopen();
 h.menu().click();h.submit();assert.equal((await h.action).count,2);
 const saved=await reopen();
 assert.equal(saved.feature_count,2);assert.deepEqual(saved.fc.features.map(f=>f.id),['H1','H3']);
 assert.deepEqual(saved.metadata.style.rules.classes.map(c=>c.label),['Open']);
 assert.deepEqual(saved.metadata.style.view.hiddenClasses,[]);
 await h.deletion.undo();assert.deepEqual(await reopen(),before);
});

test('confirmation waits for visibility saving and rechecks changes before removing points',async t=>{
 let resume;const pending=new Promise(resolve=>resume=resolve);
 const h=fixture(t,{waitForSave:()=>pending});
 h.hide();h.menu().click();h.submit();assert.equal(h.action,undefined);
 h.hide();resume();await pending;
 assert.equal(h.action,undefined);assert.match(h.message,/visibility changed/);
});

test('a failed removal leaves the category and points intact and creates no undo entry',async t=>{
 const h=fixture(t,{replace:async()=>{throw Error('Save failed');}});
 h.hide();const before=structuredClone(h.layer);
 h.menu().click();h.submit();const result=await h.action;
 assert.equal(result.count,0);assert.match(result.errors[0],/Save failed/);
 assert.deepEqual(h.layer,before);assert.equal(h.deletion.canUndo,false);
});
