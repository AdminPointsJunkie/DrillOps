(function(){
 'use strict';
 if(!document.getElementById('page-borehole-library'))return;
 const el=id=>document.getElementById('bl-'+id),pid=()=>Number(activeWorkspaceProject()?.id)||0;
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const text=v=>v===null||v===undefined||v===''?'—':String(v);
 const sheets=['Borehole Header','Casing','Cementing','Drilling','Geologists','Lithology','Point Loads','Sample Dispatch','RMU & Defects'];
 let generation=0,listRequest=0,detailRequest=0,offset=0,total=0,rows=[],active=null,job=null,timer=null,busy=false,searchTimer=null;
 let hole=null,category='Borehole Header',detailOffset=0,detailTotal=0;
 async function api(path,params={},options={}){
  const response=await fetch(API+'/borehole-library'+path+'?'+new URLSearchParams(params),{cache:'no-store',...options});
  const data=await response.json();
  if(!response.ok)throw Error(typeof data.detail==='string'?data.detail:'The request could not be completed. Please retry.');
  return data;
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
  try{const next=await api('/imports/'+id,{project_id:p});if(!valid(g,p))return;preview(next);if(next.status==='processing'&&!next.interrupted)timer=setTimeout(()=>poll(id,g,p),2500);else await history(g,p);}
  catch(e){if(valid(g,p))el('import-message').textContent=e.message+' Use Refresh to check the import again.';}
 }
 async function history(g,p){
  const values=await api('/imports',{project_id:p});if(!valid(g,p))return;
  el('history').innerHTML=values.map(v=>'<article><strong>'+esc(v.filename)+'</strong><small>'+esc(v.status)+(v.active?' · Current library':'')+' · '+new Date(v.created_at).toLocaleString('en-AU',{timeZone:'Australia/Brisbane'})+'</small><button class="btn-secondary" data-job="'+esc(v.id)+'">View import</button></article>').join('')||'No imports yet.';
  if(!job&&values[0]?.status==='processing'){el('import-panel').open=true;poll(values[0].id,g,p);}
 }
 async function list(g=generation,p=pid()){
  const req=++listRequest;el('message').textContent='Loading boreholes…';
  try{const data=await api('/holes',{project_id:p,site:el('site').value,search:el('search').value,offset});if(!valid(g,p)||req!==listRequest)return;
   rows=data.rows;active=data.import_info;total=data.total;
   el('message').textContent=active?'Source: '+active.filename+' · '+total.toLocaleString()+' matching borehole versions':'No published borehole library for this campaign. Import a workbook to begin.';
   const summary=active?.summary||{};
   el('kpis').innerHTML=[['Borehole versions',summary.boreholes||0],['Source rows',summary.records||0],['Missing headers',summary.missing_headers||0]].map(([label,n])=>'<div><span>'+label+'</span><strong>'+Number(n).toLocaleString()+'</strong></div>').join('');
   el('rows').innerHTML=rows.map((r,i)=>'<tr><td>'+esc(r.borehole)+'</td><td>'+esc(r.version)+'</td><td>'+esc(r.site_name||'Unassigned')+'</td><td>'+esc(r.source_project)+'</td><td>'+esc(text(r.fields.BoreholeType))+'</td><td>'+esc(text(r.fields.TotalDepth))+'</td><td>'+esc([r.fields.GeodeticDatum,r.fields.UtmZone].filter(v=>v!==undefined).join(' / ')||'—')+'</td><td>'+(r.source_row?'Available':'Missing header')+'</td><td><button class="btn-secondary" data-hole="'+i+'">Open</button></td></tr>').join('');
   el('prev').disabled=offset===0;el('next').disabled=offset+rows.length>=total;el('page').textContent=total?(offset+1)+'–'+(offset+rows.length)+' of '+total:'0 boreholes';
  }catch(e){if(valid(g,p)&&req===listRequest)el('message').textContent=e.message;}
 }
 window.loadBoreholeLibrary=async()=>{
  const g=++generation,p=pid();clearTimeout(timer);job=null;rows=[];active=null;hole=null;offset=0;
  if(el('dialog').open)el('dialog').close();el('rows').innerHTML='';el('kpis').innerHTML='';el('history').innerHTML='';el('preview').innerHTML='';el('publish').hidden=true;el('import-message').textContent='';el('file').value='';
  el('scope').textContent=[activeProjectName,activeProgram,activeWorkspaceProject()?.year].filter(Boolean).join(' · ');
  if(!p){el('message').textContent='Select a campaign to open its borehole library.';return;}
  try{await Promise.all([list(g,p),history(g,p)]);}catch(e){if(valid(g,p))el('message').textContent=e.message;}
 };
 el('upload').onclick=async()=>{
  if(busy)return;const file=el('file').files[0],p=pid(),g=generation;
  if(!p||!file){el('import-message').textContent='Select a campaign and an .xlsx workbook.';return;}
  if(!/\.xlsx$/i.test(file.name)||file.size>60*1024*1024){el('import-message').textContent='Choose an .xlsx workbook smaller than 60 MB.';return;}
  setBusy(true);el('publish').hidden=true;el('import-message').textContent='Uploading workbook…';
  try{const body=new FormData();body.append('project_id',p);body.append('file',file);const value=await api('/imports',{}, {method:'POST',body});if(!valid(g,p))return;preview(value);await poll(value.id,g,p);}
  catch(e){if(valid(g,p))el('import-message').textContent=e.message;}finally{setBusy(false);}
 };
 el('publish').onclick=async()=>{
  if(busy||!job)return;const g=generation,p=pid(),id=job.id;setBusy(true);
  try{const result=await api('/imports/'+id+'/publish',{project_id:p},{method:'POST'});if(!valid(g,p))return;preview(result);offset=0;await Promise.all([list(g,p),history(g,p)]);}
  catch(e){if(valid(g,p))el('import-message').textContent=e.message;}finally{setBusy(false);}
 };
 async function details(){
  if(!hole)return;const g=generation,p=pid(),req=++detailRequest,current=hole;
  el('detail-message').textContent='Loading '+category+'…';el('detail-rows').innerHTML='';el('header-fields').innerHTML='';el('detail-prev').disabled=true;el('detail-next').disabled=true;
  try{const data=await api('/details',{project_id:p,import_id:current.import_id,source_project:current.source_project,borehole:current.borehole,version:current.version,sheet:category,offset:detailOffset});if(!valid(g,p)||req!==detailRequest)return;
   detailTotal=data.total;el('title').textContent=current.borehole+' · Version '+current.version;
   el('source').textContent=current.source_project+' · '+(active?.filename||'');
   el('hole-note').textContent=data.header.source_row?'Coordinates use the source datum and zone shown in the header.':'Missing source header. Detail records are retained; collar coordinates have not been inferred.';
   el('tabs').innerHTML=sheets.map(s=>'<button data-sheet="'+esc(s)+'" aria-pressed="'+(category===s)+'">'+esc(s)+' ('+(data.counts[s]||0)+')</button>').join('');
   el('header-fields').hidden=category!=='Borehole Header';el('detail-table').hidden=category==='Borehole Header';
   if(category==='Borehole Header')el('header-fields').innerHTML=data.columns.map(c=>'<dt>'+esc(c)+'</dt><dd>'+esc(text(data.header.fields[c]))+'</dd>').join('');
   else {el('detail-head').innerHTML='<tr><th>Source row</th>'+data.columns.map(c=>'<th>'+esc(c)+'</th>').join('')+'</tr>';el('detail-rows').innerHTML=data.rows.map(r=>'<tr><td>'+r.source_row+'</td>'+data.columns.map(c=>'<td>'+esc(text(r.fields[c]))+'</td>').join('')+'</tr>').join('');}
   el('detail-message').textContent=detailTotal?detailTotal.toLocaleString()+' records':'No source records for this category.';
   el('detail-prev').disabled=detailOffset===0;el('detail-next').disabled=detailOffset+data.rows.length>=detailTotal;
   el('detail-page').textContent=detailTotal?(detailOffset+1)+'–'+(detailOffset+data.rows.length)+' of '+detailTotal:'';
  }catch(e){if(valid(g,p)&&req===detailRequest)el('detail-message').textContent=e.message;}
 }
 el('rows').onclick=e=>{const b=e.target.closest('[data-hole]');if(!b)return;hole=rows[Number(b.dataset.hole)];category='Borehole Header';detailOffset=0;el('tabs').innerHTML='';el('dialog').showModal();details();};
 el('tabs').onclick=e=>{const b=e.target.closest('[data-sheet]');if(b){category=b.dataset.sheet;detailOffset=0;details();}};
 el('history').onclick=e=>{const b=e.target.closest('[data-job]');if(b){el('import-panel').open=true;poll(b.dataset.job,generation,pid());}};
 el('close').onclick=()=>{detailRequest++;el('dialog').close();};
 el('detail-prev').onclick=()=>{detailOffset=Math.max(0,detailOffset-100);details();};el('detail-next').onclick=()=>{detailOffset+=100;details();};
 el('prev').onclick=()=>{offset=Math.max(0,offset-50);list();};el('next').onclick=()=>{offset+=50;list();};
 el('site').onchange=()=>{clearTimeout(searchTimer);offset=0;if(pid())list();};
 el('search').oninput=()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>{offset=0;if(pid())list();},250);};el('refresh').onclick=loadBoreholeLibrary;
 const previous=triggerPageLoad;triggerPageLoad=function(page){previous(page);if(page==='borehole-library')loadBoreholeLibrary();};
})();
