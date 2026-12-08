(function(){
 'use strict';
 const el=id=>document.getElementById('op-'+id);if(!el('refresh'))return;
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const date=v=>v?new Date(v).toLocaleString('en-AU',{timeZone:'Australia/Brisbane'}):'Not yet prepared';
 const show=v=>v===null||v===undefined||v===''?'—':typeof v==='object'?JSON.stringify(v):String(v);
 let generation=0,controller=null,downloading=false,data=null,companyId='',initialSite=new URLSearchParams(location.search).get('site')||'';
 function company(){return window.dataCompany?.()?.id||'';}
 function status(text,error=false){el('status').textContent=text;el('status').classList.toggle('tracking-error',error);}
 function table(head,rows){return '<table class="tracking-table"><thead><tr>'+head.map(v=>'<th>'+esc(v)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(v=>'<td>'+esc(show(v))+'</td>').join('')+'</tr>').join('')+'</tbody></table>';}
 function render(value){
  data=value;
  const labels={changed_cells:'Saved cell changes',changed_holes:'Boreholes edited',collar_conflicts:'Unresolved collar fields',missing_headers:'Expected headers missing',new_samples:'Samples added'};
  el('counts').innerHTML=Object.entries(labels).map(([key,label])=>'<div><strong>'+Number(value.totals?.[key]||0).toLocaleString()+'</strong><span>'+label+'</span></div>').join('');
  el('libraries').innerHTML=value.libraries?.length?'<table class="tracking-table"><thead><tr><th>Site / imported 1Point file</th><th>Review</th><th>Weekly export</th><th></th></tr></thead><tbody>'+value.libraries.map((lib,i)=>{
   const last=lib.last_export_prepared_at,due=lib.next_export_due_at;
   const cadence=(last?'Prepared '+date(last)+(due?' · '+(Date.parse(due)<=Date.now()?'Due now':'Next due '+date(due)):''):'First export due')+(lib.new_import_since_export?' · New library imported since last export':'');
   return '<tr><td>'+esc(lib.site)+'<br><small>'+esc(lib.filename)+' · '+esc(date(lib.imported_at))+'</small></td><td>'+esc(lib.review_reasons?.length?lib.review_reasons.map(r=>r.message).join(' · '):'No reconciliation findings')+'</td><td>'+esc(cadence)+'</td><td><button class="btn-secondary" data-op-export="'+i+'" '+(!lib.can_download?'disabled':'')+'>Export 1Point workbook</button></td></tr>';
  }).join('')+'</tbody></table>':'<p>No published 1Point library is available. Import a workbook above.</p>';
  const issues=value.issues||{},blocks=[];
  for(const [key,label,head,mapper] of [
   ['changed_cells','Saved changes',['Site','Borehole / version','Sheet / row','Column','Imported','DrillOps'],r=>[r.site,r.borehole+' / '+r.version,r.sheet+' / '+r.source_row,r.column,r.imported_value,r.current_value]],
   ['collar_conflicts','Unresolved collar fields',['Site','Borehole','Field','Values'],r=>[r.site,r.borehole,r.column,r.values]],
   ['missing_headers','Expected headers missing',['Site','Borehole / version','Status','Finding'],r=>[r.site,r.borehole+(r.version?' / '+r.version:''),r.status,r.reason]],
   ['new_samples','Samples added',['Site','Borehole / version','Source row','Sample'],r=>[r.site,r.borehole+' / '+r.version,r.source_row,r.fields?.SampleNo||r.fields?.['Sample Number']||r.fields?.['Sample ID']||r.fields?.Sample||r.fields]]
  ]){if(issues[key]?.length)blocks.push('<h3>'+label+(value.truncated?.[key]?' · first '+issues[key].length+' shown':'')+'</h3>'+table(head,issues[key].map(mapper)));}
  el('findings').innerHTML=blocks.join('')||'<p>No reconciliation findings.</p>';
 }
 async function reconcile(){
  const cid=company();if(!cid)return;const token=++generation;controller?.abort();controller=new AbortController();
  if(companyId!==cid){companyId=cid;el('site').value='';data=null;el('counts').innerHTML='';el('libraries').innerHTML='';el('findings').innerHTML='';}
  status('Reconciling imported 1Point data with saved DrillOps records…');el('refresh').disabled=true;
  try{
   const response=await fetch(API+'/borehole-library/reconciliation?'+new URLSearchParams({site:el('site').value,limit:100}),{cache:'no-store',signal:controller.signal});
   const value=await response.json();if(token!==generation||cid!==company())return;if(!response.ok)throw Error(value.detail||'Reconciliation failed.');
   if(!el('site').value){const sites=[...new Set((value.libraries||[]).map(l=>l.site))];el('site').innerHTML='<option value="">All sites</option>'+sites.map(site=>'<option value="'+esc(site)+'">'+esc(site)+'</option>').join('');if(initialSite&&sites.includes(initialSite)){el('site').value=initialSite;initialSite='';return await reconcile();}initialSite='';}
   render(value);status('Checked '+date(value.generated_at)+'. Export preparation is tracked; upload to 1Point remains separate.');
  }catch(error){if(token===generation&&error.name!=='AbortError'){data=null;el('libraries').innerHTML='';el('counts').innerHTML='';el('findings').innerHTML='';status(error.message,true);}}
  finally{if(token===generation)el('refresh').disabled=false;}
 }
 el('libraries').addEventListener('click',async event=>{
  const button=event.target.closest('[data-op-export]');if(!button||downloading)return;
  const lib=data?.libraries?.[Number(button.dataset.opExport)],cid=company();if(!lib?.can_download||!cid||cid!==companyId)return;
  downloading=true;button.disabled=true;status('Preparing '+lib.site+' workbook in the original 1Point format…');
  try{
   const response=await fetch(API+'/borehole-library/export-workbook?'+new URLSearchParams({site:lib.site}),{cache:'no-store',signal:AbortSignal.timeout(600000)});
   if(!response.ok){const error=await response.json();throw Error(error.detail||'Export failed.');}
   const blob=await response.blob();if(cid!==company())return;
   const match=(response.headers.get('Content-Disposition')||'').match(/filename\*=UTF-8''([^;]+)/i);
   const link=document.createElement('a'),url=URL.createObjectURL(blob);link.href=url;link.download=match?decodeURIComponent(match[1]):lib.site+' - DrillOps.xlsx';document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
   await reconcile();status('Workbook prepared and download started for '+lib.site+'.');
  }catch(error){if(cid===company())status(error.name==='TimeoutError'?'Export took too long. Please retry.':error.message,true);}
  finally{downloading=false;button.disabled=false;}
 });
 el('refresh').onclick=reconcile;el('site').onchange=reconcile;
 const previous=window.loadDataImports;window.loadDataImports=async()=>{await previous?.();await reconcile();};
 window.addEventListener('pagehide',()=>{generation++;controller?.abort();});
})();
