const paths={
 pan:'M7 12V6a1.5 1.5 0 0 1 3 0v5-7a1.5 1.5 0 0 1 3 0v7-6a1.5 1.5 0 0 1 3 0v7-4a1.5 1.5 0 0 1 3 0v7l-2 6H9l-6-8a1.6 1.6 0 0 1 2-2l2 2',
 snap:'M4 4h5v10a3 3 0 0 0 6 0V4h5v10a8 8 0 0 1-16 0zM4 9h5m6 0h5',
 minus:'M4 12h16',
 panel:'M3 4h18v16H3zM10 4v16',rename:'M4 16L16 4l4 4L8 20H4zM13 7l4 4',up:'M5 12l7-7 7 7M12 5v14',down:'M5 12l7 7 7-7M12 5v14',
 trash:'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7',duplicate:'M8 3h13v13M3 8h13v13H3z',settings:'M4 6h16M4 12h16M4 18h16M8 3v6M16 9v6M10 15v6',
 add:'M12 4v16M4 12h16',map:'M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2zM9 3v16M15 5v16',locator:'M12 2v4M12 18v4M2 12h4M18 12h4M12 6a6 6 0 1 0 0 12 6 6 0 0 0 0-12',legend:'M3 5h3v3H3zM10 6h11M3 11h3v3H3zM10 12h11M3 17h3v3H3zM10 18h11',text:'M4 4h16M12 4v16M8 20h8',image:'M3 3h18v18H3zM3 17l6-6 4 4 3-3 5 5M7 7h1',section:'M3 4h18v16H3zM3 9h18',brand:'M12 3l3 6 6 1-4 5 1 6-6-3-6 3 1-6-4-5 6-1z',upload:'M12 16V3M7 8l5-5 5 5M4 16v5h16v-5',saved:'M3 7l9-5 9 5-9 5zM3 12l9 5 9-5M3 17l9 5 9-5',view:'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14M15 15l6 6',fit:'M8 3H3v5M16 3h5v5M3 16v5h5M21 16v5h-5',actual:'M8 7v10M16 7v10M11 10h2M11 14h2',layout:'M3 3h18v18H3zM3 8h18M15 8v13',save:'M4 3h13l3 3v15H4zM8 3v6h8V3M8 21v-8h8v8',close:'M5 5l14 14M19 5 5 19'
};
export const printIcon=name=>`<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
const button=(label,symbol,attribute,value)=>`<button type="button" ${attribute}="${value}" title="${label}" aria-label="${label}">${printIcon(symbol)}<span>${label}</span></button>`;
const menu=(label,symbol,items)=>`<details class="print-tool-category"><summary title="${label}" aria-label="${label}">${printIcon(symbol)}<span class="print-category-chevron" aria-hidden="true">⌄</span></summary><div class="print-category-menu"><small>${label}</small>${items}</div></details>`;
const viewControls=`<div class="print-view-controls" role="group" aria-label="Layout view">
 <button type="button" data-view="pan" aria-pressed="false" title="Pan layout · Space + drag or middle mouse" aria-label="Pan layout">${printIcon('pan')}<span>Pan</span></button>
 <button type="button" data-view="out" title="Zoom layout out" aria-label="Zoom layout out">${printIcon('minus')}</button>
 <output aria-label="Layout zoom">100%</output>
 <button type="button" data-view="in" title="Zoom layout in" aria-label="Zoom layout in">${printIcon('add')}</button>
 <button type="button" data-view="reset" title="Centre and fit the page without changing any elements" aria-label="Reset layout">${printIcon('fit')}<span>Reset layout</span></button>
 <button type="button" data-view="snap" aria-pressed="true" title="Snap to edges and centres · Hold Alt to bypass" aria-label="Snap to edges and centres">${printIcon('snap')}<span>Snap</span></button>
</div>`;
export function printToolbar(quick=false,temporary=false){
 return `<div class="print-toolbar">${quick?'':`<button type="button" class="print-pages-toggle" aria-controls="print-pages" aria-label="Toggle pages and elements" title="Toggle pages and elements">${printIcon('panel')}</button>`}<strong>${quick?'Export image':'Create Map'}</strong><nav class="print-category-tools" aria-label="Export layout tools">${quick?'':menu('Add elements','add',['map','locator','legend','text','image','section'].map(t=>button(({map:'Map',locator:'Locator',legend:'Legend',text:'Text box',image:'Image',section:'Section'})[t],t,'data-add',t)).join(''))}${menu('Branding','brand',button('Upload logo','upload','data-command','upload-logo')+(temporary?'':button('Saved logo','saved','data-command','workspace-logo')))}${menu('View','view',button('Fit page','fit','data-command','fit-page')+button('100%','actual','data-command','actual-size'))}${quick?'':menu('Layouts','layout',(temporary?'':button('Save layout','save','data-command','save-template'))+button(temporary?'Sample layouts':'My layouts','layout','data-command','templates'))}</nav>${quick?'':viewControls}<button type="button" class="print-close-icon" data-command="close" title="Close editor" aria-label="Close editor">${printIcon('close')}</button><span class="print-edit-hint" role="status" hidden><span>Editing map · Esc to finish</span><button type="button" data-command="done-map">Done</button></span></div>`;
}
export function installPrintToolbar(root){
 const menus=[...root.querySelectorAll('.print-tool-category')];
 for(const menu of menus)menu.addEventListener('toggle',()=>{if(menu.open)for(const other of menus)if(other!==menu)other.open=false;});
 root.addEventListener('click',event=>{if(event.target.closest('.print-tool-category summary'))return;for(const menu of menus)menu.open=false;},true);
 root.addEventListener('keydown',event=>{if(event.key==='Escape'){const menu=event.target.closest('.print-tool-category[open]');if(menu){event.preventDefault();event.stopPropagation();menu.open=false;menu.querySelector('summary').focus();}}});
}
