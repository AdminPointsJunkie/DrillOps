import test from 'node:test';
import assert from 'node:assert/strict';
import {dragFrame} from '../src/print-alignment.js';

const box={id:'drag',x:15,y:15,w:30,h:20};
const page={width:200,height:140,items:[box,
 {id:'fixed',x:40,y:25,w:45,h:60},
 {id:'hidden',x:41,y:26,w:25,h:25,hidden:true}
]};

test('align visible frame edges without moving the source or snapping to hidden elements',()=>{
 const before=structuredClone(page);
 const result=dragFrame(box,page,26,11,null,4);
 assert.deepEqual(result.frame,{x:40,y:25,w:30,h:20});
 assert.deepEqual(result.guides,{x:40,y:25});
 assert.deepEqual(page,before);
 assert.deepEqual(dragFrame(box,page,26,11,null,4,false),{frame:{x:41,y:26,w:30,h:20},guides:{}});
});

test('page edges, centre and screen-pixel tolerance at different magnifications',()=>{
 const plain={...page,items:[box]};
 assert.deepEqual(dragFrame(box,plain,71,44,null,5).guides,{x:100,y:70});
 assert.deepEqual(dragFrame(box,plain,71,44,null,10).frame,{x:86,y:59,w:30,h:20});
 assert.deepEqual(dragFrame(box,plain,-60,200,null,1).guides,{x:0,y:140});
 assert.deepEqual(dragFrame(box,plain,1,0,null,1).frame,{x:16,y:15,w:30,h:20});
});

test('corner snaps leave the opposite corner fixed and respect minimum dimensions',()=>{
 const item={id:'drag',x:10,y:10,w:62,h:65};
 for(const corner of ['se','sw','ne','nw']){
  const west=corner.includes('w'),north=corner.includes('n');
  const {frame,guides}=dragFrame(item,page,west?31:14,north?16:11,corner,4);
  assert.equal(frame.x,west?40:10);
  assert.equal(frame.y,north?25:10);
  assert.equal(frame.x+frame.w,west?72:85);
  assert.equal(frame.y+frame.h,north?75:85);
  assert.deepEqual(guides,{x:west?40:85,y:north?25:85});
 }
 const tiny={...item,x:39,y:24};
 const {frame}=dragFrame(tiny,page,-100,-100,'se',1);
 assert.ok(frame.w>=5&&frame.h>=5);
});
