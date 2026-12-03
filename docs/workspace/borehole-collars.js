(function(){
 'use strict';
 const el=id=>document.getElementById('mc-'+id),bl=id=>document.getElementById('bl-'+id);
 if(!el('rows'))return;
 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const display=value=>value===null||value===undefined||value===''?'—':/^\d{4}-\d{2}-\d{2}$/.test(String(value))?String(value).split('-').reverse().join('/'):String(value);
 let rows=[],columns=[],allColumns=[],offset=0,sort='Borehole',direction='asc',request=0,timer,controller,detailRow=null;
 el('site').innerHTML=window.ProjectSites?.options(null,true)||'<option value="">All sites</option>';
 function params(){return {site:el('site').value,campaign:el('campaign').value,search:el('search').value,
  start:el('start').value,end:el('end').value,exclude_historical:el('historical').checked,
  differences:el('differences').checked,offset,limit:100,sort,direction};}
 function syncSite(){bl('site').value=el('site').value;bl('scope').textContent='Shared borehole data · '+(el('site').selectedOptions[0]?.textContent||'All sites');}
 window.loadMasterCollars=async(reset=false)=>{
  if(reset)offset=0;
  const req=++request;controller?.abort();controller=new AbortController();const signal=controller.signal;
  clearTimeout(timer);syncSite();el('message').textContent='Reconciling borehole collars…';el('message').classList.remove('tracking-error');
  if(el('detail').open)el('detail').close();detailRow=null;el('rows').innerHTML='';
  el('prev').disabled=true;el('next').disabled=true;el('rows').setAttribute('aria-busy','true');
  const timeout=setTimeout(()=>controller?.signal===signal&&controller.abort(),60000);
  try{
   const response=await fetch(API+'/borehole-library/collars?'+new URLSearchParams(params()),{cache:'no-store',signal});
   const data=await response.json();if(!response.ok)throw Error(data.detail||'Collars could not be loaded.');if(req!==request)return;
   rows=data.rows;allColumns=data.columns;columns=el('all-columns').checked?allColumns:(data.default_columns||data.columns);
   const campaign=el('campaign').value;el('campaign').innerHTML='<option value="">All campaigns</option><option value="unassigned">Unassigned</option>'+data.campaigns.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+'</option>').join('');el('campaign').value=campaign;
   if(campaign&&el('campaign').value!==campaign){el('campaign').value='';await window.loadMasterCollars(true);return;}
   const summary=data.summary;
   el('summary').innerHTML=[[data.total,'Boreholes shown'],[summary.differences,'With field differences'],[summary.without_header,'Expected 1Point headers missing']].map(([n,label])=>'<div><strong>'+Number(n).toLocaleString()+'</strong><span>'+esc(label)+'</span></div>').join('');
   el('head').innerHTML='<tr>'+columns.map((c,i)=>'<th scope="col" aria-sort="'+(sort===c?(direction==='asc'?'ascending':'descending'):'none')+'"><button data-sort="'+i+'">'+esc(c)+(sort===c?(direction==='asc'?' ↑':' ↓'):'')+'</button></th>').join('')+'</tr>';
   el('rows').innerHTML=rows.map((row,i)=>'<tr>'+columns.map(c=>{
    const value=display(row.fields[c]),different=Boolean(row.conflicts[c]);
    return '<td'+(different?' class="mc-difference"':'')+' title="'+esc(different?'Different source values — open the borehole to review':row.provenance[c]?'From '+row.provenance[c]:'')+'">'+(c==='Borehole'?'<button class="mc-hole" data-row="'+i+'">'+esc(value)+'</button>':c==='Checks'&&row.fields[c]?'<button class="mc-check" data-row="'+i+'">'+esc(value)+'</button>':esc(value))+'</td>';
   }).join('')+'</tr>').join('')||'<tr><td colspan="'+columns.length+'">No boreholes match these filters.</td></tr>';
   el('message').textContent=Number(data.total).toLocaleString()+' boreholes · '+Number(summary.holes).toLocaleString()+' across all sites and campaigns you can access';
   el('page').textContent=data.total?(offset+1)+'–'+(offset+rows.length)+' of '+data.total.toLocaleString():'0 boreholes';
   el('prev').disabled=offset===0;el('next').disabled=offset+rows.length>=data.total;
  }catch(error){if(req===request){el('rows').innerHTML='';el('summary').innerHTML='';el('page').textContent='';el('message').textContent=error.name==='AbortError'?'Loading took too long. Use Refresh to retry.':error.message;el('message').classList.add('tracking-error');}}
  finally{clearTimeout(timeout);if(req===request)el('rows').removeAttribute('aria-busy');}
 };
 function detail(index){
  const row=rows[index];if(!row)return;detailRow=row;
  el('detail-title').textContent=row.fields.Borehole;el('detail-subtitle').textContent=row.fields.Site+' · '+row.fields.Campaign;
  const values=allColumns.filter(c=>!['Borehole','Site','Campaign','Checks','Sources'].includes(c));
  el('detail-body').innerHTML=(row.fields.Checks?'<p class="mc-review-note">'+esc(row.fields.Checks)+'</p>':'')+
   '<h3>Collar values</h3><div class="tracking-table-wrap"><table class="tracking-table"><thead><tr><th>Field</th><th>Displayed value</th><th>Source</th></tr></thead><tbody>'+values.map(c=>'<tr><th>'+esc(c)+'</th><td>'+esc(display(row.fields[c]))+'</td><td>'+esc(row.provenance[c]||'')+'</td></tr>').join('')+'</tbody></table></div>'+
   (Object.keys(row.conflicts).length?'<h3>Values to reconcile</h3><p>All values are retained. The table uses the source priority shown below it.</p><div class="tracking-table-wrap"><table class="tracking-table"><thead><tr><th>Field</th><th>Values by source</th></tr></thead><tbody>'+Object.entries(row.conflicts).map(([c,vs])=>'<tr><th>'+esc(c)+'</th><td>'+vs.map(v=>esc(display(v.value))+' <small>('+esc(v.source)+')</small>').join('<br>')+'</td></tr>').join('')+'</tbody></table></div>':'')+
   '<h3>Linked records</h3><div class="mc-source-list">'+row.sources.map(s=>'<article><strong>'+esc(s.source)+'</strong><span>'+esc(s.filename||s.contractor||'')+'</span><small>'+esc([s.campaign,s.borehole?'Source hole: '+s.borehole:'',s.site_id?'Source site: '+s.site_id:'',s.matched_by_site_id?'Matched by '+s.matched_by_site_id:'',s.version?'1Point version '+s.version:'',s.source_row?'Row '+s.source_row:'',s.activities?s.activities+' activity rows':'',s.first_date?display(s.first_date)+' – '+display(s.last_date):''].filter(Boolean).join(' · '))+'</small></article>').join('')+'</div>';
  el('datasets').disabled=!row.fields['1Point versions'];el('datasets').textContent=row.fields['1Point versions']?'Open detailed datasets':'No imported detail rows';
  el('detail').showModal();
 }
 el('rows').onclick=e=>{const b=e.target.closest('[data-row]');if(b)detail(Number(b.dataset.row));};
 el('close').onclick=()=>el('detail').close();
 el('datasets').onclick=()=>{if(!detailRow)return;el('detail').close();const imported=detailRow.sources.find(s=>s.source==='1Point');window.showBoreholeDatasets({hole:imported?.borehole||detailRow.fields.Borehole,site:detailRow.fields.Site==='Unassigned'?'unassigned':detailRow.fields.Site});};
 el('head').onclick=e=>{const b=e.target.closest('[data-sort]');if(!b)return;const column=columns[Number(b.dataset.sort)];direction=sort===column&&direction==='asc'?'desc':'asc';sort=column;window.loadMasterCollars(true);};
 for(const id of ['site','campaign','start','end','historical','differences','all-columns'])el(id).onchange=()=>window.loadMasterCollars(true);
 el('search').oninput=()=>{clearTimeout(timer);timer=setTimeout(()=>window.loadMasterCollars(true),250);};
 el('prev').onclick=()=>{offset=Math.max(0,offset-100);window.loadMasterCollars();};el('next').onclick=()=>{offset+=100;window.loadMasterCollars();};
 el('export').onclick=async()=>{
  el('export').disabled=true;el('message').textContent='Preparing the filtered collar table…';
  try{
   const response=await fetch(API+'/borehole-library/collars?'+new URLSearchParams({...params(),export:true}),{cache:'no-store'});
   if(!response.ok){const error=await response.json();throw Error(error.detail||'Export failed.');}
   const blob=await response.blob(),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='DrillOps - Borehole collars.xlsx';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
   el('message').textContent='Collar table downloaded. Use Export 1Point workbook for the original import format.';
  }catch(error){el('message').textContent=error.message;}
  finally{el('export').disabled=false;}
 };
})();
