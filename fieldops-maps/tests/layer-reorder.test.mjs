import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {installLayerReorder} from '../src/layer-reorder.js';

function fixture(t){
 const card=id=>'<div class="layer-card" data-id="'+id+'"><button data-drag="'+id+'"></button></div>';
 const dom=new JSDOM('<aside id="sidebar"><div id="layers">'+card('a')+card('b')+card('c')+
  '<div data-group="g"><div data-group-drop="g"><button data-drag="g"></button></div><div class="group-contents">'+card('d')+
  '<div class="group-drop-zone" data-group-drop="g"></div></div></div><div data-root-drop></div></div></aside>');
 const win=dom.window,doc=win.document,q=s=>doc.querySelector(s),root=q('#layers');
 t.after(()=>win.close());
 let hit=null,busy=false,changes=0;
 const tree=['a','b','c',{id:'g',children:['d']}];
 doc.elementFromPoint=()=>hit;
 for(const card of root.querySelectorAll('.layer-card'))card.getBoundingClientRect=()=>({top:100,height:40});
 for(const handle of root.querySelectorAll('[data-drag]'))handle.setPointerCapture=()=>{};
 q('#sidebar').getBoundingClientRect=()=>({top:0,bottom:550});
 installLayerReorder(root,{getTree:()=>tree,canMove:()=>!busy,onChange:()=>changes++});
 function send(type,selector,y=60){
  hit=q(selector);
  const event=new win.MouseEvent(type,{bubbles:true,cancelable:true,clientX:50,clientY:y});
  if(type.startsWith('pointer'))Object.defineProperty(event,'pointerId',{value:7});
  else Object.defineProperty(event,'dataTransfer',{value:{setData(){}}});
  hit.dispatchEvent(event);
 }
 const clean=()=>assert.equal(q('.drop-before,.drop-after,.drop-inside,.reordering'),null);
 return {q,tree,send,clean,set busy(v){busy=v;},get changes(){return changes;}};
}

test('pointer line switches edges and agrees with the saved order',t=>{
 const ui=fixture(t),{send,q,clean}=ui;
 send('pointerdown','[data-drag=a]');send('pointermove','[data-drag=c]',105);
 assert(q('[data-id=c].drop-before'));
 send('pointermove','[data-drag=c]',130);
 assert(q('[data-id=c].drop-after'));assert.equal(q('.drop-before'),null);
 send('pointerup','[data-drag=c]',130);clean();
 assert.deepEqual(ui.tree.slice(0,3),['b','c','a']);assert.equal(ui.changes,1);
});
test('native dragging marks the group append slot, then the root append slot',t=>{
 const ui=fixture(t),{send,q,tree,clean}=ui;
 send('dragstart','[data-drag=a]');send('dragover','[data-drag=g]');
 assert(q('[data-group-drop].drop-inside'));assert(q('.group-drop-zone.drop-before'));
 send('drop','[data-drag=g]');clean();assert.deepEqual(tree[2].children,['d','a']);
 send('dragstart','[data-drag=d]');send('dragover','[data-root-drop]');
 assert(q('[data-root-drop].drop-before'));send('drop','[data-root-drop]');clean();
 assert.equal(tree.at(-1),'d');assert.equal(ui.changes,2);
});
test('no line on the source or descendants, and cancellation and busy changes clear marks',t=>{
 const ui=fixture(t),{send,q,clean}=ui;
 send('pointerdown','[data-drag=g]');send('pointermove','[data-drag=d]',110);
 assert.equal(q('.drop-before,.drop-after,.drop-inside'),null);
 send('pointermove','[data-drag=c]',125);assert(q('.drop-after'));
 send('pointercancel','[data-drag=g]');clean();
 send('pointerdown','[data-drag=a]');send('pointermove','[data-drag=c]',105);
 ui.busy=true;send('pointerup','[data-drag=c]',105);clean();assert.equal(ui.changes,0);
});
test('a collapsed group uses its heading as the insertion cue',t=>{
 const {send,q,clean}=fixture(t);
 q('.group-contents').hidden=true;
 send('dragstart','[data-drag=a]');send('dragover','[data-drag=g]');
 assert(q('[data-group-drop].drop-after.drop-inside'));assert.equal(q('.group-drop-zone.drop-before'),null);
 send('dragend','[data-drag=a]');clean();
});
