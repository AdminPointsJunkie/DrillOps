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
 function period(data){return data.mode==='latest'?'All drilling dates':date(data.start)+' – '+date(data.end);}
 function ring(m,mode){
  if(m.unavailable)return '<section class="qd-metric"><h3>'+esc(m.title)+'</h3><p class="qd-unavailable">'+esc(m.unavailable)+'</p></section>';
  const metricLabels=m.labels||labels;
  const states=['complete','incomplete','unknown'];let offset=0;
  const arcs=m.total?states.map(key=>{const value=m.counts[key],share=100*value/m.total,svg=value?'<circle cx="50" cy="50" r="37" pathLength="100" fill="none" stroke="'+colors[key]+'" stroke-width="11" stroke-dasharray="'+share+' '+(100-share)+'" stroke-dashoffset="'+(-offset)+'" transform="rotate(-90 50 50)"><title>'+esc(metricLabels[key]+': '+n(value)+' of '+n(m.total))+'</title></circle>':'';offset+=share;return svg;}).join(''):'<circle cx="50" cy="50" r="37" fill="none" stroke="#e5e9e6" stroke-width="11"/>';
  const value=m.percent===null?'—':Number(m.percent).toLocaleString('en-AU',{maximumFractionDigits:1})+'%';
  const center=!m.total?'no records':m.percent===null?'check value':'recorded';
  const description=m.title+'. Base '+n(m.total)+' '+m.unit+'. '+states.map(k=>n(m.counts[k])+' '+metricLabels[k]).join('; ');
  return '<section class="qd-metric"><h3>'+esc(m.title)+'</h3><div class="qd-ring" role="img" aria-label="'+esc(description)+'"><svg viewBox="0 0 100 100" aria-hidden="true">'+arcs+'</svg><div class="qd-center"><strong>'+value+'</strong><span>'+center+'</span></div></div><p class="qd-base">'+(m.total?'Base: '+n(m.total)+' '+esc(m.unit):'No eligible records / requirement not established')+'</p><div class="qd-counts">'+states.map(k=>'<span>'+n(m.counts[k])+' '+metricLabels[k].toLowerCase()+'</span>').join('')+'</div>'+(m.undated?'<p class="qd-undated">'+n(m.undated)+' positive records without completion dates</p>':'')+'<details class="qd-definition"><summary>Definition</summary><p>'+esc(m.note)+'</p></details></section>';
 }
 function render(data){
  Object.assign(labels,data.labels||{complete:'Complete',incomplete:'Incomplete',unknown:'Unknown',earlier:'Completed earlier'});
  const titles=['Site Prep & Rehab','Drill Hole Data','Samples & Results'];
  const categories=['Gas','Geotechnical','Coal quality','Frictional ignition','Spontaneous combustion'];
  const legend=Object.entries(colors).filter(([k])=>k!=='earlier').map(([k,c])=>'<span><i style="background:'+c+'"></i>'+labels[k]+'</span>').join('');
  const dateNote='Current DrillOps records, including saved edits. Dates filter the borehole population; known statuses remain included.';
  el('report').innerHTML=titles.map((title,i)=>{
   const rows=data.metrics.filter(m=>m.page===i+1);
   const content=rows.length?'<div class="qd-grid">'+rows.map(m=>ring(m,data.mode)).join('')+'</div>':'<p>No sample or result records for the selected boreholes.</p>';
   return '<article class="qd-document qd-page-'+(i+1)+'">'+DrillOpsReport.header('Data',title,data.source.name,period(data))+'<div class="qd-legend">'+legend+'</div>'+content+'<div class="qd-report-notes"><p>'+esc(data.historical_note||'Historical holes included.')+'</p><p>'+dateNote+'</p><p>Not recorded means missing from DrillOps records, not proof that field work was not done.</p><p>'+esc(i===0?'Site preparation includes drilling commenced. Cementing and rehab use worksheet records and recorded statuses.':i===1?'Point loads, geotechnical logging and core photos apply to cored holes only. Data status is recorded code coverage.':'Sample rings use recorded samples or batches; other holes are not counted as missing samples. Available laboratory results are linked by borehole.')+'</p></div><footer class="qd-footer"><span>'+esc(data.source.filename)+'<br>Generated '+esc(new Date(data.generated_at).toLocaleString('en-AU',{timeZone:'Australia/Brisbane'}))+' (Brisbane)</span><span>Page '+(i+1)+' of 3</span></footer></article>';
  }).join('');
  el('notes').innerHTML='<ul>'+data.notes.map(s=>'<li>'+esc(s)+'</li>').join('')+'</ul><p>'+esc(data.source.filename)+(data.source.import_id?' · Import '+esc(data.source.import_id)+' · '+n(data.source.corrections)+' saved cell corrections applied':'')+'</p>';
  el('coverage').innerHTML=data.coverage.length?'<h3>Sample-to-dispatch coverage by purpose code</h3><p>Distinct source project / hole / version / sample IDs. A dispatch match is evidence of a record, not proof of laboratory receipt.</p><table class="tracking-table"><thead><tr><th>Purpose code</th><th>Samples</th><th>Recorded</th><th>Not recorded</th><th>Check value</th><th>Earlier</th></tr></thead><tbody>'+data.coverage.map(r=>'<tr><td>'+esc(r.purpose)+'</td><td>'+n(r.samples)+'</td>'+Object.keys(colors).map(k=>'<td>'+n(r.counts[k])+'</td>').join('')+'</tr>').join('')+'</tbody></table>':'';
  if(data.holes){
   el('notes').insertAdjacentHTML('beforeend','<h3>Inspect borehole records</h3><label>Metric <select id="qd-inspect"></select></label><div id="qd-hole-list"></div>');
   const select=el('inspect');select.innerHTML=data.metrics.filter(m=>m.page<3).map(m=>'<option value="'+esc(m.id)+'">'+esc(m.title)+'</option>').join('');
   const show=()=>{const rows=data.holes.filter(h=>['incomplete','unknown','earlier'].includes(h.statuses[select.value]));el('hole-list').innerHTML='<p>'+n(rows.length)+' eligible borehole versions without a positive record.</p><table class="tracking-table"><thead><tr><th>Borehole</th><th>Version</th><th>Status</th></tr></thead><tbody>'+rows.map(h=>'<tr><td>'+esc(h.hole)+'</td><td>'+esc(h.version)+'</td><td>'+esc((data.metrics.find(m=>m.id===select.value)?.labels||labels)[h.statuses[select.value]])+'</td></tr>').join('')+'</tbody></table>';};select.onchange=show;show();
  }
  el('report').hidden=false;el('evidence').hidden=false;el('print').disabled=false;
 }
 async function load(){
  const token=++generation;controller?.abort();controller=new AbortController();clear();dates();
  const source=el('source').value,mode=el('mode').value;
  if(!source){el('message').textContent='No accessible site data in this workspace.';return;}
  if(mode==='period'&&(!el('from').value||el('from').value>el('to').value)){el('message').textContent='Choose From on or before To.';return;}
  el('message').textContent='Preparing the three report pages…';el('message').setAttribute('aria-busy','true');
  const timer=setTimeout(()=>controller?.abort(),120000);
  try{const params=new URLSearchParams({source,mode,exclude_historical:String(el('exclude-historical').checked),...(mode!=='latest'?{end:el('to').value}:{}),...(mode==='period'?{start:el('from').value}:{})});const data=await get('dashboard?'+params,controller.signal);if(token!==generation)return;report=data;render(data);el('message').textContent='Report ready · '+data.source.name+'. No source records were changed.';}
  catch(e){if(token===generation)el('message').textContent=e.name==='AbortError'?'Report timed out. Press Refresh to retry.':e.message;}
  finally{clearTimeout(timer);if(token===generation)el('message').setAttribute('aria-busy','false');}
 }
 window.loadQaqcDashboard=async()=>{
  const token=++generation;controller?.abort();controller=new AbortController();clear();el('message').textContent='Loading report sources…';const old=el('source').value;el('source').innerHTML='';
  const signal=controller.signal,timer=setTimeout(()=>controller?.abort(),30000);
  try{const sources=await get('dashboard-sources',signal);if(token!==generation)return;el('source').innerHTML=sources.map(s=>'<option value="'+esc(s.value)+'">'+esc(s.label)+'</option>').join('');if(sources.some(s=>s.value===old))el('source').value=old;clearTimeout(timer);await load();}catch(e){if(token===generation)el('message').textContent=e.name==='AbortError'?'Source loading timed out. Press Refresh to retry.':e.message;}finally{clearTimeout(timer);}
 };
 el('form').onsubmit=e=>{e.preventDefault();load();};el('source').onchange=load;el('mode').onchange=()=>{dates();clear();el('message').textContent='Apply the selected view to refresh all pages.';};for(const id of ['from','to'])el(id).onchange=()=>{clear();el('message').textContent='Apply the selected dates to refresh all pages.';};
 el('exclude-historical').onchange=load;
 el('refresh').onclick=window.loadQaqcDashboard;
 el('print').onclick=()=>{if(!report)return;document.getElementById('qd-print-document')?.remove();const print=document.createElement('div');print.id='qd-print-document';print.innerHTML=el('report').innerHTML;print.querySelectorAll('.qd-definition').forEach(e=>e.remove());document.body.append(print);document.body.classList.add('qd-printing');window.print();};
 window.addEventListener('afterprint',()=>document.body.classList.remove('qd-printing'));
 const previous=triggerPageLoad;triggerPageLoad=function(page){previous(page);if(page==='qaqc-dashboard')window.loadQaqcDashboard();};
})();
