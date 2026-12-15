import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {canCreateMap,sharedPrintContext,installSharedLocation} from '../src/shared-tools.js';
import {printToolbar} from '../src/print-toolbar.js';
import {downloadableMap} from '../src/viewer-data.js';

const project={name:'Rehab',map_settings:{description:'Field sites',constraints:{minZoom:5}}};
const doc=()=>new JSDOM(readFileSync(new URL('../share.html',import.meta.url),'utf8')).window.document;

test('shared Create Map honours the copy permission, visible order and feature filters',()=>{
 const map={getCenter:()=>({lat:-22,lng:148}),getSize:()=>({x:900,y:650}),getZoom:()=>11,hasLayer:l=>l!=='off'};
 const basemap={type:'satellite',labels:true};
 const item={id:'sites',metadata:{style:{view:{search:'south'}}},fc:{features:[{properties:{name:'South'}},{properties:{name:'North'}}]}};
 const rendered=[{layer:'base',item:{id:'image'}},{layer:'off',item:{id:'hidden'}},{layer:'on',item}];
 const input={map,project,rendered,basemap};
 assert.equal(canCreateMap(null),false);
 assert.throws(()=>sharedPrintContext({...input,project:{map_settings:{allowDuplicate:false}}}),/disabled/);
 const view=sharedPrintContext(input);
 assert.deepEqual(view.layers.map(l=>l.id),['sites','image']);
 assert.equal(view.layers[0].fc.features.length,1);
 assert.equal(item.fc.features.length,2);
 assert.deepEqual(view.center,[-22,148]);
 assert.equal(view.zoom,11);
 assert.equal(view.basemap,'satellite');
 assert.deepEqual(view.constraints,{minZoom:5});
 const marked=sharedPrintContext({...input,marker:{lat:-22,lng:148}});
 assert.equal(marked.layers[0].name,'My location');
 assert.deepEqual(marked.layers[0].fc.features[0].geometry.coordinates,[148,-22]);
 assert.equal(rendered.length,3);
 assert.equal(downloadableMap(project,rendered.map(r=>r.item)).features.length,2);
});

test('device location is requested on demand, optional in exports, and safe to cancel',()=>{
 const document=doc(),get=id=>document.getElementById(id),calls=[];
 const geo={getCurrentPosition:(ok,fail)=>calls.push({ok,fail})};
 const map={options:{maxBounds:{contains:p=>p.lat<0}},invalidateSize(){},getZoom:()=>12,setView(ll){this.center=ll;}};
 let removed=0;
 const L={latLng:(lat,lng)=>({lat,lng}),circle:()=>({}),circleMarker:()=>({bindTooltip(){}}),layerGroup:()=>({addTo:()=>({remove(){removed++;}})})};
 const tool=installSharedLocation({doc:document,map,L,getProject:()=>project,geo});
 const coords={latitude:-22,longitude:148,accuracy:18};
 get('locate').disabled=false;
 assert.equal(calls.length,0);
 get('locate').click();
 assert.equal(get('locate').disabled,true);
 get('clear-location').click();
 calls[0].ok({coords});
 assert.equal(map.center,undefined);
 get('locate').click();calls[1].fail({code:1});
 assert.match(get('location-status').textContent,/blocked/);
 get('locate').click();calls[2].ok({coords:{...coords,latitude:22}});
 assert.match(get('location-status').textContent,/outside/);
 assert.equal(map.center,undefined);
 get('locate').click();calls[3].ok({coords});
 assert.deepEqual(map.center,{lat:-22,lng:148});
 assert.equal(tool.getMarker(),null);
 get('include-location').click();
 assert.deepEqual(tool.getMarker(),map.center);
 get('clear-location').click();
 assert.equal(removed,1);
 assert.equal(tool.getMarker(),null);
 assert.equal(get('include-location').checked,false);
 assert.equal(document.querySelector('.shared-notice').hidden,true);
});

test('shared layout tools offer sample pages without private templates or logos',()=>{
 assert.match(printToolbar(false,true),/Sample layouts/);
 assert.doesNotMatch(printToolbar(false,true),/workspace-logo|save-template/);
 assert.match(printToolbar(false),/workspace-logo/);
 assert.match(printToolbar(false),/save-template/);
});
