const clamp=(value,min,max)=>Math.min(max,Math.max(min,value));

// Keep the viewport outside the sheet. Leaflet and export always measure the
// unscaled page, even while the user is working on a magnified detail.
export function installPrintViewport(root,{quick,blocked,clearSelection}){
 const stage=root.querySelector('.print-stage'),sheet=stage.querySelector('.print-sheet');
 const paper=stage.querySelector('.print-paper');
 const controls=root.querySelector('.print-view-controls');
 const panButton=controls?.querySelector('[data-view=pan]');
 const snapButton=controls?.querySelector('[data-view=snap]');
 const events=new AbortController(),options={signal:events.signal};
 let width,height,pageId,scale=1,x=0,y=0,fit=true,hand=false,space=false,pan=null;
 const minimum=()=>Math.min(.1,fitScale());
 const fitScale=()=>Math.max(.001,Math.min(1,(stage.clientWidth-40)/width,(stage.clientHeight-40)/height));
 function paint(){
  if(fit){scale=fitScale();x=y=0;}
  if(quick){sheet.style.zoom=scale;return;}
  const w=stage.clientWidth,h=stage.clientHeight;
  const limitX=Math.max(0,(w+width*scale)/2-40),limitY=Math.max(0,(h+height*scale)/2-40);
  x=clamp(x,-limitX,limitX);y=clamp(y,-limitY,limitY);
  paper.style.transform=`translate(${(w-width*scale)/2+x}px,${(h-height*scale)/2+y}px) scale(${scale})`;
  paper.style.setProperty('--inverse-scale',1/scale);
  controls.querySelector('output').textContent=Math.round(scale*100)+'%';
  controls.querySelector('[data-view=out]').disabled=scale<=minimum();
  controls.querySelector('[data-view=in]').disabled=scale>=8;
 }
 function zoom(value,anchorX=0,anchorY=0){
  const next=clamp(value,minimum(),8);
  x=anchorX+(x-anchorX)*next/scale;
  y=anchorY+(y-anchorY)*next/scale;
  fit=false;scale=next;paint();
 }
 function cursor(){
  stage.classList.toggle('print-hand',hand||space);
  stage.classList.toggle('print-panning',!!pan);
  panButton?.setAttribute('aria-pressed',String(hand));
 }
 function reset(){
  hand=space=false;pan=null;cursor();fit=true;paint();
  if(quick)stage.scrollTo(0,0);
 }
 if(!quick){
  stage.tabIndex=-1;
  const focusStage=()=>stage.focus({preventScroll:true});
  controls.addEventListener('click',event=>{
   const button=event.target.closest('[data-view]');
   if(!button||blocked())return;
   if(event.detail)focusStage();
   switch(button.dataset.view){
    case 'pan': hand=!hand;cursor();break;
    case 'snap': snapButton.setAttribute('aria-pressed',String(!api.snap));break;
    case 'in': zoom(scale*1.25);break;
    case 'out': zoom(scale/1.25);break;
    case 'reset': reset();break;
   }
  });
  stage.addEventListener('wheel',event=>{
   if(blocked())return;
   event.preventDefault();
   if(pan||!event.deltaY)return;
   const rect=stage.getBoundingClientRect();
   const delta=event.deltaY*([1,16,stage.clientHeight][event.deltaMode]||1);
   zoom(scale*Math.exp(-clamp(delta,-240,240)*.002),event.clientX-rect.left-rect.width/2,event.clientY-rect.top-rect.height/2);
  },{passive:false});
  stage.addEventListener('pointerdown',event=>{
   if(blocked()||pan)return;
   focusStage();
   const blank=!event.target.closest('.print-item');
   if(event.button!==1&&!(event.button===0&&(blank||hand||space)))return;
   event.preventDefault();event.stopPropagation();
   stage.setPointerCapture(event.pointerId);
   pan={id:event.pointerId,x,y,left:event.clientX,top:event.clientY,clear:blank&&!hand&&!space&&event.button===0};
   cursor();
  },true);
  stage.addEventListener('pointermove',event=>{
   if(pan?.id!==event.pointerId)return;
   const dx=event.clientX-pan.left,dy=event.clientY-pan.top;
   if(!pan.moved&&Math.hypot(dx,dy)<3)return;
   pan.moved=true;fit=false;x=pan.x+dx;y=pan.y+dy;paint();
  });
  function endPan(event){
   if(pan?.id!==event.pointerId)return;
   if(event.type==='pointerup'&&pan.clear&&!pan.moved)clearSelection();
   pan=null;cursor();
  }
  for(const name of ['pointerup','pointercancel','lostpointercapture'])stage.addEventListener(name,endPan);
  document.addEventListener('keydown',event=>{
   if(blocked()||event.defaultPrevented||root.querySelector('dialog[open]'))return;
   if(event.code!=='Space'||event.target.closest('input,textarea,select,button,summary,[contenteditable]'))return;
   event.preventDefault();space=true;cursor();
  },options);
  document.addEventListener('keyup',event=>{if(event.code==='Space'){space=false;cursor();}},options);
  window.addEventListener('blur',()=>{space=false;pan=null;cursor();},options);
 }
 const api={
  get scale(){return scale;},
  get snap(){return snapButton?.getAttribute('aria-pressed')==='true';},
  get panning(){return hand||space||!!pan;},
  update(page){
   const w=parseFloat(sheet.style.width),h=parseFloat(sheet.style.height);
   if(pageId!==page.id||width!==w||height!==h||quick){
    width=w;height=h;pageId=page.id;reset();
   }else paint();
  },
  reveal(element){
   if(!element||fit||quick)return;
   const box=element.getBoundingClientRect(),area=stage.getBoundingClientRect();
   if(box.right<area.left||box.left>area.right||box.bottom<area.top||box.top>area.bottom){
    x+=area.left+area.width/2-box.left-box.width/2;
    y+=area.top+area.height/2-box.top-box.height/2;
    paint();
   }
  },
  guides({x,y}={}){
   if(quick)return;
   const vertical=paper.querySelector('.print-guide-x'),horizontal=paper.querySelector('.print-guide-y');
   vertical.hidden=x==null;horizontal.hidden=y==null;
   if(x!=null)vertical.style.left=x+'px';
   if(y!=null)horizontal.style.top=y+'px';
  },
  reset,actual:()=>zoom(1),resize:paint,
  releaseHand(){hand=space=false;cursor();},
  destroy(){events.abort();}
 };
 return api;
}
