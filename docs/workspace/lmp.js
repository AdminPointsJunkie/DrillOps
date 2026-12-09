/* LMP uses the shared EOS contractor selection and standard EOS pages. */
(()=>{
 const $=id=>document.getElementById(id), e=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const money=v=>v===null||v===undefined?'Unresolved':Number(v).toLocaleString('en-AU',{style:'currency',currency:'AUD'});
 let catalog={rates:[],activity_codes:[]},report={rows:[],periods:[],page_states:[]},pages=[],tab='rows',request=0,selected=null,imageURL=null,busy=false,fleet={fleet:[],can_manage:false},mapping=null,currentPage='';
 const scope=()=>(localStorage.getItem('drillops_business_scope')||'')+'|'+activeContractor;
 window.isLmpContractor=c=>c&&contractorCategory(c)==='Earthworks'&&/^lmp(?: project services)?$/i.test(String(c.name||'').trim());
 const status=(message)=>{$('lmp-status').textContent=message;};
 async function api(path,options={}){
  const response=await fetch(API+'/eos/lmp'+path,options);
  if(!response.ok){let data;try{data=await response.json();}catch{}throw Error(typeof data?.detail==='string'?data.detail:'Request failed ('+response.status+')');}
  return response.json();
 }
 const json=(method,data)=>({method,headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
 const table=(heads,rows)=>rows.length?'<div class="lmp-table-scroll"><table><thead><tr>'+heads.map(h=>'<th>'+e(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>':'<div class="lmp-empty">No matching records. Import a PDF or adjust the filters.</div>';
 const staging=window.createLmpStaging({api,encode:e,status,source:open,setBusy,reload:load,refreshView:render,clearSearch:()=>{$('lmp-search').value='';},rates:()=>catalog.rates,activityCodes:()=>catalog.activity_codes||[]});
 function activity(row){const code=row.activity_code||'';return code?{code,label:row.activity_label||code,category:row.activity_category||'unclassified',...(catalog.activity_codes||[]).find(item=>item.code===code)}:{code:'',label:'Unclassified',category:'unclassified'};}
 const categoryLabel=value=>value.charAt(0).toUpperCase()+value.slice(1);
 const hours=value=>Number(value).toLocaleString('en-AU',{maximumFractionDigits:2});
 const hasActivityHours=row=>row.activity_hours!==null&&row.activity_hours!==undefined&&row.activity_hours!==''&&Number.isFinite(Number(row.activity_hours));
 function filtered(){const q=$('lmp-search').value.toLowerCase().trim();return report.rows.filter(r=>!q||[...Object.values(r),activity(r).label,activity(r).category].join(' ').toLowerCase().includes(q));}
 const columns=[['date','Date'],['operator','Operator'],['start','From'],['end','To'],['task','Task'],['activity_code','Activity code'],['activity_label','Activity'],['activity_category','Activity category'],['activity_hours','Confirmed activity h'],['activity_hours_issue','Activity hours review'],['location_raw','Written location'],['site','Site'],['workstream','Workstream'],['hole_ids','Hole IDs'],['pad_ids','Pad IDs'],['site_ids','Site IDs'],['equipment_id','Equipment ID'],['equipment_type','Equipment type'],['smu_start_raw','SMU start'],['smu_finish_raw','SMU finish'],['labour_hours','Labour h'],['machine_hours','Machine h'],['standby_hours','Standby h'],['water_loads_raw','Written water loads'],['water_loads','Loads'],['litres_per_load','L/load'],['water_litres','Water litres'],['labour_rate_id','Labour rate'],['equipment_rate_id','Equipment rate'],['equipment_quantity','Equipment qty'],['labour_cost','Labour $'],['equipment_cost','Equipment $'],['cost','Reviewed cost'],['notes','Notes'],['issues','Review issues'],['notices','Rate conditions'],['filename','Source'],['page','Page']];
 function display(r,key){if(key==='activity_code')return activity(r).code||'Unclassified';if(key==='activity_label')return activity(r).label;if(key==='activity_category')return categoryLabel(activity(r).category);if(key==='activity_hours')return hasActivityHours(r)?hours(r.activity_hours):'Needs review';if(key.endsWith('_rate_id')){const rate=catalog.rates.find(x=>x.id===r[key]);return rate?rate.name+' · '+money(rate.rate)+'/'+rate.unit:'';}if(['cost','labour_cost','equipment_cost'].includes(key))return money(r[key]);return Array.isArray(r[key])?r[key].join('; '):r[key]??'';}
 let weather={loading:false,data:null,error:''},weatherKey='',weatherRequest=0,weatherPending=Promise.resolve();
 function prepareWeather(rows,retry=false){
  const dates=rows.map(row=>row.date).filter(value=>/^\d{4}-\d{2}-\d{2}$/.test(value||'')).sort();
  const start=$('lmp-from').value||dates[0],end=$('lmp-to').value||dates.at(-1),scopeKey=scope();
  const key=dates.length?scopeKey+'|'+start+'|'+end:'';
  if(!retry&&key===weatherKey)return;
  const seq=++weatherRequest;weatherKey=key;
  weather={loading:!!key,data:null,error:''};
  if(!key){weatherPending=Promise.resolve();return;}
  weatherPending=window.LmpWeather.load(start,end,retry).then(data=>{
   if(seq!==weatherRequest||scopeKey!==scope())return;
   weather={loading:false,data,error:''};
  }).catch(()=>{
   if(seq!==weatherRequest||scopeKey!==scope())return;
   weather={loading:false,data:null,error:'Weather unavailable for this period.'};
  }).then(()=>{if(seq===weatherRequest&&scopeKey===scope()&&tab==='periods'&&document.body.classList.contains('lmp-contractor-active')&&!document.body.classList.contains('lmp-print'))render();});
 }
 function render(){
  const rows=filtered(),sum=rows.reduce((s,r)=>s+Math.round(Number(r.cost||0)*100),0)/100,unresolved=rows.filter(r=>r.cost===null).length;
  const stagedVisible=staging.rows($('lmp-search').value).filter(x=>!x.row.imported),stagedUnresolved=stagedVisible.filter(x=>x.row.cost==null||(x.row.issues||[]).length>0).length;
  const kpis=currentPage==='importer'?[['Staged activity rows',stagedVisible.length],['Imported activity rows',report.rows.length],['Rows needing cost review',stagedUnresolved],['Saved source pages',pages.length]]:[['Activity rows',rows.length],['Reviewed base cost',money(sum)],['Rows needing review',unresolved],['Source pages',pages.length]];
  $('lmp-kpis').innerHTML=kpis.map(([label,value])=>'<article><small>'+e(label)+'</small><strong>'+e(value)+'</strong></article>').join('');
  $('lmp-basis').textContent=(report.basis||catalog.basis||'')+' '+(report.page_states||[]).map(s=>s.count+' '+s.state+' pages').join(' · ');
  let html='';
  if(tab==='staging')html=staging.html($('lmp-search').value);
  if(tab==='rows')html=table(['Review',...columns.map(c=>c[1])],rows.map(r=>['<button class="btn-ghost" data-lmp-open="'+e(r.report_id)+'">Page '+e(r.page)+'</button>',...columns.map(([key])=>e(display(r,key)))]));
  if(tab==='pages')html=table(['Source','Page','Date','Operator','State','Action'],pages.map(p=>[e(p.filename),e(p.page_number),e(p.date),e(p.operator),'<span class="lmp-tag '+(p.state==='ready'?'lmp-ok':'')+'">'+e(p.state)+'</span>'+e(p.error),p.state==='ready'?'<button data-lmp-open="'+e(p.id)+'">Review</button>':['pending','failed','extracting'].includes(p.state)?'<button data-lmp-retry="'+e(p.id)+'">Extract / retry</button>':'<button data-lmp-open="'+e(p.id)+'">View source</button>']));
  if(tab==='periods')prepareWeather(rows);
  if(tab==='periods')html=window.LmpReport.render({rows,weather,activityCodes:catalog.activity_codes||[],from:$('lmp-from').value,to:$('lmp-to').value,period:$('lmp-period').value,context:window.businessScopeLabel?.()||'Selected workspace scope',search:$('lmp-search').value,basis:report.basis||catalog.basis||''});
  if(tab==='rates')html='<p>Supplied Schedule of Rates · '+e(catalog.version)+'. Applicability and GST require confirmation. Supplementary rates are shown for reference, not added automatically.</p>'+table(['Code','Category','Item','Unit','Rate','Minimum','Mobilisation','Demobilisation','SOR page'],catalog.rates.map(r=>[e(r.id),e(r.group),e(r.name),e(r.unit),e(money(r.rate)),e(r.minimum?r.minimum+' h / '+r.minimum_basis:'—'),e(r.mobilisation===null?'Not listed':money(r.mobilisation)),e(r.demobilisation===null?'Not listed':money(r.demobilisation)),e(r.page)]));
  if(tab==='rates')html=window.EosRateWorkspace?'<details class="eos-lmp-fleet"><summary>Fleet mappings</summary>'+fleetHtml()+'</details><section id="lmp-sor"></section>':fleetHtml()+'<section id="lmp-sor"><h2>Schedule of rates</h2>'+html+'</section>';
  document.body.classList.toggle('lmp-report-mode',tab==='periods');
  $('lmp-content').innerHTML=html;
  if(tab==='rates'&&window.EosRateWorkspace)window.EosRateWorkspace.render($('lmp-sor'),{
   key:'lmp-rates:'+scope(),title:'LMP · '+(catalog.version||'Schedule of rates'),defaultSection:'Equipment',
   sections:['Equipment','Personnel','Miscellaneous'],
   rows:catalog.rates.map(r=>({source:r,section:r.group==='Labour'?'Personnel':r.group==='Supplementary'?'Miscellaneous':'Equipment',name:r.name,category:r.group,charge:r.rate,unit:r.unit,reference_name:r.id})),
   meta:'<span>Supplied Schedule of Rates</span>',
   notice:'Applicability and GST require confirmation. Supplementary rates are shown for reference, not added automatically.',
   fields:()=>[['id','Code'],['group','Category'],['name','Item'],['unit','Unit'],['rate','Rate'],['minimum','Minimum hours'],['minimum_basis','Minimum basis'],['mobilisation','Mobilisation'],['demobilisation','Demobilisation'],['page','SOR page']].map(([key,label])=>({key,label}))
  });
  $('lmp-content').querySelectorAll('[data-lmp-weather-retry]').forEach(button=>button.onclick=()=>{prepareWeather(filtered(),true);render();});
  if(tab==='staging')staging.bind($('lmp-content'),$('lmp-search').value);
  $('lmp-content').querySelectorAll('[data-lmp-fleet]').forEach(b=>b.onclick=()=>editFleet(b.dataset.lmpFleet));
  $('lmp-add-fleet')?.addEventListener('click',()=>editFleet(''));
  $('lmp-apply-fleet')?.addEventListener('click',applyFleet);
  $('lmp-content').querySelectorAll('[data-lmp-open]').forEach(b=>b.onclick=()=>open(b.dataset.lmpOpen));
  $('lmp-content').querySelectorAll('[data-lmp-retry]').forEach(b=>b.onclick=()=>extractOne(b.dataset.lmpRetry));
  document.querySelectorAll('[data-lmp-tab]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.lmpTab===tab)));
 }
 async function load(){
  const seq=++request,key=scope();status('Loading LMP reports…');
  staging.resetScope(key);
  $('lmp-content').innerHTML='';
  try{
   const params=new URLSearchParams({start:$('lmp-from').value,end:$('lmp-to').value,period:$('lmp-period').value});
   const [cat,data,mappings]=await Promise.all([api('/catalog'),api('/report?'+params),tab==='rates'?api('/fleet'):Promise.resolve(null)]);let all=[],after='';
   do{const batch=await api('/pages?limit=500&after='+after);all.push(...batch.pages);after=batch.next||'';}while(after&&seq===request&&key===scope());
   if(seq!==request||key!==scope())return;
   if(currentPage==='importer'){
    const staged=[];let cursor='';do{const batch=await api('/staging?limit=500&after='+cursor);staged.push(...batch.pages);cursor=batch.next||'';}while(cursor&&seq===request&&key===scope());
    if(seq!==request||key!==scope())return;staging.ingest(staged,key);
   }
   catalog=cat;report=data;pages=all;if(mappings)fleet=mappings;$('lmp-upload').disabled=!cat.can_import||busy;
   if(currentPage==='importer'&&!busy)$('lmp-upload-panel').open=!pages.length;
   $('lmp-destination').textContent=window.businessImportDestination?.()?.label||'Choose the actual project and campaign from Workspace home before uploading a new PDF. Existing reports remain available below.';
   $('lmp-scope-description').textContent=(window.businessScopeLabel?.()||'Selected workspace scope')+(window.businessScopeIsFiltered?.()?'. Project filters exclude reports without a campaign assignment.':'. Showing all LMP reports you can access, including reports without a campaign assignment.');
   status('');render();
  }catch(error){if(seq===request&&key===scope()){report={rows:[],periods:[],page_states:[]};pages=[];fleet={fleet:[],can_manage:false};render();status(error.message);}}
 }
 function setBusy(value){busy=value;reportImportBusy=value||staging.dirty();$('lmp-upload').disabled=value||!catalog.can_import;$('lmp-refresh').disabled=value;$('lmp-file').disabled=value;}
 async function extractOne(id){if(busy)return;setBusy(true);status('Extracting page with OpenAI…');try{await api('/pages/'+id+'/extract',{method:'POST'});await load();}catch(error){status(error.message);}finally{setBusy(false);}}
 async function upload(){
  const files=[...$('lmp-file').files];if(!files.length){status('Choose one or more PDF files.');return;}if(busy)return;
  const key=scope();setBusy(true);$('lmp-progress').textContent='';
  try{for(const file of files){
   if(scope()!==key)throw Error('Workspace changed. Import stopped.');
   if(file.size>25000000)throw Error(file.name+' exceeds 25 MB');
   const form=new FormData();form.append('file',file);
   const result=await api('/imports',{method:'POST',body:form});$('lmp-progress').textContent+=file.name+(result.duplicate?' — resuming existing import':' — uploaded')+'\n';
   for(const page of result.pages){
    if(scope()!==key)throw Error('Workspace changed. Import stopped.');
    if(['ready','blank','other'].includes(page.state))continue;
    status(file.name+' · extracting page '+page.page_number+' of '+result.pages.length);
    try{const item=await api('/pages/'+page.id+'/extract',{method:'POST'});$('lmp-progress').textContent+='Page '+page.page_number+': '+item.state+'\n';}
    catch(error){$('lmp-progress').textContent+='Page '+page.page_number+': '+error.message+'\n';}
   }
  }tab='staging';await load();status('Extraction finished. Edit the staged rows, then select the rows to import.');}
  catch(error){status(error.message);}finally{setBusy(false);}
 }
 const fields=[['operator','Row operator (if different / written in row)'],['time_in_raw','Written time in'],['time_out_raw','Written time out'],['start','Confirmed start (HH:MM)'],['end','Confirmed finish (HH:MM)'],['task','Task'],['location_raw','Written location'],['site','Site / place'],['workstream','Workstream (optional)'],['hole_ids','Hole IDs'],['pad_ids','Pad IDs'],['site_ids','Site IDs'],['equipment_id','Equipment call sign'],['equipment_type','Equipment type'],['smu_start_raw','Written SMU start'],['smu_finish_raw','Written SMU finish'],['machine_hours','Machine operating hours'],['standby_hours','Standby hours'],['water_loads_raw','Written water tally'],['water_loads','Water loads'],['litres_per_load','Litres per load'],['labour_rate_id','Labour rate'],['labour_hours','Billable labour hours'],['equipment_rate_id','Equipment rate'],['equipment_quantity','Billable equipment quantity (rate unit)'],['notes','Other details'],['review_note','Review / allocation note']];
 const numeric=new Set(['machine_hours','standby_hours','water_loads','litres_per_load','labour_hours','equipment_quantity']);
 function fleetHtml(){
  const name=id=>{const rate=catalog.rates.find(r=>r.id===id);return rate?rate.name+' · '+money(rate.rate)+'/'+rate.unit:'Unmapped';};
  return '<section class="lmp-fleet"><h2>Fleet mapping</h2><p>Link each equipment call sign to its SOR item once. Call signs found in imported reports appear here, including those still unmapped. Labour defaults are optional; confirm the operator rate for each report.</p>'+(fleet.can_manage?'<div class="lmp-fleet-actions"><button id="lmp-add-fleet" class="btn-primary">Add equipment</button><button id="lmp-apply-fleet" class="btn-ghost">Apply mappings to unreviewed rows</button></div><p>Applying fills empty rate and equipment-description fields in unreviewed reports within the selected scope. Billable quantities still need review.</p>':'<p>A workspace administrator can manage fleet mappings.</p>')+table(['Call sign','Equipment description','Equipment rate','Labour default','Status','Notes','Action'],(fleet.fleet||[]).map(item=>[e(item.call_sign),e(item.description),e(name(item.equipment_rate_id)),e(item.labour_rate_id?name(item.labour_rate_id):'No default'),e(item.mapped?'Saved':'Unmapped'),e(item.notes),fleet.can_manage?'<button class="btn-ghost" data-lmp-fleet="'+e(item.call_sign)+'">'+(item.mapped?'Edit mapping':'Map equipment')+'</button>':'']))+'</section>';
 }
 function editFleet(callSign){
  if(!fleet.can_manage||busy)return;
  mapping=(fleet.fleet||[]).find(item=>item.call_sign===callSign)||{call_sign:'',description:'',equipment_rate_id:'',labour_rate_id:'',notes:'',revision:0};
  $('lmp-fleet-fields').innerHTML='<label>Equipment call sign<input name="call_sign" value="'+e(mapping.call_sign)+'" required maxlength="120" '+(mapping.call_sign?'readonly':'')+'></label>'+[['description','Equipment description'],['equipment_rate_id','Equipment SOR rate'],['labour_rate_id','Optional labour default'],['notes','Mapping notes']].map(([key,label])=>input(key,label,mapping[key]||'',null)).join('');
  $('lmp-fleet-status').textContent='';$('lmp-fleet-save').disabled=false;$('lmp-fleet-dialog').showModal();ocrReviewActive=true;
 }
 $('lmp-fleet-close').onclick=()=>{if(!busy)$('lmp-fleet-dialog').close();};
 $('lmp-fleet-dialog').addEventListener('close',()=>{ocrReviewActive=false;mapping=null;});
 $('lmp-fleet-dialog').addEventListener('cancel',event=>{if(busy)event.preventDefault();});
 $('lmp-fleet-form').onsubmit=async event=>{
  event.preventDefault();if(!mapping||busy)return;
  const data=new FormData(event.target),callSign=String(data.get('call_sign')||'').trim(),payload={revision:mapping.revision};
  for(const key of ['description','equipment_rate_id','labour_rate_id','notes'])payload[key]=String(data.get(key)||'').trim();
  setBusy(true);$('lmp-fleet-save').disabled=true;$('lmp-fleet-status').textContent='Saving fleet mapping…';
  try{await api('/fleet/'+encodeURIComponent(callSign),json('PUT',payload));$('lmp-fleet-dialog').close();await load();status('Fleet mapping saved. Use Apply mappings to fill empty fields in existing unreviewed reports.');}
  catch(error){$('lmp-fleet-status').textContent=error.message;$('lmp-fleet-save').disabled=false;}
  finally{setBusy(false);}
 };
 async function applyFleet(){
  if(staging.dirty()){status('Save the draft grid edits before applying fleet mappings.');return;}
  if(!fleet.can_manage||busy)return;setBusy(true);$('lmp-apply-fleet').disabled=true;status('Applying fleet mappings…');
  try{const result=await api('/fleet/apply',json('POST',{}));await load();status('Applied mappings to '+result.rows_updated+' rows across '+result.pages_updated+' pages. Quantities and review status were preserved.');}
  catch(error){status(error.message);const button=$('lmp-apply-fleet');if(button)button.disabled=false;}
  finally{setBusy(false);}
 }
 function input(key,label,value,index){
  const name=index===null?key:index+':'+key;
  let control;
  if(key.endsWith('_rate_id'))control='<select name="'+name+'"><option value="">Unmapped — select rate</option>'+catalog.rates.filter(r=>(r.group==='Labour')===(key==='labour_rate_id')).map(r=>'<option value="'+r.id+'" '+(r.id===value?'selected':'')+'>'+e(r.name+' · '+money(r.rate)+'/'+r.unit)+'</option>').join('')+'</select>';
  else if(['task','notes','review_note'].includes(key))control='<textarea name="'+name+'">'+e(value)+'</textarea>';
  else control='<input name="'+name+'" value="'+e(value)+'" '+(numeric.has(key)?'type="number" step="any" min="0"':key==='date'?'type="date"':'type="text"')+'>';
  return '<label class="'+(['task','notes','review_note'].includes(key)?'wide':'')+'">'+e(label)+control+'</label>';
 }
 function form(){
  const doc=selected.document;
  if(!doc){$('lmp-review-form').innerHTML='<p>This page was classified as '+e(selected.state)+'. No activity rows were created.</p>';return;}
  $('lmp-review-form').innerHTML='<h3>'+e(doc.date||doc.date_raw)+' · '+e(doc.operator)+'</h3><p>Source preview. Edit the extracted rows in the Import reports grid.</p>'+table(['Row','Written times','Task / location','State'],doc.rows.map((r,i)=>[e(i+1),e(r.time_in_raw+' – '+r.time_out_raw),e(r.task)+'<br><small>'+e(r.location_raw)+'</small>',e(r.imported?'Imported':'Staged')]))+'<details><summary>Original OCR transcription & warnings</summary><pre class="lmp-raw">'+e(JSON.stringify(selected.raw_ocr,null,2))+'</pre></details>';
 }
 async function open(id){
  if(busy)return;const key=scope();status('Opening source report…');
  try{
   const item=await api('/pages/'+id);const response=await fetch(API+'/eos/lmp/pages/'+id+'/image');if(!response.ok)throw Error('Could not load source image');const blob=await response.blob();if(key!==scope())return;
   selected=item;if(imageURL)URL.revokeObjectURL(imageURL);imageURL=URL.createObjectURL(blob);$('lmp-source').src=imageURL;$('lmp-source-link').href=imageURL;
   $('lmp-review-title').textContent=item.filename+' · page '+item.page_number;$('lmp-review-status').textContent='';form();$('lmp-review').showModal();ocrReviewActive=true;status('');
  }catch(error){status(error.message);}
 }
 $('lmp-close').onclick=()=>$('lmp-review').close();$('lmp-review').addEventListener('close',()=>{ocrReviewActive=false;selected=null;if(imageURL){URL.revokeObjectURL(imageURL);imageURL=null;}});
 async function downloadSource(original){
  if(!selected)return;const item=selected,key=scope(),button=$(original?'lmp-original-pdf':'lmp-page-pdf');button.disabled=true;
  $('lmp-review-status').textContent='Preparing saved PDF…';
  try{
   const response=await fetch(API+'/eos/lmp/pages/'+item.id+'/pdf'+(original?'?original=true':''));
   if(!response.ok)throw Error('Could not download saved PDF ('+response.status+')');
   const blob=await response.blob();if(scope()!==key||selected?.id!==item.id)return;
   const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;
   a.download=original?item.filename:item.filename.replace(/\.pdf$/i,'')+'-page-'+item.page_number+'.pdf';
   a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);$('lmp-review-status').textContent='Saved PDF downloaded.';
  }catch(error){if(selected?.id===item.id)$('lmp-review-status').textContent=error.message;}finally{button.disabled=false;}
 }
 $('lmp-page-pdf').onclick=()=>downloadSource(false);$('lmp-original-pdf').onclick=()=>downloadSource(true);
 function csv(){
  const quote=v=>'"'+(/^[\s]*[=+@-]/.test(String(v??''))?"'":'')+String(v??'').replaceAll('"','""')+'"';
  const exportRows=currentPage==='importer'?staging.rows($('lmp-search').value).map(({page,doc,row})=>({...row,date:doc.date,operator:row.operator||doc.operator,filename:page.filename,page:page.page_number})):filtered();
  const lines=[columns.map(c=>c[1]),...exportRows.map(r=>columns.map(([k])=>k==='activity_hours'?(hasActivityHours(r)?r.activity_hours:''):display(r,k)))];
  const blob=new Blob(['\ufeff'+lines.map(r=>r.map(quote).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='LMP-EOS-'+($('lmp-from').value||'all')+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 document.querySelectorAll('[data-lmp-tab]').forEach(b=>b.onclick=()=>{tab=b.dataset.lmpTab;render();});
 $('lmp-refresh').onclick=load;$('lmp-upload').onclick=upload;$('lmp-csv').onclick=csv;$('lmp-search').oninput=render;
 $('lmp-all-projects')?.addEventListener('click',()=>window.showAllBusinessProjects());
 for(const id of ['lmp-from','lmp-to','lmp-period'])$(id).onchange=load;
 let printState=null;
 function preparePrint(){
  if(!document.body.classList.contains('lmp-contractor-active')||['importer','rates'].includes(currentPage))return;
  const main=document.querySelector('main');
  if(!printState)printState={tab,x:window.scrollX,y:window.scrollY,mainX:main?.scrollLeft||0,mainY:main?.scrollTop||0};
  if(tab!=='periods'||!$('lmp-report-document')){tab='periods';render();}
  document.body.classList.remove('eos-period-print','eos-production-print','geo-print');
  const old=$('eos-print-page-style');if(old)old.media='not all';
  document.body.classList.add('lmp-print');main?.scrollTo(0,0);window.scrollTo(0,0);
 }
 $('lmp-print').onclick=async()=>{
  const key=scope(),page=currentPage,seq=request;preparePrint();await weatherPending;
  if(key!==scope()||page!==currentPage||seq!==request||!document.body.classList.contains('lmp-contractor-active')){document.body.classList.remove('lmp-print');printState=null;return;}
  render();window.print();
 };
 window.addEventListener('beforeprint',preparePrint);
 window.addEventListener('afterprint',()=>{
  document.body.classList.remove('lmp-print');
  if(!printState)return;const previous=printState;printState=null;
  if(document.body.classList.contains('lmp-contractor-active')){tab=previous.tab;render();}
  document.querySelector('main')?.scrollTo(previous.mainX,previous.mainY);window.scrollTo(previous.x,previous.y);
 });
 const modes={
  'app-home':['periods','Earthworks overview','LMP activities, source reports and reviewed base costs.'],
  importer:['staging','Import LMP reports','Upload, review the extracted rows in the grid, then import your selection. Source PDFs are saved automatically.'],
  activities:['rows','Earthworks activity reports','One combined register of tasks, operators, equipment, locations and source pages.'],
  reports:['periods','Earthworks production report','Activities and reviewed costs by day, week or month.'],
  costing:['rows','Earthworks charges','Review billable labour, equipment quantities and the source evidence for each charge.'],
  rates:['rates','LMP rate library','Map fleet call signs to the supplied rates, then review the billable quantities on each report.']
 };
 window.loadLmpContractorPage=page=>{
  const panel=$('page-lmp'),mode=modes[page];
  currentPage=page;
  document.querySelectorAll('.lmp-contractor-mode').forEach(el=>el.classList.remove('lmp-contractor-mode'));
  const enabled=!!mode&&window.isLmpContractor(contractorByName(activeContractor));
  document.body.classList.toggle('lmp-contractor-active',enabled);
  document.body.classList.toggle('lmp-staging-mode',enabled&&page==='importer');
  panel.hidden=!enabled;
  if(!enabled){request++;weatherRequest++;weatherKey='';weather={loading:false,data:null,error:''};weatherPending=Promise.resolve();document.body.classList.remove('lmp-report-mode','lmp-print');return false;}
  const host=$('page-'+page);host.append(panel);host.classList.add('lmp-contractor-mode');
  if($('lmp-scope-notice'))$('lmp-scope-notice').hidden=!window.businessScopeIsFiltered?.();
  $('eos-scope-selection-label').textContent='Earthworks reports';
  tab=mode[0];$('lmp-page-title').textContent=mode[1];$('lmp-page-description').textContent=mode[2];
  $('lmp-upload-panel').hidden=page!=='importer';$('lmp-upload-panel').open=page==='importer';
  $('lmp-print').hidden=page==='importer'||page==='rates';
  $('lmp-controls').hidden=page==='rates';
  document.querySelectorAll('[data-lmp-tab]').forEach(b=>{b.hidden=page==='rates'?b.dataset.lmpTab!=='rates':page==='importer'?!['pages','staging'].includes(b.dataset.lmpTab):['rates','staging'].includes(b.dataset.lmpTab);});
  load();return true;
 };
 window.LmpEOS={load};
})();
