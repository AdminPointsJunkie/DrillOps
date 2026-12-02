(function(){
 'use strict';
 if(!document.getElementById('page-borehole-qaqc'))return;
 const el=id=>document.getElementById('bq-'+id),pid=()=>Number(el('library').value)||0;
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const n=v=>Number(v||0).toLocaleString('en-AU');
 let generation=0,requestId=0,offset=0,report=null,snapshot=null,busy=false,searchTimer;
 function filters(){return Object.fromEntries(['severity','rule','sheet','search'].map(k=>[k,el(k).value.trim()]));}
 function current(g,p){return g===generation&&p===pid();}
 function controls(loading){busy=loading;el('run').disabled=loading;el('run').textContent=loading?'Running QA/QC…':'Run / refresh report';el('message').setAttribute('aria-busy',String(loading));el('print').disabled=loading||!report;el('export').disabled=loading||!report;el('prev').disabled=loading||!report||offset===0;el('next').disabled=loading||!report||offset+report.findings.length>=report.total;}
 async function requestJson(url,timeout=120000){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeout);
  try{const response=await fetch(url,{cache:'no-store',signal:controller.signal});
   let data;try{data=await response.json();}catch(_){throw Error('The server returned an unreadable response ('+response.status+'). Please retry.');}
   if(!response.ok)throw Error(typeof data.detail==='string'?data.detail:'QA/QC request failed ('+response.status+'). Please retry.');return data;
  }catch(e){if(e.name==='AbortError')throw Error('The report timed out. Click Run / refresh to retry; the server may still be finishing the first audit.');throw e;}
  finally{clearTimeout(timer);}
 }
 async function fetchReport(p,params){
  return requestJson(API+'/borehole-library/qaqc/report?'+new URLSearchParams({project_id:p,...params}));
 }
 const evidence=f=>Object.entries(f.evidence).map(([k,v])=>esc(k)+': '+esc(Array.isArray(v)?v.join(', '):v===null?'Not supplied':v)).join('<br>');
 function findingRows(rows){return rows.map(f=>'<tr><td><span class="bq-badge bq-'+(f.severity==='Error'?'error':'review')+'">'+esc(f.severity)+'</span></td><td><strong>'+esc(f.borehole)+'</strong><small>Version '+esc(f.version)+' · '+esc(f.source_project)+'</small></td><td>'+esc(f.sheet)+'<small>'+(f.source_row?'Row '+f.source_row:'No source header row')+(f.related_row?' · Related row '+f.related_row:'')+'</small></td><td><strong>'+esc(f.title)+'</strong><div class="bq-evidence">'+evidence(f)+'</div></td><td>'+esc(f.action)+'</td></tr>').join('');}
 function populate(id,items,label){const old=el(id).value;el(id).innerHTML='<option value="">'+label+'</option>'+items.map(([v,t])=>'<option value="'+esc(v)+'">'+esc(t)+'</option>').join('');el(id).value=old;}
 function coverageRows(data){return data.coverage.map(c=>'<tr><td>'+esc(c.sheet)+'</td><td>'+(c.supplied?(c.source_rows?'Rows supplied':'Empty worksheet'):'Worksheet not supplied')+'</td><td>'+n(c.source_rows)+'</td><td>'+n(c.borehole_versions)+'</td></tr>').join('');}
 function checkRows(data){return data.checks.map(c=>'<tr><td>'+esc(c.title)+'</td><td>'+esc(c.severity)+'</td><td>'+(c.evaluations?n(c.evaluations):'Not assessed')+'</td><td>'+n(c.findings)+'</td></tr>').join('');}
 function outcome(data){return data.summary.errors?'Errors found · source correction required':data.summary.reviews?'Review items found · confirmation required':'No findings from the automated checks';}
 function render(data){
  report=data;snapshot=data.source.import_id;el('report').hidden=false;
  const s=data.summary;
  el('kpis').innerHTML=[['Borehole versions checked',s.borehole_versions],['Source rows checked',s.source_rows],['Errors',s.errors],['Review items',s.reviews],['Boreholes with findings',s.affected_boreholes]].map(([label,value])=>'<div><span>'+label+'</span><strong>'+n(value)+'</strong></div>').join('');
  el('source').textContent=data.source.filename+' · Ruleset '+data.ruleset_version+' · Generated '+new Date(data.generated_at).toLocaleString('en-AU',{timeZone:'Australia/Brisbane'})+' (Brisbane)';
  el('outcome').textContent=outcome(data);el('filter-count').textContent=n(data.total)+' matching findings across '+n(data.filtered_boreholes)+' borehole versions. Summary totals above cover the complete library.';
  el('rows').innerHTML=findingRows(data.findings)||'<tr><td colspan="5">No findings match these filters.</td></tr>';
  el('page').textContent=data.total?(offset+1)+'–'+(offset+data.findings.length)+' of '+n(data.total):'0 findings';
  el('coverage').innerHTML=coverageRows(data);el('checks').innerHTML=checkRows(data);el('limitations').innerHTML=data.limitations.map(v=>'<li>'+esc(v)+'</li>').join('');
  populate('rule',data.checks.map(c=>[c.rule,c.title]),'All checks');populate('sheet',data.coverage.map(c=>[c.sheet,c.sheet]),'All worksheets');
 }
 async function load(resetSnapshot=false){
  const p=pid(),g=generation,id=++requestId;
  if(resetSnapshot){snapshot=null;offset=0;}
  report=null;el('report').hidden=true;controls(true);
  if(!p){el('message').textContent='Choose a published library above to run QA/QC.';controls(false);return;}
  el('message').textContent='Checking the published library. Large workbooks may take a minute…';
  try{const data=await fetchReport(p,{...filters(),offset,limit:100,...(snapshot?{import_id:snapshot}:{})});if(!current(g,p)||id!==requestId)return;
   if(data.status==='no_data'){el('message').textContent=data.message;return;}
   render(data);el('message').textContent='Report complete. No source records were changed.';
  }catch(e){if(current(g,p)&&id===requestId)el('message').textContent=e.message;}
  finally{if(current(g,p)&&id===requestId)controls(false);}
 }
 window.loadBoreholeQaqc=async()=>{
  generation++;requestId++;clearTimeout(searchTimer);report=null;snapshot=null;offset=0;
  ['severity','rule','sheet','search'].forEach(k=>el(k).value='');
  const g=generation;el('report').hidden=true;controls(true);el('message').textContent='Finding published libraries…';
  try{const libraries=await requestJson(API+'/borehole-library/qaqc/libraries',30000);if(g!==generation)return;
   const campaign=Number(typeof activeWorkspaceProject==='function'?activeWorkspaceProject()?.id:0)||0;
   el('library').innerHTML='<option value="">Choose a published library</option>'+libraries.map(v=>'<option value="'+Number(v.project_id)+'">'+esc([v.name,v.program,v.year,v.filename].filter(Boolean).join(' · '))+'</option>').join('');
   el('library').value=String(libraries.some(v=>Number(v.project_id)===campaign)?campaign:libraries.length===1?libraries[0].project_id:'');
   el('scope').textContent=pid()?el('library').selectedOptions[0].textContent:'';
   if(!libraries.length){el('message').textContent='No published libraries are available to your account. Import and publish a workbook in Borehole library.';controls(false);return;}
   return load(true);
  }catch(e){if(g===generation){el('message').textContent=e.message;controls(false);}}
 };
 el('library').onchange=()=>{generation++;el('scope').textContent=el('library').selectedOptions[0]?.textContent||'';return load(true);};
 el('run').onclick=()=>pid()?load(true):window.loadBoreholeQaqc();
 for(const key of ['severity','rule','sheet'])el(key).onchange=()=>{offset=0;load();};
 el('search').oninput=()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>{offset=0;load();},300);};
 el('reset').onclick=()=>{['severity','rule','sheet','search'].forEach(k=>el(k).value='');offset=0;load();};
 el('prev').onclick=()=>{offset=Math.max(0,offset-100);load();};el('next').onclick=()=>{offset+=100;load();};
 el('export').onclick=async()=>{
  if(busy||!report)return;const p=pid(),g=generation,params={project_id:p,import_id:snapshot,...report.filters};controls(true);
  try{const response=await fetch(API+'/borehole-library/qaqc/export?'+new URLSearchParams(params),{cache:'no-store'});if(!response.ok){const error=await response.json();throw Error(error.detail||'Export failed.');}const blob=await response.blob();if(!current(g,p))return;
   const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='Borehole-QAQC-findings.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
   el('message').textContent='Exported all findings matching the selected filters.';
  }catch(e){if(current(g,p))el('message').textContent=e.message;}finally{if(current(g,p))controls(false);}
 };
 el('print').onclick=async()=>{
  if(busy||!report)return;
  if(report.total>5000){el('message').textContent='This selection has more than 5,000 findings. Narrow the filters for printing, or export every finding to CSV.';return;}
  const p=pid(),g=generation,params={import_id:snapshot,...report.filters,limit:5000};controls(true);el('message').textContent='Preparing the complete filtered report…';
  try{const data=await fetchReport(p,params);if(!current(g,p))return;
   if(data.status!=='complete'||data.findings.length!==data.total)throw Error('The full report could not be prepared. Please retry.');
   let page=document.getElementById('bq-print-document');if(!page){page=document.createElement('div');page.id='bq-print-document';document.body.appendChild(page);}
   const summary=data.summary,filterText=Object.entries(data.filters).filter(([k,v])=>v).map(([k,v])=>k+': '+v).join(' · ')||'All findings';
   page.innerHTML='<header class="bq-print-header"><h1>Borehole QA/QC report</h1><p>'+esc([data.campaign.name,data.campaign.program,data.campaign.year].join(' · '))+'</p><h2>'+esc(outcome(data))+'</h2><p>'+n(summary.source_rows)+' source rows · '+n(summary.borehole_versions)+' borehole versions · '+n(summary.errors)+' errors · '+n(summary.reviews)+' review items · '+n(summary.affected_boreholes)+' affected borehole versions</p><p class="bq-print-meta">Source: '+esc(data.source.filename)+'<br>Import: '+esc(data.source.import_id)+' · Ruleset: '+esc(data.ruleset_version)+'<br>SHA256: '+esc(data.source.sha256)+'<br>Generated: '+esc(new Date(data.generated_at).toLocaleString('en-AU',{timeZone:'Australia/Brisbane'}))+' (Brisbane)</p></header><h2>Filtered findings</h2><p>'+esc(filterText)+' · '+n(data.total)+' findings across '+n(data.filtered_boreholes)+' borehole versions. All matching findings are included below; summary and coverage totals describe the complete library.</p><table class="bq-print-table bq-print-findings"><thead><tr><th>Severity</th><th>Borehole / version</th><th>Source location</th><th>Check / evidence</th><th>Suggested action</th></tr></thead><tbody>'+(findingRows(data.findings)||'<tr><td colspan="5">No findings match this selection.</td></tr>')+'</tbody></table><h2>Worksheet coverage · complete library</h2><table class="bq-print-table"><thead><tr><th>Worksheet</th><th>Availability</th><th>Source rows</th><th>Borehole versions</th></tr></thead><tbody>'+coverageRows(data)+'</tbody></table><h2>Checks performed · complete library</h2><p>Evaluations count rule applications, not unique rows.</p><table class="bq-print-table"><thead><tr><th>Check</th><th>Severity</th><th>Evaluations</th><th>Findings</th></tr></thead><tbody>'+checkRows(data)+'</tbody></table><h2>Scope and limitations</h2><ul>'+data.limitations.map(v=>'<li>'+esc(v)+'</li>').join('')+'</ul><p>Reviewed by: ____________________ &nbsp; Date: ____________________</p>';
   document.body.classList.add('bq-printing');window.print();el('message').textContent='Print report prepared with all matching findings.';
  }catch(e){if(current(g,p))el('message').textContent=e.message;}finally{if(current(g,p))controls(false);}
 };
 window.addEventListener('afterprint',()=>document.body.classList.remove('bq-printing'));
 const previous=triggerPageLoad;triggerPageLoad=function(page){previous(page);if(page==='borehole-qaqc')loadBoreholeQaqc();};
})();
