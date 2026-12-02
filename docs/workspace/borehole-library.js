(function(){
 'use strict';
 if(!document.getElementById('page-borehole-library'))return;
 const el=id=>document.getElementById('bl-'+id),pid=()=>el('site').value;
 let headerData=null;
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const text=v=>v===null||v===undefined||v===''?'—':String(v);
 const sheets=['Borehole Header','Casing','Cementing','Drilling','Geologists','Lithology','Point Loads','Sample Dispatch','RMU & Defects'];
 let generation=0,listRequest=0,detailRequest=0,offset=0,total=0,rows=[],active=null,job=null,timer=null,busy=false,searchTimer=null;
 let hole=null,category='Borehole Header',detailOffset=0,detailTotal=0;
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
 async function list(g=generation,p=pid()){
  const req=++listRequest;el('message').textContent='Loading boreholes…';el('results').setAttribute('aria-busy','true');
  el('prev').disabled=true;el('next').disabled=true;
  el('clear').hidden=!el('site').value&&!el('search').value;
  try{const data=await api('/holes',{site:el('site').value,search:el('search').value,offset});if(!valid(g,p)||req!==listRequest)return;
   rows=data.rows;active=data.import_info;total=data.total;
   el('message').textContent=active?total.toLocaleString()+' borehole versions · '+active.filename:'No published workbook for this site.';
   el('message').classList.remove('tracking-error');
   if(!active){empty('No published library','Use Imports to upload and publish a workbook for this site.');return;}
   if(!rows.length){empty('No matching boreholes','Try another site or hole ID, or clear the filters.');return;}
   el('empty').hidden=true;el('results').hidden=false;
   el('rows').innerHTML=rows.map((r,i)=>'<tr><td><button class="bl-hole-link" data-hole="'+i+'">'+esc(r.borehole)+'</button><small>Version '+esc(r.version)+' · '+esc(r.source_project)+'</small></td><td>'+esc(r.site_name||'Unassigned')+'</td><td>'+esc(text(r.fields.BoreholeType))+'</td><td>'+esc(text(r.fields.TotalDepth))+'</td><td>'+(r.source_row?'Available':'Missing header')+'</td><td><button class="btn-secondary" data-hole="'+i+'" aria-label="Open '+esc(r.borehole)+'">Open</button></td></tr>').join('');
   el('prev').disabled=offset===0;el('next').disabled=offset+rows.length>=total;el('page').textContent=(offset+1)+'–'+(offset+rows.length)+' of '+total.toLocaleString();
  }catch(e){if(valid(g,p)&&req===listRequest){el('message').textContent=e.message;el('message').classList.add('tracking-error');empty('Could not load boreholes','Use Refresh to try again.');}}
  finally{if(valid(g,p)&&req===listRequest)el('results').removeAttribute('aria-busy');}
 }
 window.loadBoreholeLibrary=async()=>{
  const g=++generation;clearTimeout(timer);clearTimeout(searchTimer);job=null;rows=[];active=null;hole=null;offset=0;
  if(el('dialog').open)el('dialog').close();if(el('import-dialog').open)el('import-dialog').close();
  el('results').hidden=true;el('empty').hidden=true;el('rows').innerHTML='';el('history').innerHTML='';el('preview').innerHTML='';el('publish').hidden=true;el('import-message').textContent='';el('file').value='';
  el('prev').disabled=true;el('next').disabled=true;updateScope();await list(g,pid());
 };
 el('manage').onclick=()=>{updateScope();el('import-site').value=pid();el('import-dialog').showModal();history(generation,pid()).catch(e=>el('import-message').textContent=e.message);};
 el('import-close').onclick=()=>el('import-dialog').close();
 el('clear').onclick=()=>{el('site').value='';el('search').value='';offset=0;updateScope();list();};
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
 function renderHeader(){if(!headerData)return;el('header-fields').innerHTML=headerData.columns.filter(c=>el('show-empty').checked||![undefined,null,''].includes(headerData.header.fields[c])).map(c=>'<dt>'+esc(c)+'</dt><dd>'+esc(text(headerData.header.fields[c]))+'</dd>').join('');}
 el('show-empty').onchange=renderHeader;
 async function details(){
  if(!hole)return;const g=generation,p=pid(),req=++detailRequest,current=hole;
  el('detail-message').textContent='Loading '+category+'…';el('detail-rows').innerHTML='';el('header-fields').innerHTML='';el('detail-prev').disabled=true;el('detail-next').disabled=true;
  try{const data=await api('/details',{import_id:current.import_id,source_project:current.source_project,borehole:current.borehole,version:current.version,sheet:category,offset:detailOffset});if(!valid(g,p)||req!==detailRequest)return;
   detailTotal=data.total;el('title').textContent=current.borehole+' · Version '+current.version;
   el('source').textContent=[data.site_name,current.source_project,data.filename].filter(Boolean).join(' · ');
   el('hole-note').textContent=data.header.source_row?'Coordinates use the source datum and zone shown in the header.':'Missing source header. Detail records are retained; collar coordinates have not been inferred.';
   el('tabs').innerHTML=sheets.map(s=>'<button data-sheet="'+esc(s)+'" aria-pressed="'+(category===s)+'">'+esc(s)+' ('+(data.counts[s]||0)+')</button>').join('');
   el('header-fields').hidden=category!=='Borehole Header';el('detail-table').hidden=category==='Borehole Header';
   el('empty-toggle').hidden=category!=='Borehole Header';headerData=data;
   if(category==='Borehole Header')renderHeader();
   else {el('detail-head').innerHTML='<tr><th>Source row</th>'+data.columns.map(c=>'<th>'+esc(c)+'</th>').join('')+'</tr>';el('detail-rows').innerHTML=data.rows.map(r=>'<tr><td>'+r.source_row+'</td>'+data.columns.map(c=>'<td>'+esc(text(r.fields[c]))+'</td>').join('')+'</tr>').join('');}
   el('detail-message').textContent=detailTotal?detailTotal.toLocaleString()+(detailTotal===1?' record':' records'):'No source records for this category.';
   el('detail-prev').disabled=detailOffset===0;el('detail-next').disabled=detailOffset+data.rows.length>=detailTotal;
   el('detail-page').textContent=detailTotal?(detailOffset+1)+'–'+(detailOffset+data.rows.length)+' of '+detailTotal:'';
  }catch(e){if(valid(g,p)&&req===detailRequest)el('detail-message').textContent=e.message;}
 }
 el('rows').onclick=e=>{const b=e.target.closest('[data-hole]');if(!b)return;hole=rows[Number(b.dataset.hole)];category='Borehole Header';detailOffset=0;el('show-empty').checked=false;el('title').textContent=hole.borehole;el('tabs').innerHTML='';el('dialog').showModal();details();};
 el('tabs').onclick=e=>{const b=e.target.closest('[data-sheet]');if(b){category=b.dataset.sheet;detailOffset=0;details();}};
 el('history').onclick=e=>{const b=e.target.closest('[data-job]');if(b){el('import-panel').open=true;poll(b.dataset.job,generation,pid());}};
 el('close').onclick=()=>{detailRequest++;el('dialog').close();};
 el('detail-prev').onclick=()=>{detailOffset=Math.max(0,detailOffset-100);details();};el('detail-next').onclick=()=>{detailOffset+=100;details();};
 el('prev').onclick=()=>{offset=Math.max(0,offset-50);list();};el('next').onclick=()=>{offset+=50;list();};
 el('site').onchange=()=>{clearTimeout(searchTimer);offset=0;updateScope();list();};
 el('search').oninput=()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>{offset=0;list();},250);};el('refresh').onclick=loadBoreholeLibrary;
 const previous=triggerPageLoad;triggerPageLoad=function(page){previous(page);if(page==='borehole-library')loadBoreholeLibrary();};
})();
