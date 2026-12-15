import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {printToolbar} from '../src/print-toolbar.js';
import {installPrintViewport} from '../src/print-viewport.js';

test('layout navigation stays separate from the sheet and map interaction',t=>{
 const dom=new JSDOM(`<section>${printToolbar()}<div class="print-stage"><div class="print-paper">
  <div class="print-sheet" style="width:1000px;height:600px"><div class="print-item"></div></div>
  <i class="print-guide-x" hidden></i><i class="print-guide-y" hidden></i>
 </div></div></section>`);
 const {window}=dom,{document}=window;
 for(const [key,value] of Object.entries({window,document,AbortController:window.AbortController})){
  const previous=globalThis[key];globalThis[key]=value;
  t.after(()=>{if(previous===undefined)delete globalThis[key];else globalThis[key]=previous;});
 }
 const root=document.querySelector('section'),stage=root.querySelector('.print-stage');
 const paper=stage.querySelector('.print-paper'),item=stage.querySelector('.print-item');
 const button=name=>root.querySelector(`[data-view="${name}"]`).click();
 Object.defineProperties(stage,{clientWidth:{value:540},clientHeight:{value:440}});
 stage.getBoundingClientRect=()=>({left:0,top:0,width:540,height:440});
 stage.setPointerCapture=()=>{};
 let editing=false;
 const view=installPrintViewport(root,{blocked:()=>editing,clearSelection:()=>{}});
 t.after(()=>{view.destroy();window.close();});
 view.update({id:'a'});
 const initial=paper.style.transform;
 assert.equal(view.scale,.5);
 assert.equal(view.snap,true);
 button('snap');assert.equal(view.snap,false);
 const wheel=()=>item.dispatchEvent(new window.WheelEvent('wheel',{deltaY:-100,clientX:100,clientY:50,cancelable:true,bubbles:true}));
 editing=true;
 assert.equal(wheel(),true);assert.equal(view.scale,.5);
 editing=false;
 assert.equal(wheel(),false);assert.ok(view.scale>.5);
 const zoomed=paper.style.transform;
 view.update({id:'a'});assert.equal(paper.style.transform,zoomed);
 button('pan');
 for(const [type,x] of [['pointerdown',10],['pointermove',40],['pointerup',40]]){
  const event=new window.MouseEvent(type,{clientX:x,clientY:80,bubbles:true});
  Object.defineProperty(event,'pointerId',{value:1});
  item.dispatchEvent(event);
 }
 assert.notEqual(paper.style.transform,zoomed);
 button('reset');
 assert.equal(paper.style.transform,initial);assert.equal(view.panning,false);
 assert.equal(view.snap,false);
 view.actual();assert.equal(view.scale,1);
 view.update({id:'b'});assert.equal(view.scale,.5);
 assert.equal(root.querySelector('.print-sheet').style.transform,'');
 assert.doesNotMatch(printToolbar(true),/print-view-controls/);
});
