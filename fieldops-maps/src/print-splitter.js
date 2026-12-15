export function installPrintSplitter(root,fitPage){
 const view=root.ownerDocument.defaultView;
 const body=root.querySelector('.print-body'),stage=body.querySelector('.print-stage');
 const toggle=root.querySelector('.print-pages-toggle');
 const narrow=()=>body.clientWidth<=650;
 let compact=narrow(),expanded=!!toggle&&!compact;
 function panel(side,direction){
  const handle=body.querySelector('.print-'+side+'-splitter');
  const key='fieldmaps-print-'+side+'-width';
  let preferred=0,drag=null;
  try{preferred=Number(view.localStorage.getItem(key))||0;}catch{}
  function save(value){
   preferred=value;
   try{view.localStorage.setItem(key,String(value));}catch{}
   layout();
  }
  const current=()=>Number(handle.getAttribute('aria-valuenow'));
  handle.onpointerdown=e=>{
   if(e.button!==0||drag)return;
   e.preventDefault();handle.focus();handle.setPointerCapture(e.pointerId);
   drag={id:e.pointerId,x:e.clientX,width:current(),value:current()};
  };
  handle.onpointermove=e=>{
   if(drag?.id!==e.pointerId)return;
   drag.value=drag.width+direction*(e.clientX-drag.x);layout();
  };
  handle.onpointerup=e=>{if(drag?.id===e.pointerId){drag=null;save(current());}};
  handle.onlostpointercapture=()=>{if(drag){drag=null;layout();}};
  handle.ondblclick=()=>save(0);
  handle.onkeydown=e=>{
   const step=(e.shiftKey?50:10)*direction;
   const keys={ArrowLeft:current()-step,ArrowRight:current()+step,Home:Number(handle.getAttribute('aria-valuemin')),End:Number(handle.getAttribute('aria-valuemax'))};
   if(!Object.hasOwn(keys,e.key))return;
   e.preventDefault();e.stopPropagation();
   save(Math.max(Number(handle.getAttribute('aria-valuemin')),Math.min(Number(handle.getAttribute('aria-valuemax')),keys[e.key])));
  };
  return (min,max,fallback)=>{
   const width=Math.max(min,Math.min(max,Math.round(drag?.value??(preferred||fallback))));
   body.style.setProperty('--'+side+'-width',width+'px');
   handle.setAttribute('aria-valuemin',min);
   handle.setAttribute('aria-valuemax',max);
   handle.setAttribute('aria-valuenow',width);
   return width;
  };
 }
 const settings=panel('settings',-1),pages=toggle&&panel('pages',1);
 function layout(){
  const width=body.clientWidth;
  if(compact!==narrow()){compact=narrow();expanded=!!toggle&&!compact;}
  body.classList.toggle('pages-open',expanded);
  toggle?.setAttribute('aria-expanded',String(expanded));
  const left=pages&&expanded&&!compact?pages(168,Math.min(480,Math.floor(width*.4),width-440),width<=900?174:216)+10:0;
  const available=width-left-10;
  const min=Math.min(240,Math.floor(available*.55));
  settings(min,Math.max(min,Math.min(560,Math.floor(available*.7))),Math.min(300,available*.4));
 }
 if(toggle)toggle.onclick=()=>{
  expanded=!expanded;layout();
  if(expanded)body.querySelector('[aria-current="page"]')?.scrollIntoView({block:'nearest'});
 };
 layout();
 const observer=new view.ResizeObserver(entries=>{
  if(entries.some(e=>e.target===body))layout();
  fitPage();
 });
 observer.observe(body);observer.observe(stage);
 return observer;
}
