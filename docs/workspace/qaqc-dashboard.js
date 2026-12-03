(function(){
 'use strict';
 if(!document.getElementById('page-qaqc-dashboard'))return;
 const el=id=>document.getElementById('qd-'+id),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const colors={complete:'#315d49',incomplete:'#cbd2cc',unknown:'#c18a35',earlier:'#7b97a9'},labels={complete:'Complete',incomplete:'Incomplete',unknown:'Unknown',earlier:'Completed earlier'};
 const n=v=>Number(v||0).toLocaleString('en-AU'),date=v=>v?String(v).split('-').reverse().join('/'):'—';
 let generation=0,report=null,controller=null;
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Australia/Brisbane',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 el('to').value=today;el('to').max=today;el('from').value=today.slice(0,4)+'-01-01';el('from').max=today;
 function clear(){report=null;el('report').hidden=true;el('evidence').hidden=true;el('print').disabled=true;document.getElementById('qd-print-document')?.remove();}
 function dates(){el('from').disabled=el('mode').value!=='period';el('from').required=el('mode').value==='period';el('to').disabled=el('mode').value==='latest';el('to').required=el('mode').value!=='latest';}
 async function get(path,signal){const response=await fetch(API+'/borehole-library/qaqc/'+path,{cache:'no-store',signal});let data;try{data=await response.json();}catch(_){throw Error('The server returned an unreadable report. Please retry.');}if(!response.ok)throw Error(typeof data.detail==='string'?data.detail:'Could not load QA/QC data ('+response.status+').');return data;}
 function period(data){return data.mode==='latest'?'Latest recorded status':data.mode==='asof'?'As at '+date(data.end):date(data.start)+' – '+date(data.end);}
 function ring(m,mode){
  const states=mode==='period'?Object.keys(colors):['complete','incomplete','unknown'];let offset=0;
  const arcs=m.total?states.map(key=>{const value=m.counts[key],share=100*value/m.total,svg=value?'<circle cx="50" cy="50" r="37" pathLength="100" fill="none" stroke="'+colors[key]+'" stroke-width="11" stroke-dasharray="'+share+' '+(100-share)+'" stroke-dashoffset="'+(-offset)+'" transform="rotate(-90 50 50)"><title>'+esc(labels[key]+': '+n(value)+' of '+n(m.total))+'</title></circle>':'';offset+=share;return svg;}).join(''):'<circle cx="50" cy="50" r="37" fill="none" stroke="#e5e9e6" stroke-width="11"/>';
  const value=m.percent===null?'—':Number(m.percent).toLocaleString('en-AU',{maximumFractionDigits:1})+'%';
  const center=!m.total?'no records':m.percent===null?'unknown':mode==='period'?'in period':'complete';
  const description=m.title+'. Base '+n(m.total)+' '+m.unit+'. '+states.map(k=>n(m.counts[k])+' '+labels[k]).join('; ');
  return '<section class="qd-metric"><h3>'+esc(m.title)+'</h3><div class="qd-ring" role="img" aria-label="'+esc(description)+'"><svg viewBox="0 0 100 100" aria-hidden="true">'+arcs+'</svg><div class="qd-center"><strong>'+value+'</strong><span>'+center+'</span></div></div><p class="qd-base">'+(m.total?'Base: '+n(m.total)+' '+esc(m.unit):'No eligible records / requirement not established')+'</p><div class="qd-counts">'+states.map(k=>'<span>'+n(m.counts[k])+' '+labels[k].toLowerCase()+'</span>').join('')+'</div>'+(m.undated?'<p class="qd-undated">'+n(m.undated)+' positive records without completion dates</p>':'')+'<details class="qd-definition"><summary>Definition</summary><p>'+esc(m.note)+'</p></details></section>';
 }
 function render(data){
  const titles=['Site Prep & Rehab','Drill Hole Data','Samples & Results'];
  const categories=['Gas','Geotechnical','Coal quality','Frictional ignition','Spontaneous combustion'];
  const legend=Object.entries(colors).filter(([k])=>k!=='earlier'||data.mode==='period').map(([k,c])=>'<span><i style="background:'+c+'"></i>'+labels[k]+'</span>').join('');
  const dateNote=data.mode==='latest'?'Latest recorded flags and dated evidence. This view does not filter by dates.':data.mode==='period'?'Completed within dates, inclusive. Earlier completions are blue. Undated evidence stays unknown.':'Status as at To. Undated current flags cannot establish historical status and remain unknown.';
  el('report').innerHTML=titles.map((title,i)=>{
   const rows=data.metrics.filter(m=>m.page===i+1);
   const content=i===2?categories.map(group=>'<section class="qd-category"><h3>'+esc(group)+'</h3><div class="qd-grid">'+rows.filter(m=>m.group===group).map(m=>ring(m,data.mode)).join('')+'</div></section>').join(''):'<div class="qd-grid">'+rows.map(m=>ring(m,data.mode)).join('')+'</div>';
   return '<article class="qd-document qd-page-'+(i+1)+'">'+DrillOpsReport.header('Projects',title,data.source.name,period(data))+'<div class="qd-legend">'+legend+'</div>'+content+'<div class="qd-report-notes"><p>'+dateNote+'</p><p>Unknown stays in the denominator. A dash is unknown or unavailable, never a measured 0%.</p><p>'+esc(i===0?data.source.kind==='library'?'Historical record coverage, not campaign-plan completion. Cementing entries do not certify a complete seal.':'Cementing and rehab use exact campaign-year master-register matches. Browser-only site notes are not used.':i===1?'Geophysical correction and approval are unknown until their status definitions are confirmed.':data.source.kind==='library'?'1Point sample-purpose mappings are unconfirmed. See raw purpose-code dispatch coverage below the report.':'Recorded batches and canister movements; different units are not additive. Unlinked results and approvals remain unknown.')+'</p></div><footer class="qd-footer"><span>'+esc(data.source.filename)+'<br>Generated '+esc(new Date(data.generated_at).toLocaleString('en-AU',{timeZone:'Australia/Brisbane'}))+' (Brisbane)</span><span>Page '+(i+1)+' of 3</span></footer></article>';
  }).join('');
  el('notes').innerHTML='<ul>'+data.notes.map(s=>'<li>'+esc(s)+'</li>').join('')+'</ul><p>'+esc(data.source.filename)+(data.source.import_id?' · Import '+esc(data.source.import_id)+' · '+n(data.source.corrections)+' saved cell corrections applied':'')+'</p>';
  el('coverage').innerHTML=data.coverage.length?'<h3>1Point sample-to-dispatch coverage by raw purpose code</h3><p>Distinct source project / hole / version / sample IDs. A dispatch match is evidence of a record, not proof of laboratory receipt.</p><table class="tracking-table"><thead><tr><th>Purpose code</th><th>Samples</th><th>Complete</th><th>Incomplete</th><th>Unknown</th><th>Completed earlier</th></tr></thead><tbody>'+data.coverage.map(r=>'<tr><td>'+esc(r.purpose)+'</td><td>'+n(r.samples)+'</td>'+Object.keys(colors).map(k=>'<td>'+n(r.counts[k])+'</td>').join('')+'</tr>').join('')+'</tbody></table>':'';
  el('report').hidden=false;el('evidence').hidden=false;el('print').disabled=false;
 }
 async function load(){
  const token=++generation;controller?.abort();controller=new AbortController();clear();dates();
  const source=el('source').value,mode=el('mode').value;
  if(!source){el('message').textContent='No accessible site libraries or campaigns. Import a library or select an authorised workspace.';return;}
  if(mode==='period'&&(!el('from').value||el('from').value>el('to').value)){el('message').textContent='Choose From on or before To.';return;}
  el('message').textContent='Preparing the three report pages…';el('message').setAttribute('aria-busy','true');
  const timer=setTimeout(()=>controller?.abort(),120000);
  try{const params=new URLSearchParams({source,mode,...(mode!=='latest'?{end:el('to').value}:{}),...(mode==='period'?{start:el('from').value}:{})});const data=await get('dashboard?'+params,controller.signal);if(token!==generation)return;report=data;render(data);el('message').textContent='Report ready · '+data.source.name+'. No source records were changed.';}
  catch(e){if(token===generation)el('message').textContent=e.name==='AbortError'?'Report timed out. Press Refresh to retry.':e.message;}
  finally{clearTimeout(timer);if(token===generation)el('message').setAttribute('aria-busy','false');}
 }
 window.loadQaqcDashboard=async()=>{
  const token=++generation;controller?.abort();controller=new AbortController();clear();el('message').textContent='Loading report sources…';const old=el('source').value;el('source').innerHTML='';
  const signal=controller.signal,timer=setTimeout(()=>controller?.abort(),30000);
  try{const sources=await get('dashboard-sources',signal);if(token!==generation)return;el('source').innerHTML=sources.map(s=>'<option value="'+esc(s.value)+'">'+esc(s.label)+'</option>').join('');if(sources.some(s=>s.value===old))el('source').value=old;clearTimeout(timer);await load();}catch(e){if(token===generation)el('message').textContent=e.name==='AbortError'?'Source loading timed out. Press Refresh to retry.':e.message;}finally{clearTimeout(timer);}
 };
 el('form').onsubmit=e=>{e.preventDefault();load();};el('source').onchange=load;el('mode').onchange=()=>{dates();clear();el('message').textContent='Apply the selected view to refresh all pages.';};for(const id of ['from','to'])el(id).onchange=()=>{clear();el('message').textContent='Apply the selected dates to refresh all pages.';};
 el('refresh').onclick=window.loadQaqcDashboard;
 el('print').onclick=()=>{if(!report)return;document.getElementById('qd-print-document')?.remove();const print=document.createElement('div');print.id='qd-print-document';print.innerHTML=el('report').innerHTML;print.querySelectorAll('.qd-definition').forEach(e=>e.remove());document.body.append(print);document.body.classList.add('qd-printing');window.print();};
 window.addEventListener('afterprint',()=>document.body.classList.remove('qd-printing'));
 const previous=triggerPageLoad;triggerPageLoad=function(page){previous(page);if(page==='qaqc-dashboard')window.loadQaqcDashboard();};
})();
