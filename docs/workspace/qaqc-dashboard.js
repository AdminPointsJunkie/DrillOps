(function(){
 'use strict';
 if(!document.getElementById('page-qaqc-dashboard'))return;
 const el=id=>document.getElementById('qd-'+id),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const colors={complete:'#315d49',incomplete:'#cbd2cc',unknown:'#c18a35',earlier:'#7b97a9'},labels={complete:'Complete',incomplete:'Incomplete',unknown:'Unknown',earlier:'Completed earlier'};
 const n=v=>Number(v||0).toLocaleString('en-AU'),date=v=>v?String(v).split('-').reverse().join('/'):'—';
 let generation=0,report=null,controller=null,detailItems=[],detailMetric=false,chartItems=[];
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Australia/Brisbane',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 el('to').value=today;el('to').max=today;el('from').value=today.slice(0,4)+'-01-01';el('from').max=today;
 function clear(){report=null;el('report').hidden=true;el('print').disabled=true;el('detail').close();el('export-reminder').hidden=true;document.getElementById('qd-print-document')?.remove();}
 async function exportReminder(site,token,signal){
  try{
   const response=await fetch(API+'/borehole-library/export-status?'+new URLSearchParams({site}),{cache:'no-store',signal});
   if(!response.ok)throw Error('Export status unavailable');const data=await response.json();if(token!==generation)return;
   const due=(data.libraries||[]).filter(l=>l.can_download&&l.due);if(!due.length)return;
   const last=due[0].last_export_prepared_at,reason=due[0].new_import_since_export?'A newer 1Point library has been imported.':last?'Last export prepared '+new Date(last).toLocaleDateString('en-AU',{timeZone:'Australia/Brisbane'})+'.':'No export has been recorded yet.';
   el('export-reminder-text').textContent='Weekly 1Point export due · '+site+'. '+reason+' Export a fresh version after reviewing the QAQC findings.';
   el('export-link').href='./data.html?'+new URLSearchParams({view:'data-imports',site});el('export-reminder').hidden=false;
  }catch(error){if(token===generation&&error.name!=='AbortError'){el('export-reminder-text').textContent='Check whether a fresh 1Point export is due. Export history is temporarily unavailable.';el('export-link').href='./data.html?'+new URLSearchParams({view:'data-imports',site});el('export-reminder').hidden=false;}}
 }
 function dates(){el('from').disabled=el('mode').value!=='period';el('from').required=el('mode').value==='period';el('to').disabled=el('mode').value==='latest';el('to').required=el('mode').value!=='latest';}
 async function get(path,signal){const response=await fetch(API+'/borehole-library/qaqc/'+path,{cache:'no-store',signal});let data;try{data=await response.json();}catch(_){throw Error('The server returned an unreadable report. Please retry.');}if(!response.ok)throw Error(typeof data.detail==='string'?data.detail:'Could not load QA/QC data ('+response.status+').');return data;}
 function period(data){return (data.mode==='latest'?'All drilling dates':date(data.start)+' – '+date(data.end))+(data.category?' · '+(data.category==='without-sis'?'All except SIS':data.category):'');}
 function ring(m,mode){
  if(m.unavailable)return '<section class="qd-metric"><h3>'+esc(m.title)+'</h3><p class="qd-unavailable">'+esc(m.unavailable)+'</p></section>';
  const metricLabels=m.labels||labels;
  const states=['complete','incomplete','unknown'];let offset=0;
  const arcs=m.total?states.map(key=>{const value=m.counts[key],share=100*value/m.total,svg=value?'<circle cx="50" cy="50" r="37" pathLength="100" fill="none" stroke="'+colors[key]+'" stroke-width="11" stroke-dasharray="'+share+' '+(100-share)+'" stroke-dashoffset="'+(-offset)+'" transform="rotate(-90 50 50)"><title>'+esc(metricLabels[key]+': '+n(value)+' of '+n(m.total))+'</title></circle>':'';offset+=share;return svg;}).join(''):'<circle cx="50" cy="50" r="37" fill="none" stroke="#e5e9e6" stroke-width="11"/>';
  const value=m.percent===null?'—':Number(m.percent).toLocaleString('en-AU',{maximumFractionDigits:1})+'%';
  const center=!m.total?'no records':m.percent===null?'check value':m.center||'recorded';
  const description=m.title+'. Base '+n(m.total)+' '+m.unit+'. '+states.map(k=>n(m.counts[k])+' '+metricLabels[k]).join('; ');
  const title=m.holes?'<button type="button" class="qd-open-tracker" data-metric="'+esc(m.id)+'">'+esc(m.title)+'</button>':esc(m.title);
  return '<section class="qd-metric"><h3>'+title+'</h3><div class="qd-ring" role="img" aria-label="'+esc(description)+'"><svg viewBox="0 0 100 100" aria-hidden="true">'+arcs+'</svg><div class="qd-center"><strong>'+value+'</strong><span>'+center+'</span></div></div><p class="qd-base">'+(m.total?'Base: '+n(m.total)+' '+esc(m.unit):'No eligible records / requirement not established')+'</p><div class="qd-counts">'+states.map(k=>'<span>'+n(m.counts[k])+' '+metricLabels[k].toLowerCase()+'</span>').join('')+'</div>'+(m.audit_date?'<p class="qd-base">'+esc(m.audit_date)+'</p>':'')+(m.undated?'<p class="qd-undated">'+n(m.undated)+' positive records without completion dates</p>':'')+'</section>';
 }
 function chartButton(group,label,body,css=''){
  const index=chartItems.push({title:label,items:group.items||[]})-1;
  return '<button type="button" class="qd-chart-button '+css+'" data-chart="'+index+'" aria-label="'+esc(label+': '+n(group.count)+' records')+'">'+body+'</button>';
 }
 function followup(data){
  const t=data.trackers;if(!t)return '';
  const stageColors=['#d5ded7','#789b85','#c18a35','#315d49','#b97464'];
  let html='';
  if(t.workflow.length)html+='<section class="qd-chart"><h3>Sample progress by category <small>recorded batches</small></h3><div class="qd-stage-legend">'+['Collected','Dispatched','Partial results','Results received','Check status'].filter((s,i)=>i<4||t.workflow.some(row=>row.stages[i]?.count)).map((s,i)=>'<span><i style="background:'+stageColors[i]+'"></i>'+s+'</span>').join('')+'</div>'+t.workflow.map(row=>'<div class="qd-workflow-row"><strong>'+esc(row.category)+'</strong><div class="qd-stage-bar">'+row.stages.map((s,i)=>s.count?'<div style="flex:'+s.count+';background:'+stageColors[i]+'">'+chartButton(s,row.category+' · '+s.label,n(s.count))+'</div>':'').join('')+'</div><span>'+n(row.total)+'</span></div>').join('')+'</section>';
  const ages=t.ages.filter(g=>g.count),waiting=ages.reduce((sum,g)=>sum+g.count,0),max=Math.max(1,...ages.map(g=>g.count));
  if(t.workflow.length)html+='<section class="qd-chart"><h3>Awaiting results <small>'+n(waiting)+' dispatched / partial batches</small></h3>'+(ages.length?ages.map(g=>'<div class="qd-age-row"><span>'+esc(g.label)+'</span><div class="qd-age-track"><span style="width:'+(100*g.count/max)+'%">'+chartButton(g,g.label,n(g.count))+'</span></div></div>').join(''):'<p>No dispatched batches awaiting results.</p>')+'</section>';
  const recon=t.reconciliation,total=recon.reduce((sum,g)=>sum+g.count,0);
  if(total)html+='<section class="qd-chart"><h3>Sample dispatch reconciliation <small>'+n(total)+' distinct hole / sample IDs</small></h3><div class="qd-reconciliation">'+recon.map((g,i)=>'<div>'+chartButton(g,g.label,'<strong>'+n(g.count)+'</strong><span>'+esc(g.label)+'</span>','qd-reconcile-'+i)+'</div>').join('')+'</div></section>';
  return html;
 }
 function showDetails(title,items,isMetric){detailItems=items;detailMetric=isMetric;el('detail-title').textContent=title;el('detail-filter').hidden=!isMetric;el('detail-all').checked=false;drawDetails();el('detail').showModal();}
 function drawDetails(){
  const items=detailItems.filter(r=>!detailMetric||el('detail-all').checked||r.state!=='complete');
  el('detail-count').textContent=n(items.length)+' records';
  const state={complete:'Recorded',incomplete:'Not recorded',unknown:'Check value'};
  el('detail-rows').innerHTML=items.map(r=>'<tr><td><a href="./data.html?'+new URLSearchParams({view:'borehole-library',site:report.source.name,hole:r.hole}).toString()+'">'+esc(r.hole)+'</a></td><td>'+esc(r.sample||r.category||'—')+'</td><td>'+esc(r.detail||state[r.state]||(r.days==null?(r.sent_on?date(r.sent_on):'—'):n(r.days)+' days'))+'</td></tr>').join('')||'<tr><td colspan="3">No records need attention.</td></tr>';
 }
 el('detail-close').onclick=()=>el('detail').close();el('detail-all').onchange=drawDetails;
 el('report').onclick=e=>{const metric=e.target.closest('[data-metric]'),chart=e.target.closest('[data-chart]');if(metric){const m=report.metrics.find(m=>m.id===metric.dataset.metric);if(m)showDetails(m.title,m.holes,true);}else if(chart){const c=chartItems[Number(chart.dataset.chart)];if(c)showDetails(c.title,c.items,false);}};
 function render(data){
  Object.assign(labels,data.labels||{complete:'Complete',incomplete:'Incomplete',unknown:'Unknown',earlier:'Completed earlier'});
  const titles=['Site Prep & Rehab','Drill Hole Data','Samples & Results'];
  chartItems=[];const extra=followup(data),hasCad=data.metrics.some(m=>m.page===4);if(extra||hasCad)titles.push(hasCad?'Sample & CAD Follow-up':'Sample Follow-up');
  const legend=Object.entries(colors).filter(([k])=>k!=='earlier').map(([k,c])=>'<span><i style="background:'+c+'"></i>'+labels[k]+'</span>').join('');
  el('report').innerHTML=titles.map((title,i)=>{
   const rows=data.metrics.filter(m=>m.page===i+1);
   const grid=rows.length?'<div class="qd-grid">'+rows.map(m=>ring(m,data.mode)).join('')+'</div>':'';
   const content=i===3?extra+(grid?'<section class="qd-chart"><h3>CAD audit</h3>'+grid+'</section>':''):grid||'<p>No sample or result records for the selected boreholes.</p>';
   return '<article class="qd-document qd-page-'+(i+1)+'">'+DrillOpsReport.header('Data',title,data.source.name,period(data))+(i===3?'':'<div class="qd-legend">'+legend+'</div>')+content+'<footer class="qd-footer"><span>'+esc(data.source.filename)+'<br>Generated '+esc(new Date(data.generated_at).toLocaleString('en-AU',{timeZone:'Australia/Brisbane'}))+' (Brisbane)</span><span>Page '+(i+1)+' of '+titles.length+'</span></footer></article>';
  }).join('');
  el('report').hidden=false;el('print').disabled=false;
 }
 async function load(){
  const token=++generation;controller?.abort();controller=new AbortController();clear();dates();
  const source=el('source').value,mode=el('mode').value;
  if(!source){el('message').textContent='No accessible site data in this workspace.';return;}
  if(mode==='period'&&(!el('from').value||el('from').value>el('to').value)){el('message').textContent='Choose From on or before To.';return;}
  el('message').textContent='Preparing the report…';el('message').setAttribute('aria-busy','true');
  const timer=setTimeout(()=>controller?.abort(),120000);
  try{const params=new URLSearchParams({source,mode,category:el('category').value,exclude_historical:String(el('exclude-historical').checked),...(mode!=='latest'?{end:el('to').value}:{}),...(mode==='period'?{start:el('from').value}:{})});const data=await get('dashboard?'+params,controller.signal);if(token!==generation)return;report=data;render(data);el('message').textContent='Report ready · '+data.source.name+'. No source records were changed.';await exportReminder(data.source.name,token,controller.signal);}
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
 el('category').onchange=load;
 el('refresh').onclick=window.loadQaqcDashboard;
 el('print').onclick=()=>{if(!report)return;document.getElementById('qd-print-document')?.remove();const print=document.createElement('div');print.id='qd-print-document';print.innerHTML=el('report').innerHTML;document.body.append(print);document.body.classList.add('qd-printing');window.print();};
 window.addEventListener('afterprint',()=>document.body.classList.remove('qd-printing'));
 const previous=triggerPageLoad;triggerPageLoad=function(page){previous(page);if(page==='qaqc-dashboard')window.loadQaqcDashboard();};
})();
