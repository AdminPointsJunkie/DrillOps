// This notice stays outside the page being captured and the scrolling settings.
export function installPDFProgress(root){
 const notice=document.createElement('div');
 notice.className='print-pdf-progress';
 notice.hidden=true;
 notice.innerHTML='<span role="status"></span><a hidden>Download PDF</a><button type="button">Cancel</button>';
 root.append(notice);
 const message=notice.querySelector('span'),link=notice.querySelector('a'),button=notice.querySelector('button');
 let controller=null;
 function clear(){
  if(link.hasAttribute('href'))URL.revokeObjectURL(link.href);
  link.removeAttribute('href');link.hidden=true;notice.hidden=true;
 }
 function finish(text){
  controller=null;message.textContent=text;
  button.textContent='Dismiss';button.disabled=false;
 }
 button.onclick=()=>{
  if(!controller){clear();return;}
  controller.abort();button.disabled=true;message.textContent='Cancelling export…';
 };
 return {
  clear,finish,
  start(){
   clear();controller=new AbortController();button.textContent='Cancel';button.disabled=false;
   notice.hidden=false;message.textContent='Preparing PDF…';
   return controller.signal;
  },
  update(text){message.textContent=text;},
  download(blob,name,text){
   if(!blob?.size)throw Error('The PDF could not be created. Try a lower DPI.');
   link.href=URL.createObjectURL(blob);link.download=name;link.hidden=false;
   finish(text);link.click();
  }
 };
}
