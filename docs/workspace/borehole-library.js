(function(){
 'use strict';
 if(!document.getElementById('page-borehole-library'))return;
 const el=id=>document.getElementById('bl-'+id),pid=()=>el('site').value;
 let columnFilters={},sortColumn="",sortDirection="asc",columns=[],writable=[],editState=null;
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const text=v=>v===null||v===undefined||v===''?'—':String(v);
 const sheets=['Borehole Header','Casing','Cementing','Drilling','Geologists','Lithology','Point Loads','Sample Dispatch','RMU & Defects'];
 let generation=0,listRequest=0,detailRequest=0,offset=0,total=0,rows=[],active=null,job=null,timer=null,busy=false,searchTimer=null;
 let category='Borehole Header';
 async function api(path,params={},options={}){
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),options.method?120000:30000);
  try{
  const response=await fetch(API+'/borehole-library'+path+'?'+new URLSearchParams(params),{cache:'no-store',...options,signal:controller.signal});
  const data=await response.json();
  if(!response.ok)throw Error(typeof data.detail==='string'?data.detail:'The request could not be completed. Please retry.');
  return data;
  }catch(error){if(error.name==='AbortError')throw Error('Loading took too long. Use Refresh to retry.');throw error;}finally{clearTimeout(timeout);}
 }
 function valid(g,p){return g===generation&&p===pid();}
 function setBusy(on){busy=on;el('upload').disabled=on;el('file').disabled=on;el('publish').disabled=on;}
 function preview(value){
  job=value;const s=value.summary||{};
  el('publish').hidden=!['ready','published'].includes(value.status)||value.active;
  el('import-message').textContent=value.interrupted?'Validation was interrupted. Upload this workbook again.':value.status==='failed'?value.error:value.status==='processing'?'Validating in background. '+(value.progress||'Reading workbook…'):value.active?'This workbook is the current published library.':'Validation complete. Check the source projects and row counts below before publishing.';
  el('preview').innerHTML=s.counts?'<strong>'+esc(value.filename)+'</strong><p>'+Number(s.boreholes).toLocaleString()+' borehole versions · '+Number(s.records).toLocaleString()+' source rows · Source projects: '+esc((s.source_projects||[]).join(', '))+'</p><table><thead><tr><th>Worksheet</th><th>Rows</th></tr></thead><tbody>'+Object.entries(s.counts).map(([n,c])=>'<tr><td>'+esc(n)+'</td><td>'+Number(c).toLocaleString()+'</td></tr>').join('')+'</tbody></table>'+(s.warnings||[]).map(w=>'<p>'+esc(w)+'</p>').join(''):'';
 }
 async function poll(id,g,p){
  clearTimeout(timer);
  try{const next=await api('/imports/'+id,{site:p});if(!valid(g,p))return;preview(next);if(next.status==='processing'&&!next.interrupted)timer=setTimeout(()=>poll(id,g,p),2500);else await history(g,p);}
  catch(e){if(valid(g,p))el('import-message').textContent=e.message+' Use Refresh to check the import again.';}
 }
 async function history(g,p){
  const values=await api('/imports',{site:p});if(!valid(g,p))return;
  el('history').innerHTML=values.map(v=>'<article><strong>'+esc(v.filename)+'</strong><small>'+esc(v.status)+(v.active?' · Current library':'')+' · '+new Date(v.created_at).toLocaleString('en-AU',{timeZone:'Australia/Brisbane'})+'</small><button class="btn-secondary" data-job="'+esc(v.id)+'">View import</button></article>').join('')||'No imports yet.';
  if(!job&&values[0]?.status==='processing')poll(values[0].id,g,p);
 }
 function empty(title,description){
  el('results').hidden=true;el('empty').hidden=false;el('empty-title').textContent=title;el('empty-description').textContent=description;
  el('prev').disabled=true;el('next').disabled=true;el('page').textContent='';el('rows').innerHTML='';
 }
 function updateScope(){
  el('scope').textContent='Historical site archive · '+(pid()||'All sites');
  el('import-scope').textContent='Workbooks belong to a site library. They do not add holes to a drilling campaign.';
  el('upload').disabled=false;el('file').disabled=false;
 }
 function renderTabs(counts={}){
  el('sheet-tabs').innerHTML=sheets.map(s=>'<button role="tab" aria-selected="'+(s===category)+'" data-sheet="'+esc(s)+'">'+esc(s)+' <small>'+Number(counts[s]||0).toLocaleString()+'</small></button>').join('');
 }
 function renderColumns(next){
  if(JSON.stringify(columns)===JSON.stringify(next)&&el('grid-head').children.length)return;
  columns=next;
  el('grid-head').innerHTML='<tr><th class="bl-row-number">Row</th>'+columns.map((c,i)=>'<th scope="col" aria-sort="none"><button data-sort="'+i+'" title="Sort '+esc(c)+'">'+esc(c)+' <span class="bl-sort-icon">↕</span></button><input data-filter="'+i+'" aria-label="Filter '+esc(c)+'" placeholder="Filter…" title="Search values; use [empty] or [not empty]" value="'+esc(columnFilters[c]||'')+'"></th>').join('')+'</tr>';
 }
 async function finishEdit(cancel=false){
  const e=editState;if(!e)return true;if(e.pending)return e.pending;
  if(cancel){editState=null;e.cell.textContent=e.before??'';return true;}
  const value=e.input.value;
  if(value===String(e.before??'')){editState=null;e.cell.textContent=e.before??'';return true;}
  e.input.disabled=true;el('message').textContent='Saving '+e.column+'…';
  e.pending=(async()=>{try{
   const saved=await api('/cell',{}, {method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({import_id:e.row.import_id,sheet:category,source_row:e.row.source_row,column:e.column,value,expected_revision:e.row.revisions[e.column]||0})});
   e.row.fields[e.column]=saved.value;e.row.revisions[e.column]=saved.revision;e.cell.textContent=saved.value??'';e.cell.classList.add('bl-edited');e.cell.title='Edited value · original retained in import';editState=null;
   el('message').textContent='Saved '+e.column+' · row '+e.row.source_row;el('message').classList.remove('tracking-error');return true;
  }catch(error){e.input.disabled=false;e.pending=null;el('message').textContent=error.message;el('message').classList.add('tracking-error');e.input.focus();return false;}})();
  return e.pending;
 }
 async function list(g=generation,p=pid()){
  if(!await finishEdit())return;
  const req=++listRequest;el('message').textContent='Loading '+category+'…';el('results').setAttribute('aria-busy','true');
  el('prev').disabled=true;el('next').disabled=true;
  el('clear').hidden=!el('search').value&&!Object.values(columnFilters).some(Boolean);
  try{const data=await api('/grid',{site:p,sheet:category,search:el('search').value,filters:JSON.stringify(columnFilters),sort:sortColumn,direction:sortDirection,offset,limit:100});if(!valid(g,p)||req!==listRequest)return;
   rows=data.rows;total=data.total;writable=data.writable_imports||[];renderTabs(data.counts);renderColumns(data.columns);
   el('message').textContent=total.toLocaleString()+' rows · Double-click a cell to edit · Enter saves · Esc cancels';el('message').classList.remove('tracking-error');
   el('empty').hidden=true;el('results').hidden=false;
   el('rows').innerHTML=rows.map((r,i)=>'<tr><th class="bl-row-number" scope="row">'+r.source_row+'</th>'+columns.map((c,j)=>'<td tabindex="0" data-row="'+i+'" data-col="'+j+'" class="'+(r.revisions[c]?'bl-edited':'')+'" title="'+esc(r.fields[c]??'')+'">'+esc(r.fields[c]??'')+'</td>').join('')+'</tr>').join('')||'<tr><td colspan="'+(columns.length+1)+'">No matching rows.</td></tr>';
   el('grid-head').querySelectorAll('[data-sort]').forEach(b=>{const selected=columns[Number(b.dataset.sort)]===sortColumn;b.parentElement.setAttribute('aria-sort',selected?(sortDirection==='asc'?'ascending':'descending'):'none');b.querySelector('span').textContent=selected?(sortDirection==='asc'?'↑':'↓'):'↕';});
   el('prev').disabled=offset===0;el('next').disabled=offset+rows.length>=total;el('page').textContent=total?(offset+1)+'–'+(offset+rows.length)+' of '+total.toLocaleString():'0 rows';
  }catch(e){if(valid(g,p)&&req===listRequest){el('message').textContent=e.message;el('message').classList.add('tracking-error');}}
  finally{if(valid(g,p)&&req===listRequest)el('results').removeAttribute('aria-busy');}
 }
 window.loadBoreholeLibrary=async()=>{
  if(!await finishEdit())return;const g=++generation;clearTimeout(timer);clearTimeout(searchTimer);job=null;rows=[];active=null;offset=0;renderTabs();
  if(el('import-dialog').open)el('import-dialog').close();
  el('results').hidden=true;el('empty').hidden=true;el('rows').innerHTML='';el('history').innerHTML='';el('preview').innerHTML='';el('publish').hidden=true;el('import-message').textContent='';el('file').value='';
  el('prev').disabled=true;el('next').disabled=true;updateScope();await list(g,pid());
 };
 el('manage').onclick=()=>{updateScope();el('import-site').value=pid();el('import-dialog').showModal();history(generation,pid()).catch(e=>el('import-message').textContent=e.message);};
 el('import-close').onclick=()=>el('import-dialog').close();
 el('clear').onclick=()=>{columnFilters={};el('grid-head').innerHTML='';el('search').value='';offset=0;list();};
 el('upload').onclick=async()=>{
  if(busy)return;const file=el('file').files[0],p=pid(),g=generation,site=el('import-site').value;
  if(!site||!file){el('import-message').textContent='Choose a site and an .xlsx workbook.';return;}
  if(!/\.xlsx$/i.test(file.name)||file.size>60*1024*1024){el('import-message').textContent='Choose an .xlsx workbook smaller than 60 MB.';return;}
  setBusy(true);el('publish').hidden=true;el('import-message').textContent='Uploading workbook…';
  try{const body=new FormData();body.append('site',site);body.append('file',file);const value=await api('/imports',{}, {method:'POST',body});if(!valid(g,p))return;preview(value);await poll(value.id,g,p);}
  catch(e){if(valid(g,p))el('import-message').textContent=e.message;}finally{setBusy(false);}
 };
 el('publish').onclick=async()=>{
  if(busy||!job)return;const g=generation,p=pid(),id=job.id;setBusy(true);
  try{const result=await api('/imports/'+id+'/publish',{site:p},{method:'POST'});if(!valid(g,p))return;preview(result);offset=0;await Promise.all([list(g,p),history(g,p)]);}
  catch(e){if(valid(g,p))el('import-message').textContent=e.message;}finally{setBusy(false);}
 };
 el('sheet-tabs').onclick=async e=>{const b=e.target.closest('[data-sheet]');if(!b||!await finishEdit())return;clearTimeout(searchTimer);category=b.dataset.sheet;columnFilters={};sortColumn='';columns=[];offset=0;el('grid-head').innerHTML='';await list();};
 el('grid-head').onclick=e=>{const b=e.target.closest('[data-sort]');if(!b)return;const c=columns[Number(b.dataset.sort)];sortDirection=sortColumn===c&&sortDirection==='asc'?'desc':'asc';sortColumn=c;offset=0;list();};
 el('grid-head').oninput=e=>{if(!e.target.matches('[data-filter]'))return;columnFilters[columns[Number(e.target.dataset.filter)]]=e.target.value;clearTimeout(searchTimer);searchTimer=setTimeout(()=>{offset=0;list();},300);};
 async function beginEdit(cell){
  if(!cell||!await finishEdit())return;
  const row=rows[Number(cell.dataset.row)],column=columns[Number(cell.dataset.col)];
  if(!writable.includes(row.import_id)){el('message').textContent='You have read-only access to this library.';return;}
  if(['Project','Borehole','Borehole Version'].includes(column)){el('message').textContent='Identity columns are read-only to preserve borehole links.';return;}
  const input=document.createElement('input');input.value=row.fields[column]??'';input.setAttribute('aria-label','Edit '+column+' row '+row.source_row);
  editState={cell,input,row,column,before:row.fields[column]};cell.textContent='';cell.appendChild(input);input.focus();input.select();
  input.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();finishEdit(true);}if(e.key==='Enter'){e.preventDefault();finishEdit();}};
  input.onblur=()=>{if(editState?.input===input)finishEdit();};
 }
 el('rows').ondblclick=e=>beginEdit(e.target.closest('td[data-col]'));
 el('rows').onkeydown=e=>{if(e.key==='F2'&&e.target.matches('td[data-col]')){e.preventDefault();beginEdit(e.target);}};
 el('history').onclick=e=>{const b=e.target.closest('[data-job]');if(b){el('import-panel').open=true;poll(b.dataset.job,generation,pid());}};
 el('prev').onclick=()=>{offset=Math.max(0,offset-100);list();};el('next').onclick=()=>{offset+=100;list();};
 el('site').onchange=()=>{clearTimeout(searchTimer);columnFilters={};sortColumn='';columns=[];el('grid-head').innerHTML='';offset=0;updateScope();list();};
 el('search').oninput=()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>{offset=0;list();},250);};el('refresh').onclick=loadBoreholeLibrary;
 const previous=triggerPageLoad;triggerPageLoad=function(page){previous(page);if(page==='borehole-library')loadBoreholeLibrary();};
})();
