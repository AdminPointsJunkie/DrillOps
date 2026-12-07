/* Editable source rows remain staged until the user imports a selection. */
window.createLmpStaging=function({api,encode,status,source,setBusy,reload,refreshView,clearSearch,rates,activityCodes}){
 const e=encode;
 let pages=[],drafts=new Map(),chosen=new Set(),group='essentials',includeImported=false,includeRemoved=false,key='',saving=false,addPage='';
 const groups={
  essentials:[['date','Date'],['operator','Operator'],['start','Start'],['end','Finish'],['task','Task'],['activity_code','Activity code'],['location_raw','Written location'],['site','Site'],['workstream','Workstream'],['hole_ids','Hole IDs'],['site_ids','Site IDs']],
  equipment:[['equipment_id','Call sign'],['equipment_type','Equipment'],['smu_start_raw','SMU start'],['smu_finish_raw','SMU finish'],['machine_hours','Machine h'],['labour_rate_id','Labour rate'],['labour_hours','Labour h'],['equipment_rate_id','Equipment rate'],['equipment_quantity','Equipment qty'],['chargeable','Chargeable'],['reviewed','Reviewed']],
  raw:[['time_in_raw','Written start'],['time_out_raw','Written finish'],['water_loads_raw','Water tally'],['water_loads','Loads'],['litres_per_load','L/load'],['standby_hours','Standby h'],['notes','Notes'],['review_note','Review note'],['date_raw','Written date'],['report_notes','Report notes']]
 };
 const numeric=new Set(['machine_hours','labour_hours','equipment_quantity','water_loads','litres_per_load','standby_hours']);
 const headers=new Set(['date','date_raw','report_notes']);
 const rowKey=(page,index)=>page.id+':'+index;
 const docFor=page=>drafts.get(page.id)?.document||page.document;
 const dirty=()=>drafts.size>0;
 function lockGrid(){document.querySelectorAll('.lmp-staging input,.lmp-staging textarea,.lmp-staging select,.lmp-staging button').forEach(control=>control.disabled=true);}
 function ingest(next,nextKey){
  if(key!==nextKey){pages=[];drafts.clear();chosen.clear();addPage='';key=nextKey;}
  pages=next.filter(p=>p.document&&Array.isArray(p.document.rows)).sort((a,b)=>String(a.filename||'').localeCompare(String(b.filename||''))||String(a.import_id||'').localeCompare(String(b.import_id||''))||Number(a.page_number)-Number(b.page_number)||String(a.id).localeCompare(String(b.id)));
  const available=new Set(pages.flatMap(p=>docFor(p).rows.map((r,i)=>!r.imported&&!r.removed&&p.can_edit?rowKey(p,i):'').filter(Boolean)));
  chosen=new Set([...chosen].filter(id=>available.has(id)));
 }
 function rows(search=''){
  const query=search.trim().toLowerCase();
  return pages.flatMap(page=>docFor(page).rows.map((row,index)=>({page,doc:docFor(page),row,index,id:rowKey(page,index)}))).filter(x=>(includeRemoved||!x.row.removed)&&(includeImported||!x.row.imported)&&(!query||[x.doc.date,x.doc.operator,...Object.values(x.row),x.page.filename].join(' ').toLowerCase().includes(query)));
 }
 function cell(x,field,label){
  const value=field==='site_ids'?[...new Set([x.row.site_ids,x.row.pad_ids].filter(Boolean).flatMap(value=>value.split(';').map(part=>part.trim()).filter(Boolean)))].join('; '):field==='report_notes'?x.doc.notes:headers.has(field)?x.doc[field]:field==='operator'?x.row.operator||x.doc.operator:x.row[field];
  const attrs=' data-page="'+e(x.page.id)+'" data-row="'+x.index+'" data-field="'+field+'" aria-label="Page '+x.page.page_number+' row '+(x.index+1)+' '+e(label)+'" '+(!x.page.can_edit?'disabled':'');
  let control;
  if(['chargeable','reviewed'].includes(field))control='<input type="checkbox"'+attrs+(value?' checked':'')+'>'+(field==='reviewed'?'<small>Confirms source details and activity times; rates may still need mapping.</small>':'');
  else if(field==='activity_code'){
   const codes=activityCodes(),activity=codes.find(item=>item.code===value),suggestion=codes.find(item=>item.code===x.row.suggested_activity_code);
   control='<select'+attrs+'><option value="">Unclassified</option>'+codes.map(item=>'<option value="'+e(item.code)+'"'+(item.code===value?' selected':'')+'>'+e(item.code+' · '+item.label)+'</option>').join('')+'</select><small data-activity-category>'+e(activity?activity.category.charAt(0).toUpperCase()+activity.category.slice(1):'Unclassified')+'</small>';
   if(!value&&suggestion)control+='<button type="button" class="lmp-activity-suggestion" data-lmp-suggest="'+e(suggestion.code)+'" data-page="'+e(x.page.id)+'" data-row="'+x.index+'" title="'+e(x.row.activity_suggestion_reason||'Check the task before accepting')+'" '+(!x.page.can_edit?'disabled':'')+'>Use suggestion: '+e(suggestion.label)+'</button>';
  }
  else if(field.endsWith('_rate_id'))control='<select'+attrs+'><option value="">Unmapped</option>'+rates().filter(r=>(r.group==='Labour')===(field==='labour_rate_id')).map(r=>'<option value="'+e(r.id)+'"'+(r.id===value?' selected':'')+'>'+e(r.name+' · $'+r.rate+'/'+r.unit)+'</option>').join('')+'</select>';
  else if(['task','notes','review_note','report_notes'].includes(field))control='<textarea'+attrs+' rows="2">'+e(value??'')+'</textarea>';
  else control='<input'+attrs+' type="'+(field==='date'?'date':numeric.has(field)?'number':'text')+'"'+(numeric.has(field)?' min="0" step="any"':'')+' value="'+e(value??'')+'" title="'+e(value??'')+'">';
  const raw=field==='start'?x.row.time_in_raw:field==='end'?x.row.time_out_raw:field==='date'?x.doc.date_raw:'';
  return '<td class="lmp-cell-'+field+'">'+control+(raw?'<small>Written: '+e(raw)+'</small>':'')+'</td>';
 }
 function html(search=''){
  const visible=rows(search),cols=group==='raw'?groups.raw:[...groups.essentials,...groups.equipment];
  const editable=pages.filter(page=>page.can_edit),available=editable.filter(page=>docFor(page).rows.length<100);
  if(!editable.some(page=>page.id===addPage))addPage='';
  if(!addPage&&available.length===1)addPage=available[0].id;
  const canAdd=available.some(page=>page.id===addPage);
  const addControls='<div class="lmp-add-row-controls"><label for="lmp-add-page">Add to source page</label><select id="lmp-add-page" '+(!available.length||saving?'disabled':'')+'><option value="">Choose a source page…</option>'+editable.map(page=>'<option value="'+e(page.id)+'" '+(page.id===addPage?'selected ':'')+(docFor(page).rows.length>=100?'disabled':'')+'>'+e([page.filename,'Page '+page.page_number,docFor(page).date||'Date needs review',docFor(page).operator].filter(Boolean).join(' · '))+(docFor(page).rows.length>=100?' · 100-row limit':'')+'</option>').join('')+'</select><button type="button" class="btn-primary" id="lmp-add-row" '+(!canAdd||saving?'disabled':'')+'>Add row</button><small>'+(available.length?'New rows use the selected page’s date and stay in draft until imported.':editable.length?'Each source page has reached the 100-row limit.':pages.length?'Editor access is required to add rows.':'Upload and extract a PDF to add rows to a source page.')+'</small></div>';
  return '<section class="lmp-staging"><div class="lmp-stage-toolbar"><div><h2>Review before import</h2><p>Add a missing activity below · Tab to move · Hover a row to remove it.</p></div><div class="lmp-stage-actions"><button class="btn-ghost" id="lmp-save-drafts" '+(!dirty()||saving?'disabled':'')+'>Save draft edits</button><button class="btn-ghost" id="lmp-discard-drafts" '+(!dirty()||saving?'disabled':'')+'>Discard draft edits</button><button class="btn-primary" id="lmp-import-selection" '+(!chosen.size||saving?'disabled':'')+'>Import selected rows ('+chosen.size+')</button></div></div>'+addControls+'<div class="lmp-stage-groups">'+[['essentials','Work & equipment'],['raw','Water & raw details']].map(([id,label])=>'<button class="btn-ghost" data-lmp-group="'+id+'" aria-pressed="'+(group===id)+'">'+label+'</button>').join('')+'<label><input id="lmp-include-removed" type="checkbox" '+(includeRemoved?'checked':'')+'> Show removed rows</label><label><input id="lmp-include-imported" type="checkbox" '+(includeImported?'checked':'')+'> Include imported rows</label></div><p id="lmp-draft-status" role="status">'+(dirty()?drafts.size+' pages have unsaved edits.':'Draft edits are separate from importing. Unresolved costs can be reviewed later.')+'</p><div class="lmp-grid-scroll"><table class="lmp-edit-grid"><thead><tr><th><input id="lmp-select-visible" type="checkbox" aria-label="Select visible staged rows" '+(visible.some(x=>!x.row.imported&&!x.row.removed&&x.page.can_edit)&&visible.filter(x=>!x.row.imported&&!x.row.removed&&x.page.can_edit).every(x=>chosen.has(x.id))?'checked':'')+'></th><th>Source / status</th>'+cols.map(([,label])=>'<th>'+e(label)+'</th>').join('')+'<th>Review issues</th></tr></thead><tbody>'+visible.map(x=>'<tr data-stage-id="'+e(x.id)+'"><td><input type="checkbox" data-lmp-select="'+e(x.id)+'" aria-label="Select page '+x.page.page_number+' row '+(x.index+1)+'" '+(chosen.has(x.id)?'checked':'')+' '+(x.row.imported||x.row.removed||!x.page.can_edit?'disabled':'')+'></td><td class="lmp-stage-source"><button class="btn-ghost" data-lmp-source="'+e(x.page.id)+'">Page '+x.page.page_number+' · row '+(x.index+1)+'</button><small>'+e(x.row.removed?'Removed':x.row.imported?'Imported':'Staged')+'</small>'+(!x.row.imported&&x.page.can_edit?'<button type="button" class="lmp-row-remove" data-lmp-remove="'+e(x.id)+'" title="'+(x.row.removed?'Restore':'Remove')+' row" aria-label="'+(x.row.removed?'Restore':'Remove')+' page '+x.page.page_number+' row '+(x.index+1)+'">'+(x.row.removed?'&#8630;':'&minus;')+'</button>':'')+'</td>'+cols.map(([field,label])=>cell(x,field,label)).join('')+'<td class="lmp-stage-issues"><details><summary>'+((x.row.issues||[]).length)+' issues</summary>'+e((x.row.issues||[]).join(' · '))+'</details></td></tr>').join('')+'</tbody></table></div>'+(!visible.length?'<p class="lmp-empty">No staged rows match. Upload a PDF or include imported rows to edit existing records.</p>':'')+'</section>';
 }
 function bind(host,search=''){
  const draw=()=>{host.innerHTML=html(search);bind(host,search);};
  const counters=()=>{const save=host.querySelector('#lmp-save-drafts'),importer=host.querySelector('#lmp-import-selection');save.disabled=!dirty()||saving;host.querySelector('#lmp-discard-drafts').disabled=!dirty()||saving;importer.disabled=!chosen.size||saving;importer.textContent='Import selected rows ('+chosen.size+')';host.querySelector('#lmp-draft-status').textContent=dirty()?drafts.size+' pages have unsaved edits.':'Draft edits saved. Select rows to import.';reportImportBusy=saving||dirty();};
  host.querySelectorAll('[data-lmp-group]').forEach(b=>b.onclick=()=>{group=b.dataset.lmpGroup;draw();});
  host.querySelector('#lmp-add-page').onchange=event=>{addPage=event.target.value;host.querySelector('#lmp-add-row').disabled=!addPage||saving;};
  host.querySelector('#lmp-add-row').onclick=()=>{
   if(saving)return;
   const page=pages.find(page=>page.id===addPage);if(!page?.can_edit||docFor(page).rows.length>=100)return;
   if(!drafts.has(page.id))drafts.set(page.id,{id:page.id,revision:page.revision,document:structuredClone(page.document)});
   const doc=docFor(page),index=doc.rows.length;
   doc.rows.push({task:'',operator:'',start:'',end:'',activity_code:'',chargeable:true,reviewed:false,imported:false,removed:false});
   group='essentials';search='';clearSearch?.();reportImportBusy=true;refreshView();
   const input=host.querySelector('[data-field="task"][data-page="'+page.id+'"][data-row="'+index+'"]');
   input?.scrollIntoView({block:'nearest',inline:'center'});input?.focus({preventScroll:true});
   host.querySelector('#lmp-draft-status').textContent='Added row '+(index+1)+' to '+page.filename+' · page '+page.page_number+'. Enter the activity, then save draft edits or select the row to import.';
  };
  host.querySelector('#lmp-include-removed').onchange=event=>{includeRemoved=event.target.checked;draw();};
  host.querySelector('#lmp-include-imported').onchange=event=>{includeImported=event.target.checked;draw();};
  host.querySelector('#lmp-select-visible').onchange=event=>{rows(search).filter(x=>!x.row.imported&&!x.row.removed&&x.page.can_edit).forEach(x=>event.target.checked?chosen.add(x.id):chosen.delete(x.id));draw();};
  host.querySelectorAll('[data-lmp-select]').forEach(input=>input.onchange=()=>{input.checked?chosen.add(input.dataset.lmpSelect):chosen.delete(input.dataset.lmpSelect);counters();});
  host.querySelectorAll('[data-lmp-source]').forEach(button=>button.onclick=()=>source(button.dataset.lmpSource));
  host.querySelectorAll('[data-lmp-remove]').forEach(button=>button.onclick=()=>{
   if(saving)return;
   const x=rows(search).find(x=>x.id===button.dataset.lmpRemove);if(!x?.page.can_edit||x.row.imported)return;
   const removed=!x.row.removed;
   if(!drafts.has(x.page.id))drafts.set(x.page.id,{id:x.page.id,revision:x.page.revision,document:structuredClone(x.page.document)});
   drafts.get(x.page.id).document.rows[x.index].removed=removed;chosen.delete(x.id);reportImportBusy=true;draw();
   host.querySelector('#lmp-draft-status').textContent='Row '+(removed?'removed':'restored')+'. Save draft edits to keep this change; Show removed rows to restore.';
   host.querySelector('#lmp-include-removed').focus();
  });
  const resize=input=>{input.style.height='auto';input.style.height=(input.scrollHeight+2)+'px';};
  host.querySelectorAll('textarea').forEach(resize);
  host.lmpResizeObserver?.disconnect();
  if(window.ResizeObserver){const widths=new WeakMap();host.lmpResizeObserver=new ResizeObserver(entries=>entries.forEach(({target,contentRect})=>{if(widths.get(target)!==contentRect.width){widths.set(target,contentRect.width);resize(target);}}));host.querySelectorAll('textarea').forEach(input=>host.lmpResizeObserver.observe(input));}
  host.querySelectorAll('[data-field]').forEach(input=>input.oninput=()=>{
   if(saving)return;
   if(input.tagName==='TEXTAREA')resize(input);
   const page=pages.find(p=>p.id===input.dataset.page);if(!page?.can_edit)return;
   if(!drafts.has(page.id))drafts.set(page.id,{id:page.id,revision:page.revision,document:structuredClone(page.document)});
   const doc=drafts.get(page.id).document,field=input.dataset.field,value=input.type==='checkbox'?input.checked:numeric.has(field)?(input.value===''?null:input.value):input.value;
   if(headers.has(field)){doc[field==='report_notes'?'notes':field]=value;host.querySelectorAll('[data-page="'+page.id+'"][data-field="'+field+'"]').forEach(el=>{if(el!==input)el.value=value;});}
   else {doc.rows[Number(input.dataset.row)][field]=value;if(field==='site_ids')doc.rows[Number(input.dataset.row)].pad_ids=value;}
   if(field==='task'){
    doc.rows[Number(input.dataset.row)].suggested_activity_code='';doc.rows[Number(input.dataset.row)].activity_suggestion_reason='';
    input.closest('tr').querySelector('[data-lmp-suggest]')?.remove();
   }
   if(field==='activity_code'){
    const activity=activityCodes().find(item=>item.code===value);
    input.parentElement.querySelector('[data-activity-category]').textContent=activity?activity.category.charAt(0).toUpperCase()+activity.category.slice(1):'Unclassified';
    input.parentElement.querySelector('[data-lmp-suggest]')?.remove();
   }
   counters();
  });
  host.querySelectorAll('[data-lmp-suggest]').forEach(button=>button.onclick=()=>{if(saving)return;const input=button.parentElement.querySelector('[data-field=activity_code]');if(input.disabled)return;input.value=button.dataset.lmpSuggest;input.dispatchEvent(new Event('input',{bubbles:true}));});
  host.querySelector('#lmp-discard-drafts').onclick=async()=>{if(saving)return;drafts.clear();reportImportBusy=false;await reload();status('Discarded unsaved grid edits. Saved records are unchanged.');};
  host.querySelector('#lmp-save-drafts').onclick=()=>save(false);
  host.querySelector('#lmp-import-selection').onclick=()=>save(true);
  if(saving)lockGrid();
 }
 async function save(importSelected){
  if(saving||(!dirty()&&!importSelected))return;saving=true;setBusy(true);lockGrid();status(importSelected?'Saving edits and importing selected rows…':'Saving draft edits…');
  try{
   if(dirty()){
    const saved=await api('/staging/save',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({pages:[...drafts.values()]})});
    for(const update of saved.pages){const draft=drafts.get(update.id);if(draft&&draft.document.rows.length!==update.document.rows.length)throw new Error('Added rows were not saved by the server. Please retry after refreshing the application.');}
    for(const update of saved.pages){const draft=drafts.get(update.id);if(draft?.document.rows.some((row,index)=>!!row.removed!==!!update.document.rows[index]?.removed))throw new Error('Row removal was not saved by the server. Please retry after refreshing the application.');}
    for(const update of saved.pages){const page=pages.find(p=>p.id===update.id);if(page)Object.assign(page,update);drafts.delete(update.id);}
   }
   let count=0;
   if(importSelected){
    const selection=pages.map(page=>({id:page.id,revision:page.revision,row_indices:page.document.rows.map((row,index)=>chosen.has(rowKey(page,index))&&!row.imported&&!row.removed?index:-1).filter(index=>index>=0)})).filter(page=>page.row_indices.length);
    const imported=await api('/staging/import',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({pages:selection})});
    count=imported.imported_rows;for(const update of imported.pages){const page=pages.find(p=>p.id===update.id);if(page)Object.assign(page,update);}chosen.clear();
   }
   await reload();status(importSelected?count+' rows imported. Costing issues remain visible until resolved.':'Draft edits saved. Rows stay staged until you import them.');
  }catch(error){status(error.message+' Your grid entries have been kept.');}
  finally{saving=false;setBusy(false);refreshView();}
 }
 window.addEventListener('beforeunload',event=>{if(dirty()){event.preventDefault();event.returnValue='';}});
 return {ingest,html,bind,dirty,rows,resetScope:nextKey=>{if(key!==nextKey)ingest([],nextKey);}};
};
