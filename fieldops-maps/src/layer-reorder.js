import {findNode,moveNode} from './layer-tree.js';

export function installLayerReorder(root,{getTree,canMove,onChange}){
 const doc=root.ownerDocument,side=root.closest('#sidebar');
 let drag=null,marks=[];
 function clearMarks(){
  for(const el of marks)el.classList.remove('drop-before','drop-after','drop-inside');
  marks=[];
 }
 function mark(el,position){el.classList.add('drop-'+position);marks.push(el);}
 function destination(el,y){
  if(!el||!root.contains(el)||!drag||!canMove()||drag.tree!==getTree())return;
  const row=el.closest('.layer-card,[data-group-drop],[data-root-drop]');
  if(!row)return;
  const id=row.dataset.id||row.dataset.groupDrop||null;
  if(id===drag.id||drag.source.contains(row))return;
  if(row.hasAttribute('data-group-drop'))return {row,id,position:'inside'};
  if(!id)return {row,id,position:'after'};
  const rect=row.getBoundingClientRect();
  return {row,id,position:y<rect.top+rect.height/2?'before':'after'};
 }
 function preview(target){
  clearMarks();
  if(!target)return;
  const {row,id,position}=target;
  if(position==='inside'){
   mark(row,'inside');
   // Group drops append after the last child, even when hovering the heading.
   const end=row.closest('[data-group]')?.querySelector(':scope > .group-contents:not([hidden]) > .group-drop-zone');
   mark(end||row,end?'before':'after');
  }else mark(row,id?position:'before');
 }
 function finish(target){
  const current=drag;drag=null;
  clearMarks();root.classList.remove('reordering');
  if(!current)return;
  if(current.pointer!=null&&current.handle.hasPointerCapture?.(current.pointer))current.handle.releasePointerCapture(current.pointer);
  if(target&&moveNode(current.tree,current.id,target.id,target.position))onChange();
 }
 function begin(e){
  const handle=e.target.closest('[data-drag]');
  if(!handle||drag||!canMove())return false;
  const id=handle.dataset.drag,tree=getTree(),source=handle.closest('.layer-card,[data-group]');
  if(!source||!findNode(tree,id))return false;
  drag={id,tree,source,handle,pointer:e.pointerId,x:e.clientX,y:e.clientY,started:false};
  return true;
 }
 root.addEventListener('pointerdown',e=>{
  if(e.button===0&&begin(e))drag.handle.setPointerCapture(e.pointerId);
 });
 const atPointer=e=>destination(doc.elementFromPoint(e.clientX,e.clientY),e.clientY);
 root.addEventListener('pointermove',e=>{
  if(!drag||drag.pointer!==e.pointerId)return;
  if(!drag.started&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<5)return;
  drag.started=true;e.preventDefault();root.classList.add('reordering');
  const rect=side.getBoundingClientRect();
  if(e.clientY<rect.top+35)side.scrollTop-=12;
  else if(e.clientY>rect.bottom-35)side.scrollTop+=12;
  preview(atPointer(e));
 });
 root.addEventListener('pointerup',e=>{
  if(drag&&drag.pointer===e.pointerId)finish(drag.started?atPointer(e):null);
 });
 for(const type of ['pointercancel','lostpointercapture'])root.addEventListener(type,e=>{
  if(drag&&drag.pointer===e.pointerId)finish();
 });
 root.addEventListener('dragstart',e=>{
  if(!e.target.closest('[data-drag]'))return;
  if(!begin(e)){e.preventDefault();return;}
  e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',drag.id);
  root.classList.add('reordering');
 });
 root.addEventListener('dragover',e=>{
  if(!drag||drag.pointer!=null)return;
  e.preventDefault();e.dataTransfer.dropEffect='move';preview(destination(e.target,e.clientY));
 });
 root.addEventListener('dragleave',e=>{if(drag&&!root.contains(e.relatedTarget))clearMarks();});
 root.addEventListener('drop',e=>{
  if(!drag||drag.pointer!=null)return;
  e.preventDefault();e.stopPropagation();finish(destination(e.target,e.clientY));
 });
 root.addEventListener('dragend',()=>{if(drag)finish();});
 doc.addEventListener('keydown',e=>{if(e.key==='Escape'&&drag)finish();});
 doc.defaultView.addEventListener('blur',()=>{if(drag)finish();});
}
