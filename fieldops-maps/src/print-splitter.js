const storageKey='fieldmaps-print-settings-width';
export function installPrintSplitter(root,fitPage){
 const body=root.querySelector('.print-body'),handle=body.querySelector('.print-splitter');
 const pages=body.querySelector('.print-pages'),stage=body.querySelector('.print-stage');
 let preferred=0,drag=null;
 try{preferred=Number(localStorage.getItem(storageKey))||0;}catch{}
 function apply(value){
  const available=body.clientWidth-pages.offsetWidth-handle.offsetWidth;
  const min=Math.min(240,Math.floor(available*.55));
  const max=Math.max(min,Math.min(560,Math.floor(available*.70)));
  const width=Math.max(min,Math.min(max,Math.round(value||Math.min(300,available*.4))));
  body.style.setProperty('--settings-width',width+'px');
  handle.setAttribute('aria-valuemin',min);
  handle.setAttribute('aria-valuemax',max);
  handle.setAttribute('aria-valuenow',width);
  return width;
 }
 function save(value){
  preferred=value===0?0:apply(value);
  if(!preferred)apply(0);
  try{localStorage.setItem(storageKey,String(preferred));}catch{}
 }
 const current=()=>Number(handle.getAttribute('aria-valuenow'));
 handle.onpointerdown=e=>{
  if(e.button!==0||drag)return;
  e.preventDefault();handle.focus();handle.setPointerCapture(e.pointerId);
  drag={id:e.pointerId,x:e.clientX,width:current()};
 };
 handle.onpointermove=e=>{if(drag?.id===e.pointerId)apply(drag.width+drag.x-e.clientX);};
 handle.onpointerup=e=>{if(drag?.id===e.pointerId){drag=null;save(current());}};
 handle.onlostpointercapture=()=>{if(drag){drag=null;apply(preferred);}};
 handle.ondblclick=()=>save(0);
 handle.onkeydown=e=>{
  const step=e.shiftKey?50:10;
  const keys={ArrowLeft:current()+step,ArrowRight:current()-step,Home:Number(handle.getAttribute('aria-valuemin')),End:Number(handle.getAttribute('aria-valuemax'))};
  if(!Object.hasOwn(keys,e.key))return;
  e.preventDefault();e.stopPropagation();save(keys[e.key]);
 };
 apply(preferred);
 const observer=new ResizeObserver(entries=>{
  if(entries.some(e=>e.target===body)&&!drag)apply(preferred);
  fitPage();
 });
 observer.observe(body);observer.observe(stage);
 return observer;
}
