(function(){
 'use strict';
 if(!document.getElementById('page-borehole-library'))return;
 const el=id=>document.getElementById('bl-'+id),pid=()=>el('site').value;
 let columnFilters={},sortColumn="",sortDirection="asc",columns=[],writable=[],editState=null,pasting=false,loadedView='';
 const viewKey=()=>JSON.stringify([pid(),category,el('search').value,columnFilters,sortColumn,sortDirection,offset]);
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const text=v=>v===null||v===undefined||v===''?'—':String(v);
 const sheets=['Borehole Header','Casing','Cementing','Drilling','Geologists','Lithology','Point Loads','Sample Dispatch','RMU & Defects','Water Observation'];
 let generation=0,listRequest=0,detailRequest=0,offset=0,total=0,rows=[],active=null,job=null,timer=null,busy=false,searchTimer=null;
 let category='Borehole Header';
 let valueRequest=0,valueTimer=null,choiceRequest=0,choiceTimer=null,choiceTarget=null,choiceValues=[];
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
 function setBusy(on){busy=on;el('upload').disabled=on;el('file').disabled=on;el('import-site').disabled=on;el('publish').disabled=on;}
 function preview(value){
  job=value;const s=value.summary||{};
  el('publish').hidden=!['ready','published'].includes(value.status)||value.active||Boolean(s.merge);
  el('import-message').textContent=value.interrupted?'Validation was interrupted. Upload this workbook again.':value.status==='failed'?value.error:value.status==='processing'?'Validating in background. '+(value.progress||'Reading workbook…'):value.active?'This workbook is the current published library.':'Validation complete. Check the source projects and row counts below before publishing.';
  if(s.merge){
   const m=s.merge;
   el('import-message').textContent=`Merged into the site library. ${m.filled.toLocaleString()} blank cells filled, ${m.unchanged.toLocaleString()} matching populated cells, ${m.conflicts.toLocaleString()} conflicting cells retained in DrillOps. ${m.added_rows.toLocaleString()} rows added or supplied with headers. ${m.held_rows.toLocaleString()} unmatched or ambiguous rows held for review. ${m.version_differences.toLocaleString()} borehole version differences.`;
  }
  el('preview').innerHTML=s.counts?'<strong>'+esc(value.filename)+'</strong><p>'+Number(s.boreholes).toLocaleString()+' borehole versions · '+Number(s.records).toLocaleString()+' source rows · Source projects: '+esc((s.source_projects||[]).join(', '))+'</p><table><thead><tr><th>Worksheet</th><th>Rows</th></tr></thead><tbody>'+Object.entries(s.counts).map(([n,c])=>'<tr><td>'+esc(n)+'</td><td>'+Number(c).toLocaleString()+'</td></tr>').join('')+'</tbody></table>'+(s.warnings||[]).map(w=>'<p>'+esc(w)+'</p>').join(''):'';
  if(s.merge?.conflicts_by_field){
   const breakdown=Object.entries(s.merge.conflicts_by_field).map(([sheet,fields])=>
    '<p><strong>'+esc(sheet)+'</strong> · '+Object.entries(fields).map(([field,n])=>esc(field)+' ('+Number(n).toLocaleString()+')').join(', ')+'</p>').join('');
   el('preview').insertAdjacentHTML('beforeend','<details><summary>Conflicts by field</summary>'+breakdown+'</details>');
  }
 }
 async function poll(id,g,p){
  clearTimeout(timer);
  try{const next=await api('/imports/'+id,{site:p});if(!valid(g,p))return;preview(next);if(next.status==='processing'&&!next.interrupted)timer=setTimeout(()=>poll(id,g,p),2500);else await history(g,p);}
  catch(e){if(valid(g,p))el('import-message').textContent=e.message+' Use Refresh to check the import again.';}
 }
 async function history(g,p){
  const values=await api('/imports',{site:p});if(!valid(g,p))return;
  el('history').innerHTML=values.map(v=>'<article><strong>'+esc(v.filename)+'</strong><small>'+esc(v.status)+(v.active?' · Current library':'')+' · '+new Date(v.created_at).toLocaleString('en-AU',{timeZone:'Australia/Brisbane',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'})+'</small><button class="btn-secondary" data-job="'+esc(v.id)+'">View import</button></article>').join('')||'No imports yet.';
  if(!job&&values[0]?.status==='processing')poll(values[0].id,g,p);
 }
 function empty(title,description){
  el('results').hidden=true;el('empty').hidden=false;el('empty-title').textContent=title;el('empty-description').textContent=description;
  el('prev').disabled=true;el('next').disabled=true;el('page').textContent='';el('rows').innerHTML='';
 }
 function updateScope(){
  el('scope').textContent='Shared borehole data · '+(pid()||'All sites');
  el('import-scope').textContent='Choose the site these records belong to. The collar table connects them with existing boreholes and their campaign labels.';
  el('upload').disabled=false;el('file').disabled=false;
 }
 function renderTabs(counts={}){
  el('sheet-tabs').innerHTML=sheets.map(s=>'<button role="tab" aria-selected="'+(s===category)+'" data-sheet="'+esc(s)+'">'+esc(s)+' <small>'+Number(counts[s]||0).toLocaleString()+'</small></button>').join('');
 }
 function renderColumns(next){
  if(JSON.stringify(columns)===JSON.stringify(next)&&el('grid-head').children.length)return;
  columns=next;
  const oldColumn=el('value-column').value;el('value-column').innerHTML='<option value="">Choose column…</option>'+columns.map(c=>'<option>'+esc(c)+'</option>').join('');el('value-column').value=columns.includes(oldColumn)?oldColumn:'';
  loadFilterValues();
  el('grid-head').innerHTML='<tr><th class="bl-row-number">Row</th>'+columns.map((c,i)=>'<th scope="col" aria-sort="none"><button data-sort="'+i+'" title="Sort '+esc(c)+'">'+esc(c)+' <span class="bl-sort-icon">↕</span></button><input data-filter="'+i+'" aria-label="Filter '+esc(c)+'" placeholder="Filter…" title="Search values; use [empty] or [not empty]" value="'+esc(typeof columnFilters[c]==='string'?columnFilters[c]:'')+'"></th>').join('')+'</tr>';
  el('grid-head').querySelectorAll('[data-filter]').forEach(input=>{const f=columnFilters[columns[Number(input.dataset.filter)]];if(f&&typeof f==='object')input.placeholder='Equals: '+(f.equals||'(blank)');});
 }
 async function loadFilterValues(){
  const req=++valueRequest,column=el('value-column').value,sheet=category,site=pid();
  el('value-search').disabled=!column;el('value-filter').disabled=true;el('value-filter').innerHTML='<option value="">All values</option>';
  if(!column)return;
  try{
   const data=await api('/values',{site,sheet,column,search:el('value-search').value});
   if(req!==valueRequest||site!==pid()||sheet!==category)return;
   el('value-filter').innerHTML='<option value="">All values</option>'+data.values.map(v=>'<option value="'+esc(JSON.stringify(v.value))+'">'+esc(v.value||'(blank)')+' ('+v.count+')</option>').join('');
   const f=columnFilters[column];if(f&&typeof f==='object'){
    const key=JSON.stringify(f.equals);if(!Array.from(el('value-filter').options).some(o=>o.value===key))el('value-filter').add(new Option(f.equals||'(blank)',key));
    el('value-filter').value=key;
   }
   el('value-filter').disabled=false;el('value-filter').title=data.total>data.values.length?'Showing 200 values. Search to narrow the list.':'Exact value filter';
  }catch(error){if(req===valueRequest)el('message').textContent=error.message;}
 }
 el('value-column').onchange=()=>{clearTimeout(valueTimer);el('value-search').value='';loadFilterValues();};
 el('value-search').oninput=()=>{clearTimeout(valueTimer);++valueRequest;el('value-filter').disabled=true;valueTimer=setTimeout(loadFilterValues,250);};
 el('value-filter').onchange=()=>{
  const column=el('value-column').value;if(!column)return;
  if(el('value-filter').value==='')delete columnFilters[column];else columnFilters[column]={equals:JSON.parse(el('value-filter').value)};
  clearTimeout(searchTimer);offset=0;el('grid-head').innerHTML='';list();
 };
 async function openChoices(cell){
  if(!cell||pasting||el('results').getAttribute('aria-busy')==='true'||loadedView!==viewKey()||!await finishEdit())return;
  const row=rows[Number(cell.dataset.row)],column=columns[Number(cell.dataset.col)];
  if(!writable.includes(row.import_id)||['Project','Borehole','Borehole Version'].includes(column)){el('message').textContent='This cell is read-only.';return;}
  choiceTarget={row,column,sheet:category,site:pid(),cell};el('choice-title').textContent='Choose '+column+' · row '+row.source_row;
  el('choice-search').value='';el('choice-dialog').showModal();el('choice-search').focus();await loadChoices();
 }
 async function loadChoices(){
  const req=++choiceRequest,target=choiceTarget;if(!target)return;
  el('choice-save').disabled=true;el('choice-values').innerHTML='';el('choice-message').textContent='Loading values…';
  try{
   const data=await api('/values',{site:target.site,sheet:target.sheet,column:target.column,search:el('choice-search').value});
   if(req!==choiceRequest||target!==choiceTarget)return;
   choiceValues=data.values;el('choice-values').innerHTML=data.values.map((v,i)=>'<option value="'+i+'">'+esc(v.value||'(blank)')+' ('+v.count+')</option>').join('');el('choice-values').selectedIndex=-1;
   el('choice-message').textContent=data.total>data.values.length?'Showing 200 of '+data.total+' values. Search to narrow the list.':data.total+' existing values. Select one to use it.';
  }catch(error){if(req===choiceRequest)el('choice-message').textContent=error.message;}
 }
 el('choice-search').oninput=()=>{clearTimeout(choiceTimer);++choiceRequest;el('choice-values').innerHTML='';el('choice-save').disabled=true;choiceTimer=setTimeout(loadChoices,250);};
 el('choice-values').onchange=()=>{el('choice-save').disabled=el('choice-values').selectedIndex<0;};
 el('choice-close').onclick=()=>el('choice-dialog').close();
 el('choice-dialog').addEventListener('cancel',e=>{if(el('choice-close').disabled)e.preventDefault();});
 el('choice-dialog').addEventListener('close',()=>{clearTimeout(choiceTimer);++choiceRequest;const cell=choiceTarget?.cell;choiceTarget=null;if(cell?.isConnected)cell.focus();});
 el('choice-save').onclick=async()=>{
  const target=choiceTarget,index=el('choice-values').selectedIndex;if(!target||index<0)return;
  const choice=choiceValues[index];el('choice-save').disabled=true;el('choice-values').disabled=true;el('choice-search').disabled=true;el('choice-close').disabled=true;
  try{
   await api('/cell',{}, {method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({import_id:target.row.import_id,sheet:target.sheet,source_row:target.row.source_row,column:target.column,value:choice.value,expected_revision:target.row.revisions[target.column]||0})});
   el('choice-dialog').close();await list();el('message').textContent='Saved '+target.column+' · row '+target.row.source_row;
  }catch(error){el('choice-message').textContent=error.message;el('choice-save').disabled=false;}
  finally{el('choice-values').disabled=false;el('choice-search').disabled=false;el('choice-close').disabled=false;}
 };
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
  if(pasting)return;
  if(!await finishEdit())return;
  const req=++listRequest,view=viewKey();el('message').textContent='Loading '+category+'…';el('results').setAttribute('aria-busy','true');
  el('prev').disabled=true;el('next').disabled=true;
  el('clear').hidden=!el('search').value&&!Object.values(columnFilters).some(Boolean);
  try{const data=await api('/grid',{site:p,sheet:category,search:el('search').value,filters:JSON.stringify(columnFilters),sort:sortColumn,direction:sortDirection,offset,limit:100});if(!valid(g,p)||req!==listRequest)return;
   loadedView=view;rows=data.rows;total=data.total;writable=data.writable_imports||[];renderTabs(data.counts);renderColumns(data.columns);
   el('message').textContent=total.toLocaleString()+' rows · Double-click to edit · Ctrl+R: choose value · Ctrl+V: paste Excel range';el('message').classList.remove('tracking-error');
   el('empty').hidden=true;el('results').hidden=false;
   el('rows').innerHTML=rows.map((r,i)=>'<tr><th class="bl-row-number" scope="row">'+r.source_row+'</th>'+columns.map((c,j)=>'<td tabindex="0" data-row="'+i+'" data-col="'+j+'" class="'+(r.revisions[c]?'bl-edited':'')+'" title="'+esc(r.fields[c]??'')+'">'+esc(r.fields[c]??'')+'</td>').join('')+'</tr>').join('')||'<tr><td colspan="'+(columns.length+1)+'">No matching rows.</td></tr>';
   el('grid-head').querySelectorAll('[data-sort]').forEach(b=>{const selected=columns[Number(b.dataset.sort)]===sortColumn;b.parentElement.setAttribute('aria-sort',selected?(sortDirection==='asc'?'ascending':'descending'):'none');b.querySelector('span').textContent=selected?(sortDirection==='asc'?'↑':'↓'):'↕';});
   el('prev').disabled=offset===0;el('next').disabled=offset+rows.length>=total;el('page').textContent=total?(offset+1)+'–'+(offset+rows.length)+' of '+total.toLocaleString():'0 rows';
  }catch(e){if(valid(g,p)&&req===listRequest){el('message').textContent=e.message;el('message').classList.add('tracking-error');}}
  finally{if(valid(g,p)&&req===listRequest)el('results').removeAttribute('aria-busy');}
 }
 window.loadBoreholeLibrary=async()=>{
  if(pasting)return;
  if(!await finishEdit())return;const g=++generation;clearTimeout(timer);clearTimeout(searchTimer);job=null;rows=[];active=null;offset=0;renderTabs();
  el('results').hidden=true;el('empty').hidden=true;el('rows').innerHTML='';el('history').innerHTML='';el('preview').innerHTML='';el('publish').hidden=true;el('import-message').textContent='';el('file').value='';
  el('prev').disabled=true;el('next').disabled=true;updateScope();
  if(!el('collar-view')?.hidden&&window.loadMasterCollars){await window.loadMasterCollars();return;}
  await list(g,pid());
 };
 window.showBoreholeDatasets=async(options={})=>{
  if(!await finishEdit())return;
  el('collar-view').hidden=true;el('dataset-view').hidden=false;el('show-collars').setAttribute('aria-pressed','false');el('show-datasets').setAttribute('aria-pressed','true');
  if(options.hole){category='Borehole Header';el('site').value=options.site||'unassigned';el('search').value='';columnFilters={'Borehole':{equals:options.hole}};sortColumn='';columns=[];el('grid-head').innerHTML='';}
  offset=0;updateScope();await list();
 };
 if(el('show-datasets'))el('show-datasets').onclick=()=>window.showBoreholeDatasets();
 if(el('show-collars'))el('show-collars').onclick=async()=>{
  if(!await finishEdit())return;
  el('collar-view').hidden=false;el('dataset-view').hidden=true;el('show-collars').setAttribute('aria-pressed','true');el('show-datasets').setAttribute('aria-pressed','false');
  if(window.loadMasterCollars)await window.loadMasterCollars();
 };
 window.loadDataImports=async()=>{updateScope();if(!busy){el('import-site').value=pid();await history(generation,pid()).catch(e=>el('import-message').textContent=e.message);}};
 el('manage').onclick=()=>drawerNav(document.querySelector('#drawer [data-page="data-imports"]'));
 document.getElementById('di-refresh').onclick=()=>window.loadDataImports();
 el('import-site').onchange=()=>{if(busy)return;clearTimeout(timer);generation++;job=null;el('preview').innerHTML='';el('publish').hidden=true;el('site').value=el('import-site').value;window.loadDataImports();};
 el('export').onclick=async()=>{
  if(pasting||el('export').disabled)return;
  const button=el('export'),feedback=el('export-feedback'),status=el('export-status'),elapsed=el('export-elapsed'),started=Date.now();
  button.disabled=true;button.setAttribute('aria-busy','true');button.textContent='Exporting…';feedback.hidden=false;feedback.classList.remove('tracking-error');
  status.textContent='Preparing all tabs for export. Please wait…';elapsed.textContent='0s';
  const clock=setInterval(()=>{elapsed.textContent=Math.floor((Date.now()-started)/1000)+'s';},1000);
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),600000);
  try{
   if(!await finishEdit())throw Error('Export not started. Save or cancel the current cell edit, then retry.');
   const site=pid();status.textContent='Building your Excel workbook with all tabs. This may take a few minutes…';
   const response=await fetch(API+'/borehole-library/export-workbook?'+new URLSearchParams({site}),{cache:'no-store',signal:controller.signal});
   if(!response.ok){const error=await response.json();throw Error(error.detail||'Export failed.');}
   status.textContent='Workbook prepared. Downloading…';
   const blob=await response.blob(),header=response.headers.get('Content-Disposition')||'',match=header.match(/filename\*=UTF-8''([^;]+)/i);
   const filename=match?decodeURIComponent(match[1]):'Borehole Library.xlsx';
   const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
   status.textContent='Download started: '+filename;el('message').textContent='Exported all tabs · original 1Point workbook format.';el('message').classList.remove('tracking-error');
  }catch(error){const message=error.name==='AbortError'?'Export took too long. Please retry.':error.message;status.textContent=message;feedback.classList.add('tracking-error');el('message').textContent=message;el('message').classList.add('tracking-error');}
  finally{clearTimeout(timeout);clearInterval(clock);button.disabled=false;button.removeAttribute('aria-busy');button.textContent='Export 1Point workbook';elapsed.textContent='';}
 };
 el('clear').onclick=()=>{columnFilters={};el('grid-head').innerHTML='';el('value-column').value='';el('value-search').value='';el('search').value='';offset=0;list();};
 el('upload').onclick=async()=>{
  if(busy)return;const file=el('file').files[0],p=pid(),g=generation,site=el('import-site').value;
  if(!site||!file){el('import-message').textContent='Choose a site and an .xlsx workbook or CSV ZIP.';return;}
  if(!/\.(xlsx|zip)$/i.test(file.name)||file.size>60*1024*1024){el('import-message').textContent='Choose an .xlsx workbook or CSV ZIP smaller than 60 MB.';return;}
  setBusy(true);el('publish').hidden=true;el('import-message').textContent='Uploading workbook…';
  try{const body=new FormData();body.append('site',site);body.append('file',file);const value=await api('/imports',{}, {method:'POST',body});if(!valid(g,p))return;preview(value);await poll(value.id,g,p);}
  catch(e){if(valid(g,p))el('import-message').textContent=e.message;}finally{setBusy(false);}
 };
 el('publish').onclick=async()=>{
  if(busy||!job)return;const g=generation,p=pid(),id=job.id;setBusy(true);
  try{const result=await api('/imports/'+id+'/publish',{site:p},{method:'POST'});if(!valid(g,p))return;preview(result);offset=0;await Promise.all([!el('collar-view')?.hidden&&window.loadMasterCollars?window.loadMasterCollars():list(g,p),history(g,p)]);}
  catch(e){if(valid(g,p))el('import-message').textContent=e.message;}finally{setBusy(false);}
 };
 el('sheet-tabs').onclick=async e=>{const b=e.target.closest('[data-sheet]');if(!b||!await finishEdit())return;clearTimeout(searchTimer);category=b.dataset.sheet;columnFilters={};sortColumn='';columns=[];offset=0;el('grid-head').innerHTML='';await list();};
 el('grid-head').onclick=e=>{const b=e.target.closest('[data-sort]');if(!b)return;const c=columns[Number(b.dataset.sort)];sortDirection=sortColumn===c&&sortDirection==='asc'?'desc':'asc';sortColumn=c;offset=0;list();};
 el('grid-head').oninput=e=>{if(!e.target.matches('[data-filter]'))return;columnFilters[columns[Number(e.target.dataset.filter)]]=e.target.value;clearTimeout(searchTimer);searchTimer=setTimeout(()=>{offset=0;list();},300);};
 async function beginEdit(cell){
  if(pasting||!cell||!await finishEdit())return;
  const row=rows[Number(cell.dataset.row)],column=columns[Number(cell.dataset.col)];
  if(!writable.includes(row.import_id)){el('message').textContent='You have read-only access to this library.';return;}
  if(['Project','Borehole','Borehole Version'].includes(column)){el('message').textContent='Identity columns are read-only to preserve borehole links.';return;}
  const input=document.createElement('input');input.value=row.fields[column]??'';input.setAttribute('aria-label','Edit '+column+' row '+row.source_row);
  if(/date/i.test(column)){input.placeholder='dd/mm/yyyy';input.title='Day/month/year, for example 02/12/2026';}
  editState={cell,input,row,column,before:row.fields[column]};cell.textContent='';cell.appendChild(input);input.focus();input.select();
  input.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();finishEdit(true);}if(e.key==='Enter'){e.preventDefault();finishEdit();}};
  input.onblur=()=>{if(editState?.input===input)finishEdit();};
 }
 el('rows').ondblclick=e=>beginEdit(e.target.closest('td[data-col]'));
 // Excel clipboard text is TSV, with quoted tabs/newlines and doubled quotes.
 function clipboardRows(raw){
  if(raw.length>1000000)throw Error('Copy a smaller range (maximum 2,000 cells).');
  const out=[];let row=[],value='',quoted=false,closed=false;
  const field=()=>{row.push(value);value='';closed=false;};
  for(let i=0;i<raw.length;i++){
   const c=raw[i];
   if(quoted){if(c==='"'){if(raw[i+1]==='"'){value+='"';i++;}else{quoted=false;closed=true;}}else value+=c;continue;}
   if(c==='"'&&value===''&&!closed){quoted=true;continue;}
   if(c==='\t'){field();continue;}
   if(c==='\r'||c==='\n'){field();out.push(row);row=[];if(c==='\r'&&raw[i+1]==='\n')i++;continue;}
   if(closed)throw Error('Clipboard contains an invalid quoted cell. Copy the Excel range again.');
   value+=c;
  }
  if(quoted)throw Error('Clipboard contains an unfinished quoted cell. Copy the Excel range again.');
  if(value!==''||row.length||closed||!out.length){field();out.push(row);}
  if(out.some(r=>r.length!==out[0].length))throw Error('Copy a rectangular range from Excel. Nothing pasted.');
  if(out.length*out[0].length>2000)throw Error('Paste up to 2,000 cells at a time. Nothing pasted.');
  return out;
 }
 async function pasteRange(cell,raw){
  if(pasting)return;
  const page=document.getElementById('page-borehole-library');
  try{
   if(el('results').getAttribute('aria-busy')==='true'||loadedView!==viewKey())throw Error('Wait for the worksheet to finish loading, then paste again.');
   const values=clipboardRows(raw),r0=Number(cell.dataset.row),c0=Number(cell.dataset.col),width=values[0].length;
   if(c0+width>columns.length)throw Error('The copied range extends past the last column. Nothing pasted.');
   if(offset+r0+values.length>total)throw Error('The copied range extends past the last matching row. Nothing pasted.');
   const targetColumns=columns.slice(c0,c0+width);
   if(targetColumns.some(c=>['Project','Borehole','Borehole Version'].includes(c)))throw Error('The range includes read-only identity columns. Copy only editable columns. Nothing pasted.');
   // Replace an open editor with the range, without separately saving a partial paste.
   if(editState&&!await finishEdit(true))return;
   clearTimeout(searchTimer);pasting=true;page.inert=true;el('message').textContent='Checking pasted range…';
   const targets=rows.slice(r0,r0+values.length);
   // Continue beyond the visible page in the same filtered and sorted order.
   for(let fetched=targets.length;fetched<values.length;){
    const data=await api('/grid',{site:pid(),sheet:category,search:el('search').value,filters:JSON.stringify(columnFilters),sort:sortColumn,direction:sortDirection,offset:offset+r0+fetched,limit:Math.min(200,values.length-fetched)});
    if(JSON.stringify(data.columns)!==JSON.stringify(columns)||!data.rows.length)throw Error('The worksheet changed. Refresh before pasting. Nothing pasted.');
    targets.push(...data.rows);fetched+=data.rows.length;
    for(const r of data.rows)if(!data.writable_imports.includes(r.import_id))throw Error('You have read-only access to part of this range. Nothing pasted.');
   }
   const cells=[];
   targets.forEach((r,i)=>{
    if(i<rows.length-r0&&!writable.includes(r.import_id))throw Error('You have read-only access to this library. Nothing pasted.');
    targetColumns.forEach((column,j)=>cells.push({import_id:r.import_id,sheet:category,source_row:r.source_row,column,value:values[i][j],expected_revision:r.revisions[column]||0}));
   });
   el('message').textContent='Saving '+cells.length.toLocaleString()+' pasted cells…';
   const result=await api('/cells',{}, {method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({cells})});
   // Refresh because changing a filtered/sorted column may move rows.
   pasting=false;await list();
   el('message').textContent='Pasted '+result.saved.toLocaleString()+' cells ('+values.length+' rows × '+width+' columns).';el('message').classList.remove('tracking-error');
  }catch(error){el('message').textContent=error.message;el('message').classList.add('tracking-error');}
  finally{pasting=false;page.inert=false;}
 }
 el('rows').onpaste=e=>{
  const cell=e.target.closest('td[data-col]');if(!cell||!e.clipboardData)return;
  const raw=e.clipboardData.getData('text/plain');
  if(e.target.matches('input')&&!/[\t\r\n]/.test(raw))return;
  e.preventDefault();pasteRange(cell,raw);
 };
 el('rows').onkeydown=e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='r'&&!e.shiftKey&&!e.altKey){e.preventDefault();e.stopPropagation();openChoices(e.target.closest('td[data-col]'));return;}if(e.key==='F2'&&e.target.matches('td[data-col]')){e.preventDefault();beginEdit(e.target);}};
 el('history').onclick=e=>{const b=e.target.closest('[data-job]');if(b){el('import-panel').open=true;poll(b.dataset.job,generation,pid());}};
 el('prev').onclick=()=>{offset=Math.max(0,offset-100);list();};el('next').onclick=()=>{offset+=100;list();};
 el('site').onchange=()=>{clearTimeout(searchTimer);columnFilters={};sortColumn='';columns=[];el('grid-head').innerHTML='';offset=0;updateScope();list();};
 el('search').oninput=()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>{offset=0;list();},250);};el('refresh').onclick=loadBoreholeLibrary;
 const previous=triggerPageLoad;triggerPageLoad=function(page){previous(page);if(page==='borehole-library')loadBoreholeLibrary();if(page==='data-imports')window.loadDataImports();};
})();
