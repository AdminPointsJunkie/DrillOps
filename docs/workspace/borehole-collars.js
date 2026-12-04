(function(){
 'use strict';
 const el=id=>document.getElementById('mc-'+id),bl=id=>document.getElementById('bl-'+id);
 if(!el('rows'))return;
 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const display=value=>value===null||value===undefined||value===''?'—':/^\d{4}-\d{2}-\d{2}$/.test(String(value))?String(value).split('-').reverse().join('/'):String(value);
 let rows=[],columns=[],allColumns=[],offset=0,sort='Borehole',direction='asc',request=0,timer,controller,detailRow=null;
 let editor=null,saving=false,undoRow=null,totalCount=0,categories=['Exploration','Gas Riser','SIS','Service Hole','Other'];
 let fieldOptions={};
 el('site').innerHTML=window.ProjectSites?.options(null,true)||'<option value="">All sites</option>';
 const linkParams=new URLSearchParams(location.search);if(linkParams.has('hole')){el('search').value=linkParams.get('hole');el('category').value='';}if(linkParams.has('site'))el('site').value=linkParams.get('site');
 function params(){return {site:el('site').value,search:el('search').value,
  start:el('start').value,end:el('end').value,exclude_historical:el('historical').checked,
  differences:el('differences').checked,removed:el('removed').checked,category:el('category').value,offset,limit:100,sort,direction};}
 function syncSite(){bl('site').value=el('site').value;bl('scope').textContent='Shared borehole data · '+(el('site').selectedOptions[0]?.textContent||'All sites');}
 window.loadMasterCollars=async(reset=false,afterSave=false)=>{
  if(saving&&!afterSave)return false;
  if(editor)cancelEdit();
  if(reset)offset=0;
  const wrap=el('rows').closest('.mc-table-wrap'),scroll=[wrap.scrollLeft,wrap.scrollTop];
  const req=++request;controller?.abort();controller=new AbortController();const signal=controller.signal;
  clearTimeout(timer);syncSite();el('message').textContent='Reconciling borehole collars…';el('message').classList.remove('tracking-error');
  if(el('detail').open)el('detail').close();detailRow=null;el('rows').innerHTML='';
  el('prev').disabled=true;el('next').disabled=true;el('rows').setAttribute('aria-busy','true');
  const timeout=setTimeout(()=>controller?.signal===signal&&controller.abort(),60000);
  try{
   const response=await fetch(API+'/borehole-library/collars?'+new URLSearchParams(params()),{cache:'no-store',signal});
   const data=await response.json();if(!response.ok)throw Error(data.detail||'Collars could not be loaded.');if(req!==request)return;
   rows=data.rows;totalCount=data.total;allColumns=data.columns;columns=el('all-columns').checked?allColumns:(data.default_columns||data.columns);
   categories=data.categories||categories;
   fieldOptions=data.field_options||{};
   if(offset&&offset>=data.total){offset=Math.max(0,Math.floor((data.total-1)/100)*100);return await window.loadMasterCollars(false,afterSave);}
   const summary=data.summary;
   el('summary').innerHTML=[[data.total,el('removed').checked?'Removed rows':'Boreholes'],[summary.differences,'With differences'],[summary.without_header,'Expected headers missing']].map(([n,label])=>'<div><strong>'+Number(n).toLocaleString()+'</strong><span>'+esc(label)+'</span></div>').join('');
   el('head').innerHTML='<tr>'+columns.map((c,i)=>'<th scope="col" aria-sort="'+(sort===c?(direction==='asc'?'ascending':'descending'):'none')+'"><button data-sort="'+i+'">'+esc(c)+(sort===c?(direction==='asc'?' ↑':' ↓'):'')+'</button></th>').join('')+'<th class="mc-row-action" scope="col"><span class="bl-sr-only">Remove or restore</span></th></tr>';
   el('rows').innerHTML=rows.map((row,i)=>'<tr>'+columns.map(c=>{
    const value=display(row.fields[c]),different=Boolean(row.conflicts[c]),editable=!row.removed&&row.editable_columns?.includes(c);
    const tip=(different?'Different source values — open the borehole to review. ':row.provenance[c]?'From '+row.provenance[c]+'. ':'')+(editable?'Double-click or press Enter to edit.':'Read-only.');
    return '<td data-cell="'+i+'" data-column="'+columns.indexOf(c)+'" tabindex="0" aria-readonly="'+!editable+'" class="'+(different?'mc-difference ':'')+(editable?'mc-editable ':'')+(row.saved_columns?.[c]?'mc-saved':'')+'" title="'+esc(tip)+'">'+(c==='Borehole'?'<button class="mc-hole" data-row="'+i+'">'+esc(value)+'</button>':c==='Checks'&&row.fields[c]?'<button class="mc-check" data-row="'+i+'">'+esc(value)+'</button>':esc(value))+'</td>';
   }).join('')+'<td class="mc-row-action">'+(row.writable?'<button class="mc-remove" data-remove="'+i+'" title="'+(row.removed?'Restore row':'Remove row from collar table')+'" aria-label="'+(row.removed?'Restore ':'Remove ')+esc(row.fields.Borehole)+'">'+(row.removed?'↶':'×')+'</button>':'')+'</td></tr>').join('')||'<tr><td colspan="'+(columns.length+1)+'">No boreholes match these filters.</td></tr>';
   wrap.scrollLeft=scroll[0];wrap.scrollTop=reset?0:scroll[1];
   el('message').textContent=Number(data.total).toLocaleString()+' boreholes · '+Number(summary.holes).toLocaleString()+' across all sites and campaigns you can access';
   el('page').textContent=data.total?(offset+1)+'–'+(offset+rows.length)+' of '+data.total.toLocaleString():'0 boreholes';
   el('prev').disabled=offset===0;el('next').disabled=offset+rows.length>=data.total;
   return true;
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
 function status(message,error=false){el('save-status').textContent=message;el('save-status').classList.toggle('tracking-error',error);}
 function setSaving(on){saving=on;document.querySelectorAll('.mc-toolbar input,.mc-toolbar select,.mc-options input,.mc-options button,.bl-actions button,.mc-view-tabs button,#mc-head button,#mc-prev,#mc-next,#mc-undo').forEach(c=>{if(on){c.dataset.wasDisabled=String(c.disabled);c.disabled=true;}else if(c.dataset.wasDisabled!==undefined){c.disabled=c.dataset.wasDisabled==='true';delete c.dataset.wasDisabled;}});if(!on){el('prev').disabled=offset===0;el('next').disabled=offset+rows.length>=totalCount;}}
 function focusCell(r,c){el('rows').querySelector('[data-cell="'+r+'"][data-column="'+c+'"]')?.focus({preventScroll:false});}
 function cancelEdit(){if(!editor)return;const e=editor;editor=null;e.td.textContent=display(e.row.fields[e.column]);e.td.classList.remove('mc-editing');e.td.focus();}
 function nextCell(r,c,key,shift){
  if(key==='Enter')return [Math.max(0,Math.min(rows.length-1,r+(shift?-1:1))),c];
  if(key==='Tab'){let next=r*columns.length+c+(shift?-1:1);return [Math.max(0,Math.min(rows.length-1,Math.floor(next/columns.length))),(next+columns.length)%columns.length];}
  return [r,c];
 }
 async function patch(path,body){
  const signal=AbortSignal.timeout(120000);
  const response=await fetch(API+'/borehole-library/collars/'+path,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal});
  const data=await response.json();if(!response.ok)throw Error(typeof data.detail==='string'?data.detail:'Could not save this change.');return data;
 }
 async function commitEdit(key='',shift=false){
  if(!editor||saving)return;
  const e=editor,value=e.input.value,destination=nextCell(e.r,e.c,key,shift),target=rows[destination[0]],targetColumn=columns[destination[1]];
  if(value===e.original&&!e.row.conflicts[e.column]){cancelEdit();if(key)focusCell(...destination);return;}
  setSaving(true);e.input.disabled=true;status('Saving '+e.row.fields.Borehole+' · '+e.column+'…');
  try{
   await patch('cell',{site:e.row.fields.Site,borehole:e.row.fields.Borehole,column:e.column,value:value===''?null:value,expected_token:e.row.cell_tokens[e.column]});
   editor=null;const ok=await window.loadMasterCollars(false,true);
   status(ok?'Saved · differences and counts refreshed.':'Saved, but the table could not refresh. Use Refresh to check the result.',!ok);
   if(ok){const index=rows.findIndex(r=>r.fields.Borehole===target.fields.Borehole&&r.fields.Site===target.fields.Site);if(index>=0)focusCell(index,columns.indexOf(targetColumn));}
  }catch(error){status(error.name==='TimeoutError'?'Save timed out. Refresh to check whether it was saved before retrying.':error.message,true);e.input.disabled=false;e.input.focus();}
  finally{setSaving(false);}
 }
 function beginEdit(td,initial){
  if(saving||editor)return;
  const r=Number(td.dataset.cell),c=Number(td.dataset.column),row=rows[r],column=columns[c];
  if(!row||row.removed||!row.editable_columns?.includes(column))return;
  const choices=column==='Hole category'?categories:fieldOptions[column];
  const input=document.createElement(choices?'select':'input'),original=row.fields[column]==null?'':display(row.fields[column]);
  if(choices)input.innerHTML=[...new Set([...choices,original])].map(c=>'<option>'+esc(c)+'</option>').join('');
  input.value=initial===undefined?original:initial;input.setAttribute('aria-label','Edit '+column+' for '+row.fields.Borehole);input.autocomplete='off';
  editor={td,input,row,column,r,c,original};td.classList.add('mc-editing');td.replaceChildren(input);input.focus();if(initial===undefined&&input.select)input.select();
  input.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();cancelEdit();}else if(e.key==='Enter'||e.key==='Tab'){e.preventDefault();e.stopPropagation();commitEdit(e.key,e.shiftKey);}};
  input.onblur=()=>commitEdit();
 }
 async function removeRow(row,removed){
  if(saving)return;if(editor)cancelEdit();setSaving(true);status((removed?'Removing ':'Restoring ')+row.fields.Borehole+'…');
  try{
   const result=await patch('row',{site:row.fields.Site,borehole:row.fields.Borehole,removed,expected_token:row.row_token});
   undoRow=removed?{...row,row_token:result.row_token}:null;el('undo').hidden=!undoRow;
   const ok=await window.loadMasterCollars(false,true);status(row.fields.Borehole+(removed?' removed from the collar table.':' restored.')+(ok?' Checks refreshed.':' Refresh to reload the table.'),!ok);
  }catch(error){status(error.message,true);}finally{setSaving(false);}
 }
 el('undo').onclick=()=>undoRow&&removeRow(undoRow,false);
 el('rows').onclick=e=>{if(saving)return;const remove=e.target.closest('[data-remove]');if(remove){removeRow(rows[Number(remove.dataset.remove)],!rows[Number(remove.dataset.remove)].removed);return;}const b=e.target.closest('[data-row]');if(b)detail(Number(b.dataset.row));};
 el('rows').ondblclick=e=>{const td=e.target.closest('[data-cell]');if(td)beginEdit(td);};
 el('rows').onkeydown=e=>{if(editor||saving||e.target.closest('button'))return;const td=e.target.closest('[data-cell]');if(!td)return;const r=Number(td.dataset.cell),c=Number(td.dataset.column);
  if(e.key==='Enter'||e.key==='F2'){e.preventDefault();beginEdit(td);}
  else if(e.key.startsWith('Arrow')){e.preventDefault();focusCell(Math.max(0,Math.min(rows.length-1,r+(e.key==='ArrowDown'?1:e.key==='ArrowUp'?-1:0))),Math.max(0,Math.min(columns.length-1,c+(e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:0))));}
  else if(e.key.length===1&&!e.ctrlKey&&!e.metaKey&&!e.altKey){e.preventDefault();beginEdit(td,e.key);}
 };
 el('close').onclick=()=>el('detail').close();
 el('datasets').onclick=()=>{if(!detailRow)return;el('detail').close();const imported=detailRow.sources.find(s=>s.source==='1Point');window.showBoreholeDatasets({hole:imported?.borehole||detailRow.fields.Borehole,site:detailRow.fields.Site==='Unassigned'?'unassigned':detailRow.fields.Site});};
 el('head').onclick=e=>{const b=e.target.closest('[data-sort]');if(!b)return;const column=columns[Number(b.dataset.sort)];direction=sort===column&&direction==='asc'?'desc':'asc';sort=column;window.loadMasterCollars(true);};
 for(const id of ['site','start','end','historical','differences','all-columns','removed','category'])el(id).onchange=()=>window.loadMasterCollars(true);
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
