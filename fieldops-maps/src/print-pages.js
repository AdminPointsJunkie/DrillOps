import {printIcon} from './print-toolbar.js';

// This is also the page order used by storage and multi-page PDF export.
export function renderPageList(host,pages,page,actions){
 const document=host.ownerDocument,index=pages.indexOf(page);
 host.innerHTML=`<div class="print-elements-heading">Pages <small>${pages.length}</small>
  <button data-page-add title="Add page" aria-label="Add page">${printIcon('add')}</button></div>
  <div class="print-page-rows"></div>
  <div class="print-page-actions">
   <button data-rename title="Rename page" aria-label="Rename page">${printIcon('rename')}Rename</button>
   <button data-move="-1" title="Move page up" aria-label="Move page up" ${index===0?'disabled':''}>${printIcon('up')}</button>
   <button data-move="1" title="Move page down" aria-label="Move page down" ${index===pages.length-1?'disabled':''}>${printIcon('down')}</button>
   <button data-command="delete-page" title="${pages.length===1?'Keep at least one page':'Delete page'}" aria-label="Delete page" ${pages.length===1?'disabled':''}>${printIcon('trash')}</button>
  </div>`;
 const rows=host.querySelector('.print-page-rows');
 let dragged=null;
 function move(from,to,focus){
  if(from===to||from<0||to<0||to>=pages.length)return;
  pages.splice(to,0,...pages.splice(from,1));
  actions.persist();
  renderPageList(host,pages,page,actions);
  (host.querySelector(focus+':enabled')||host.querySelector('[aria-current="page"]')).focus();
 }
 function rename(){
  const row=rows.children[index],input=document.createElement('input');
  input.value=page.name;input.setAttribute('aria-label','Page name');
  row.replaceWith(input);
  // Keep the editor settings change handler from rebuilding the page during blur.
  input.onchange=event=>event.stopPropagation();
  input.onblur=()=>{
   const name=input.value.trim();
   if(name&&name!==page.name){
    actions.rename(name);
    const label=row.querySelector('.print-page-name');
    label.textContent=label.title=name;
   }
   input.replaceWith(row);
  };
  input.onkeydown=event=>{
   if(event.isComposing||!['Enter','Escape'].includes(event.key))return;
   event.preventDefault();event.stopPropagation();
   if(event.key==='Escape')input.value=page.name;
   input.blur();row.focus();
  };
  input.focus();input.select();
 }
 host.querySelector('[data-rename]').onclick=rename;
 for(const button of host.querySelectorAll('[data-move]')){
  const delta=Number(button.dataset.move);
  button.onclick=()=>move(index,index+delta,`[data-move="${delta}"]`);
 }
 pages.forEach((entry,i)=>{
  const row=document.createElement('button');
  row.innerHTML=`<span class="print-page-number">${i+1}</span><span class="print-page-name"></span>`;
  const label=row.lastElementChild;
  label.textContent=label.title=entry.name||'Untitled page';
  if(entry===page)row.setAttribute('aria-current','page');
  row.onclick=()=>{
   if(entry!==page){
    const sidebar=host.parentElement;
    actions.selectPage(entry);
    sidebar.querySelector('[aria-current="page"]').focus();
   }
  };
  row.ondblclick=rename;
  row.draggable=pages.length>1;
  row.ondragstart=e=>{
   if(row.disabled){e.preventDefault();return;}
   dragged=i;e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',entry.name);
  };
  row.ondragover=e=>{
   if(dragged===null||dragged===i)return;
   e.preventDefault();e.dataTransfer.dropEffect='move';
   row.dataset.drop=dragged<i?'after':'before';
  };
  row.ondragleave=()=>{delete row.dataset.drop;};
  row.ondragend=()=>{dragged=null;for(const button of rows.children)delete button.dataset.drop;};
  row.ondrop=e=>{
   if(dragged===null)return;
   e.preventDefault();e.stopPropagation();
   move(dragged,i,'[aria-current="page"]');
  };
  rows.append(row);
 });
 const active=rows.children[index];
 rows.scrollTop=Math.max(0,active.offsetTop+active.offsetHeight-rows.clientHeight);
}
