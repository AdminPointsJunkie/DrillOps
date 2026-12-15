import {configureAppearance} from '../src/appearance.js';
import test from 'node:test';import assert from 'node:assert/strict';import {JSDOM} from 'jsdom';import {installToolMenus} from '../src/tool-menus.js';
test('Annotations matches requested options, keeps Note under More and Measure outside',()=>{
 const ids=['open-drawing','open-annotation','open-measure','open-search','open-filter','open-table','dropzone','add-xyz','files'];const dom=new JSDOM('<header><a class="brand">FieldMaps</a></header><div class="map-tools">'+ids.map(id=>`<button id="${id}">${id}</button>`).join('')+'</div>'),prior=globalThis.document;globalThis.document=dom.window.document;let calls=[];
 try{configureAppearance({root:document.documentElement,storage:{getItem(){},setItem(){}},media:{matches:false,addEventListener(){}}});const menus=installToolMenus({canCreate:()=>true,canAnnotate:()=>true,draw:m=>calls.push(m),route:()=>calls.push('route'),analyse:m=>calls.push(m),cloud:()=>calls.push('cloud'),component(){},uploadURL(){}});menus.refresh();const content=document.querySelector('.draw-tool-content');assert.deepEqual([...content.querySelectorAll(':scope > button')].map(b=>b.textContent),['Pin','Line','Route','Polygon','Rectangle','Circle','✂ Extract','＋ Create layer…']);assert.equal(content.querySelector('#open-measure'),null);assert.equal(content.querySelector('[aria-label=Note]').closest('.annotation-more')!==null,true);content.querySelector('[aria-label=Route]').click();content.querySelector('[aria-label=Extract]').click();assert.deepEqual(calls,['route','extract']);assert.doesNotMatch(content.textContent,/Travel time|Measure/);assert.equal(document.querySelector('#open-annotation').hidden,true);}finally{globalThis.document=prior;dom.window.close();}
});

test('Upload places DEM below the drop zone, closes the menu and checks current edit access',()=>{
 const ids=['open-drawing','open-annotation','open-measure','open-search','open-filter','open-table','add-xyz'];
 const dom=new JSDOM('<header><a class="brand">FieldMaps</a></header><div class="map-tools">'+ids.map(id=>`<button id="${id}"></button>`).join('')+'</div><div id="dropzone" role="button"></div><input id="files" type="file">');
 const prior=globalThis.document;globalThis.document=dom.window.document;
 let allowed=true,added=0,browsed=0,dropped=0;
 try{
  configureAppearance({root:document.documentElement,storage:{getItem(){},setItem(){}},media:{matches:false,addEventListener(){}}});
  const zone=document.querySelector('#dropzone');
  zone.onclick=()=>browsed++;document.addEventListener('drop',()=>dropped++);
  const menus=installToolMenus({canCreate:()=>allowed,onAddDEM:()=>added++});menus.refresh();
  const upload=document.querySelector('summary[aria-label="Upload"]').closest('details');
  const dem=upload.querySelector('[aria-label="DEM layer"]');
  assert.equal(zone.nextElementSibling,dem);assert.equal(document.querySelectorAll('[aria-label="DEM layer"]').length,1);
  upload.open=true;dem.click();assert.equal(added,1);assert.equal(browsed,0);assert.equal(upload.open,false);
  upload.open=true;zone.click();assert.equal(browsed,1);assert.equal(upload.open,false);
  upload.open=true;zone.dispatchEvent(new dom.window.Event('drop',{bubbles:true}));assert.equal(dropped,1);assert.equal(upload.open,false);
  allowed=false;dem.click();assert.equal(added,1);
  menus.refresh();assert.ok(zone.hidden&&dem.hidden);
  allowed=true;menus.refresh();assert.ok(!zone.hidden&&!dem.hidden);
 }finally{globalThis.document=prior;dom.window.close();}
});
