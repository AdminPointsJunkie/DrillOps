(function(){
 'use strict';
 const el=id=>document.getElementById('cad-'+id);if(!el('run'))return;
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const params=new URLSearchParams(location.hash.slice(1)),port=Number(params.get('cad-runner')),key=params.get('cad-key')||'';
 let bridge=Number.isInteger(port)&&port>=1024&&port<=65535&&port!==8000&&/^[A-Za-z0-9_-]{43,128}$/.test(key)?{url:'http://127.0.0.1:'+port,key}:null;
 if(params.has('cad-key'))history.replaceState(null,'',location.pathname+location.search);
 let timer=null,busy=false,stopped=false,companyId='',lastSynced='',current=null,autoSync=Boolean(bridge),generation=0,historyGeneration=0;
 const receipt=run=>(company()?.id||'')+':'+run;
 function company(){try{return window.dataCompany?.()||null;}catch(_){return null;}}
 function message(text,error=false){el('message').textContent=text;el('message').classList.toggle('tracking-error',error);}
 function buttons(){el('connect').disabled=busy||!bridge;el('run').disabled=busy||!bridge||current?.state==='running';el('sync').disabled=busy||!bridge||current?.state!=='complete';}
 async function local(path,method='GET',body){
  if(!bridge)throw Error('Open the Windows checker and choose Open DrillOps to connect it.');
  if(method==='POST'&&body===undefined)body={};
  let r;try{r=await fetch(bridge.url+path,{method,credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',cache:'no-store',signal:AbortSignal.timeout(20000),headers:{Authorization:'Bearer '+bridge.key,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});}
  catch(e){throw Error('The Windows checker could not be reached. Keep it open and allow this site to connect to your local device when the browser asks.');}
  const data=await r.json();if(!r.ok)throw Error(data.error||data.message||'The Windows checker rejected this request. Reconnect from the EXE.');return data;
 }
 async function api(path,options={}){const r=await fetch(API+path,{cache:'no-store',...options});const data=await r.json();if(!r.ok)throw Error(typeof data.detail==='string'?data.detail:'DrillOps could not save the audit.');return data;}
 function sameCompany(){const c=company();if(!c?.id)throw Error('Choose a company in DrillOps first.');if(companyId&&companyId!==c.id)throw Error('The selected company changed. Press Connect checker to confirm the new company before syncing.');companyId=c.id;return c;}
 function checklist(status={}){
  const complete=status.state==='complete'&&Boolean(status.run_id),summary=status.summary||{};
  const profile=status.profile||summary.profile,gasReference=profile==='carborough'?'Weighted-average gas available':profile==='ironbark'?'Highest gas sample available':'Site-specific gas reference available';
  const checks=[['Source freshness & local copies','all'],['Final pickup details','collar'],['Master collar IDs & duplicates','collar'],['Master XYZ vs final survey','collar'],['CAD collar XYZ vs final survey','collar'],['CAD bore labels & positions','collar'],[gasReference,'gas'],['Gas sample coverage (minimum 3)','gas'],['Register maximum vs samples','gas'],['CAD gas value vs register','gas'],['Gas label positions & ambiguity','gas'],['Coal seam roof elevation','tails'],['Coal seam roof depth','tails'],['Coal seam thickness','tails'],['Intersection point easting','tails'],['Intersection point northing','tails'],['Intersection point elevation','tails'],['Report verification & evidence','all']];
  el('checklist').innerHTML=checks.map(([label,group])=>{
   const applicable=group==='all'||Number(summary[group]?.total)>0,done=complete&&applicable;
   const state=done?'Performed':group==='tails'&&summary.tails?.supported===false?'Not configured':complete&&group==='tails'&&!summary.tails?'Not checked':complete?'No applicable records':'Not yet completed';
   return '<li class="'+(done?'done':'pending')+'" aria-label="'+esc(label+': '+state)+'"><span aria-hidden="true">'+(done?'✓':complete?'–':'□')+'</span>'+esc(label)+'</li>';
  }).join('');
 }
 function render(status){
  current=status;el('state').textContent=status.state==='complete'?'Audit complete':status.state==='running'?'Checking sources':status.state==='failed'?'Audit failed':'Checker connected';
  el('site').textContent=(status.site||status.summary?.site||'Ironbark No.1')+' · Collars, gas annotations and coal seam intersections';
  const progress=Number(status.progress);el('progress').value=Number.isFinite(progress)?Math.max(0,Math.min(100,progress)):status.state==='complete'?100:0;
  el('progress').hidden=!['running','complete'].includes(status.state);
  const summary=status.summary||{};el('summary').innerHTML=['collar','gas','tails'].filter(k=>summary[k]).map(k=>{
   const s=summary[k],total=Number(s.total)||0,passed=Number(s.passed)||0,percent=total?Math.round(passed/total*100):0;
   const label={collar:'Collars passed',gas:'Gas annotations passed',tails:'Coal seam / tails passed'}[k];
   if(s.supported===false)return '<div class="cad-result"><div><strong>Not configured</strong><span>'+esc(label)+'</span></div></div>';
   return '<div class="cad-result"><div class="cad-mini-ring" style="--cad-percent:'+percent+'%"><b>'+(total?percent+'%':'–')+'</b></div><div><strong>'+passed+' / '+total+'</strong><span>'+esc(label)+'</span><small>'+Number(s.exceptions||0)+' exceptions · '+Number(s.review||0)+' review'+(s.workbook_errors?' · '+Number(s.workbook_errors)+' workbook errors':'')+'</small></div></div>';
  }).join('');
  checklist(status);
   if(status.state==='complete'&&receipt(status.run_id)===lastSynced)el('state').textContent='Synced to DrillOps';
   else if(status.message)message(status.message,status.state==='failed');buttons();
 }
 async function historyList(){
  const cid=company()?.id,token=++historyGeneration;el('history').innerHTML='';
  try{const rows=await api('/project-registers/cad-audit/history');if(cid!==company()?.id||token!==historyGeneration)return;el('history').innerHTML=rows.length?'<table class="tracking-table"><thead><tr><th>Site</th><th>Audit</th><th>Imported</th><th>Checks</th><th>Sources</th></tr></thead><tbody>'+rows.map(r=>{
   const counts={};for(const value of Object.values(r.source_checks||{}))counts[value]=(counts[value]||0)+1;
   return '<tr><td>'+esc(r.site||'Ironbark No.1')+'</td><td>'+esc(r.audit_date?new Date(r.audit_date).toLocaleString('en-AU'):r.filename)+'</td><td>'+esc(new Date(r.created_at).toLocaleString('en-AU'))+'</td><td>'+esc(r.records)+(r.warnings?.length?' · '+r.warnings.length+' review notes':'')+'</td><td>'+esc(Object.entries(counts).map(([label,count])=>count+' '+label.toLowerCase()).join(' · '))+'</td></tr>';
  }).join('')+'</tbody></table>':'<p>No CAD audits synced in this company yet.</p>';}catch(e){if(cid===company()?.id&&token===historyGeneration)el('history').textContent=e.message;}
 }
 async function sync(){
  if(busy)return;const c=sameCompany(),requestedRun=current?.run_id;busy=true;buttons();message('Saving the verified CAD audit to '+c.name+'…');
  try{
   const bundle=await local('/bundle');sameCompany();
   const body=new FormData();for(const name of ['audit','metadata','verification','manifest']){
    if(typeof bundle[name]!=='string'||bundle[name].length>15*1024*1024)throw Error('The checker returned an incomplete or oversized audit bundle.');
    body.append(name,new Blob([bundle[name]],{type:'application/json'}),name+'.json');
   }
   body.append('fingerprints',JSON.stringify(bundle.fingerprints||{}));
   const result=await api('/project-registers/cad-audit',{method:'POST',body});if(c.id!==company()?.id)throw Error('The company changed while saving. Reconnect the checker to review this company.');
   const savedRun=result.run_id||requestedRun||'';lastSynced=c.id+':'+savedRun;
   const text='Saved to '+c.name+' · '+(result.site||current?.site||'Ironbark No.1')+' · '+result.records+' CAD checks. Borehole collars and QAQC trackers refreshed.'+(result.warnings?.length?'\n'+result.warnings.join('\n'):'');
   message(text);if(current?.run_id===savedRun)el('state').textContent='Synced to DrillOps';
   try{await local('/sync-result','POST',{ok:true,message:text.slice(0,1000),run_id:savedRun});}catch(_){}
   await historyList();window.dispatchEvent(new Event('drillops-cad-audit-synced'));await window.loadMasterCollars?.();
  }catch(e){autoSync=false;message(e.message,true);if(c.id===company()?.id)try{await local('/sync-result','POST',{ok:false,message:e.message.slice(0,1000),run_id:requestedRun||''});}catch(_){}throw e;}
  finally{busy=false;buttons();}
 }
 async function poll(){
  const token=++generation;clearTimeout(timer);if(!bridge||stopped)return;
  try{
   sameCompany();const status=await local('/status');if(token!==generation)return;sameCompany();render(status);
   if(status.state==='complete'&&autoSync&&status.run_id&&receipt(status.run_id)!==lastSynced){await sync();}
   if(token===generation&&!stopped)timer=setTimeout(poll,status.state==='running'?2000:5000);
  }catch(e){autoSync=false;message(e.message,true);el('state').textContent='Connection needs attention';buttons();}
 }
 el('connect').onclick=()=>{companyId=company()?.id||'';autoSync=true;stopped=false;poll();};
 el('run').onclick=async()=>{
  if(busy)return;try{sameCompany();busy=true;buttons();await local('/run','POST');autoSync=true;stopped=false;lastSynced='';}
  catch(e){message(e.message,true);return;}finally{busy=false;buttons();}await poll();
 };
 el('sync').onclick=()=>sync().catch(()=>{});
 const previous=window.loadDataImports;window.loadDataImports=async()=>{await previous?.();await historyList();if(bridge)await poll();else{el('state').textContent='Windows checker not connected';message('Open DrillOps CAD QAQC.exe, then choose Open DrillOps.');buttons();}};
 window.addEventListener('pagehide',()=>{stopped=true;clearTimeout(timer);generation++;});
 checklist();buttons();
})();
