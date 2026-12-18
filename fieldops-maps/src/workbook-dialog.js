import {relatedTables} from './related-rows.js';
import {inspectJoin,joinFields} from './workbook-join.js';
import {workbookSources,guessPlacement,validateChoice} from './workbook.js';
import {toolDialog,escapeHTML as esc} from './explore-dialogs.js';
import {layerColumns} from './spreadsheet-link.js';
import {fileStamp} from './spreadsheet-sync.js';
import './workbook.css';

const rowCount=n=>n.toLocaleString()+(n===1?' row':' rows');
const normal=s=>s.toLowerCase().replace(/[ _-]/g,'');
const options=(names,value)=>names.map(n=>`<option ${n===value?'selected':''}>${esc(n)}</option>`).join('');
const field=(label,name,names,value)=>`<label>${label}<select name="${name}">${options(names,value)}</select></label>`;
const joinHint=prior=>(prior?'Replaces related rows for matched IDs in this table. ':'Each point keeps all its matching records. ')+'Use Filters to find points by these values. Locations stay fixed.';
function joinControls(target,fields,match,data,o,info){
 const {matched,matchedRows,repeated,records,duplicateTarget,prior}=info;
 const choices=records?[]:joinFields(target,data,o),excluded=new Set(o.exclude||[]);
 const counts=choices.filter(c=>!excluded.has(c.key));
 const updates=counts.filter(c=>c.existing).length;
 const columns=`<details class="wb-columns"><summary>Columns · ${counts.length-updates} to add · ${updates} to update</summary>
  <div class="wb-head"><button type="button" data-cols="all">All</button><button type="button" data-cols="add">New only</button><button type="button" data-cols="update">Existing only</button><button type="button" data-cols="none">None</button></div>
  <div>${choices.map(({key,existing})=>`<label><input type="checkbox" data-column="${esc(key)}" data-action="${existing?'update':'add'}" ${excluded.has(key)?'':'checked'}><span>${esc(key)}</span><small>${existing?'Update':'Add'}</small></label>`).join('')}</div></details>`;
 const message=duplicateTarget?'Choose a unique ID on the layer.':!matched?'No matching IDs. Check both columns.':
  `${matched.toLocaleString()} matching ${matched===1?'feature':'features'} · ${rowCount(matchedRows)} matched · ${data.rows.length-matchedRows} unmatched · ${repeated} repeated ${repeated===1?'ID':'IDs'}`;
 return `<div class="wb-pair">${field('Spreadsheet ID','rowKey',fields,o.rowKey)}${field('Layer ID','featureKey',match,o.featureKey)}</div>
  <div class="wb-join-info" role="status">${esc(message)}</div>
  <div class="${records?'wb-pair':''}"><label>Join method<select name="joinMode">
   <option value="fields" ${records?'':'selected'} ${repeated?'disabled':''}>Add or update columns</option>
   <option value="records" ${records?'selected':''}>Keep all matching rows</option>
  </select></label>
  ${records?`<label>Related table name<input name="name" list="wb-existing-tables" maxlength="160" value="${esc(o.name)}"><datalist id="wb-existing-tables">${relatedTables(target.fc).map(t=>`<option value="${esc(t.name)}"></option>`).join('')}</datalist></label>`:''}</div>
  ${records?`<p data-join-help>${joinHint(prior)}</p>`:columns}`;
}
export async function pickWorkbook(file,{project,layers,catalogue,handle,valid,importItems}){
 const sources=await workbookSources(file);
 if(!valid())throw Error('Map changed while reading the spreadsheet.');
 const targets=layers.filter(l=>l.kind==='vector'&&l.fc?.features?.length&&!l.metadata?.annotation&&!l.metadata?.spreadsheet_table&&!l.metadata?.cloud_dem);
 const choices=sources.map(source=>({source,header:source.header,checked:false}));
 const usable=choices.filter(c=>c.source.count>0&&!c.source.hidden);
 let current=usable[0]||choices[0],pending=false;
 if(usable.length===1)current.checked=true;
 const dialog=toolDialog('Import spreadsheet',`
  <p class="wb-filename"></p>
  <div class="wb-body">
   <section class="wb-browser">
    <div class="wb-head"><strong>Sheets &amp; tables</strong><button type="button" data-all>All</button><button type="button" data-none>None</button></div>
    <input type="search" placeholder="Find a sheet or table" aria-label="Find a sheet or table">
    <div class="wb-list"></div>
   </section>
   <section class="wb-content"><div class="wb-preview"></div><div class="wb-config"></div></section>
  </div>
  <p class="wb-notice" role="status"></p>`,{modal:true});
 dialog.classList.add('workbook-dialog');
 const q=s=>dialog.querySelector(s),form=q('form'),submit=q('[type=submit]'),error=q('.error'),list=q('.wb-list'),config=q('.wb-config');
 q('.wb-filename').textContent=file.name;
 function paintList(){
  const term=q('[type=search]').value.toLowerCase();
  const scroll=list.scrollTop;list.replaceChildren();
  for(const item of choices){
   const s=item.source;
   if(![s.sheet,s.label].join(' ').toLowerCase().includes(term))continue;
   const row=document.createElement('div');row.className='wb-row';row.classList.toggle('current',item===current);
   const check=document.createElement('input');check.type='checkbox';check.checked=item.checked;check.disabled=s.count<1;
   check.setAttribute('aria-label','Import '+s.label);
   const button=document.createElement('button');button.type='button';button.disabled=check.disabled;
   const mode=item.options&&item.checked?{table:'Table',coordinates:'Points',join:'Join'}[item.options.mode]:'Worksheet';
   const detail=s.count<1?'No data rows':(s.table?'Table in '+s.sheet:mode)+(s.hidden?' · Hidden':'')+' · '+rowCount(item.data?.count??s.count)+(item.options?.live&&item.checked?' · Linked':'');
   button.innerHTML=`<strong>${esc(s.label)}</strong><span>${esc(detail)}</span>`;
   check.onchange=()=>{item.checked=check.checked;current=item;render();};
   button.onclick=()=>{current=item;item.checked=true;render();};
   row.append(check,button);list.append(row);
  }
  list.scrollTop=scroll;
  if(!list.children.length)list.textContent='No matching sheets or tables.';
  const selected=choices.filter(c=>c.checked).length;
  submit.textContent=selected===1&&choices.some(c=>c.checked&&c.options?.mode==='join')?'Update existing layer':selected?'Import selected ('+selected+')':'Import selected';
  submit.disabled=!selected;
 }
 function prepare(item){
  if(item.data)return;
  const data=item.source.read(item.header);
  const fields=data.fields,placement=guessPlacement(fields,project);
  const key=fields.find(f=>/^(holeid|boreholeid|borehole|holenumber)$/.test(normal(f)))||fields.find(f=>/^(id|siteid|assetid)$/.test(normal(f)))||fields[0];
  item.options={...placement,name:data.name,key,live:false,skipInvalid:false,target:targets[0]?.id,rowKey:key};
  item.data=data;
 }
 function render(){
  paintList();error.textContent='';config.replaceChildren();
  const preview=q('.wb-preview'),source=current.source;
  preview.innerHTML=`<div class="wb-head"><strong>${esc(source.label)}</strong>${source.header&&!source.table&&source.count>0?`<label>Header row <input type="number" min="${source.header}" max="${source.header+source.count-1}" value="${current.header}" name="header"></label>`:''}</div>`;
  const header=q('[name=header]');
  if(header)header.onchange=()=>{current.header=Number(header.value);current.data=null;current.checked=true;render();};
  try{prepare(current);}catch(e){error.textContent=e.message;return;}
  paintList();
  const {data,options:o}=current,fields=data.fields;
  preview.insertAdjacentHTML('beforeend',`<p>${rowCount(data.count)} · ${fields.length} ${fields.length===1?'column':'columns'}</p>
   <div class="wb-grid"><table><thead><tr>${fields.map(f=>'<th>'+esc(f)+'</th>').join('')}</tr></thead><tbody>${data.rows.slice(0,5).map(row=>'<tr>'+fields.map(f=>'<td>'+esc(row[f])+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`);
  const target=targets.find(l=>l.id===o.target),match=target?layerColumns(target):[];
  if(!match.includes(o.featureKey))o.featureKey=match.find(k=>normal(k)===normal(o.rowKey))||match[0];
  const modes=[['table','Table only (no geometry)'],['coordinates','Points from X / Y'],['join','Join to a map layer']];
  const xy=o.mode==='coordinates',join=o.mode==='join';
  const info=join&&target&&match.length?inspectJoin(target,data,o,match):null;
  if(join&&(info?.records||!target?.saved))o.live=false;
  config.innerHTML=`<div class="wb-pair">${join?`<label>Update existing layer<select name="target">${targets.map(l=>`<option value="${esc(l.id)}" ${o.target===l.id?'selected':''}>${esc(l.name)}</option>`).join('')}</select></label>`:`<label>Layer name<input name="name" maxlength="160" value="${esc(o.name)}"></label>`}
   <label>Import as<select name="mode">${modes.map(([k,label])=>`<option value="${k}" ${o.mode===k?'selected':''} ${k==='join'&&!targets.length?'disabled':''}>${label}</option>`).join('')}</select></label></div>
   ${xy?`<div class="wb-pair">${field('X / Easting','x',fields,o.x)}${field('Y / Northing','y',fields,o.y)}</div>
   <label>Coordinate system<input name="crs" list="wb-crs" placeholder="Search name or EPSG code" value="${esc(o.crs)}" autocomplete="off"></label>
   <datalist id="wb-crs"></datalist>
   <label><input type="checkbox" name="skipInvalid" ${o.skipInvalid?'checked':''}> Skip invalid coordinate rows</label>`:''}
   ${join?(info?joinControls(target,fields,match,data,o,info):'<p>Choose a layer with an ID column.</p>'):''}
   <div class="wb-live" ${info?.records?'hidden':''}>
    <label><input name="live" type="checkbox" ${o.live?'checked':''} ${!project||(join&&!target?.saved)||(!handle&&!window.showOpenFilePicker)?'disabled':''}> Spreadsheet live link</label>
    ${o.live&&!join?field('Unique ID','key',fields,o.key):''}
   </div>
   <p>${info?.records?'Drop a new file with the same table name to refresh these records. Live links require unique IDs.':o.live?(handle?'':'Select the same file again to allow access. ')+'Updates matching fields when the map opens. Rows and locations stay fixed.':join?'Updates the existing table once. Blank cells, unmatched features and locations stay unchanged.':!project?'Save a map before using live links.':!handle&&!window.showOpenFilePicker?'For live links, use desktop Chrome or Edge.':'Imports a one-time copy. The original workbook stays on your device.'}</p>`;
  if(info&&!info.records){
   const inputs=[...config.querySelectorAll('[data-column]')],details=q('.wb-columns');
   const update=()=>{
    o.exclude=inputs.filter(el=>!el.checked).map(el=>el.dataset.column);
    const count=inputs.filter(el=>el.checked).length,existing=inputs.filter(el=>el.checked&&el.dataset.action==='update').length;
    details.querySelector('summary').textContent='Columns · '+(count-existing)+' to add · '+existing+' to update';
    current.checked=true;paintList();
   };
   for(const input of inputs)input.onchange=update;
   for(const button of config.querySelectorAll('[data-cols]'))button.onclick=()=>{
    const action=button.dataset.cols;
    for(const input of inputs)input.checked=action==='all'||input.dataset.action===action;
    update();
   };
  }
  const crs=q('[name=crs]');
  if(crs){
   const fill=()=>{
    const term=crs.value.toLowerCase().replace('epsg:','').trim();
    q('#wb-crs').innerHTML=catalogue.filter(c=>(c.code+' '+c.name).toLowerCase().includes(term)).slice(0,45)
     .map(c=>`<option value="${esc(c.code)}">${esc(c.name)}</option>`).join('');
   };
   crs.oninput=fill;fill();
  }
 }
 config.oninput=e=>{
  const el=e.target;
  if(!el.name)return;
  current.options[el.name]=el.type==='checkbox'?el.checked:el.value;
  if(el.name==='name'&&current.options.mode==='join'){
   const target=targets.find(l=>l.id===current.options.target);
   const prior=relatedTables(target?.fc).some(t=>t.name===el.value.trim());
   q('[data-join-help]').textContent=joinHint(prior);
  }
  current.checked=true;paintList();error.textContent='';
 };
 config.onchange=e=>{
  const o=current.options,key=e.target.name;
  if(['target','rowKey','featureKey'].includes(key)){
   delete o.joinMode;delete o.exclude;
   if(key==='rowKey'||key==='target')delete o.featureKey;
  }
  if(key==='name'&&o.mode==='join')o.joinMode='records';
  if(['mode','target','live','rowKey','featureKey','joinMode'].includes(key))render();
 };
 q('[type=search]').oninput=paintList;
 q('[data-all]').onclick=()=>{for(const item of usable)item.checked=true;paintList();};
 q('[data-none]').onclick=()=>{for(const item of choices)item.checked=false;paintList();};
 dialog.oncancel=e=>{if(pending)e.preventDefault();};
 form.onsubmit=async e=>{
  e.preventDefault();if(pending||submit.disabled)return;
  pending=true;form.inert=true;
  try{
   const selected=choices.filter(c=>c.checked);
   for(const item of selected){
    try{
     prepare(item);
     const o=item.options;
     o.crs=o.crs.trim().toUpperCase().replace(/^(\d+)$/,'EPSG:$1');
     validateChoice(item.data,o,targets);
    }catch(e){current=item;render();throw e;}
   }
   if(selected.some(c=>c.options.live)){
    if(!handle)[handle]=await window.showOpenFilePicker({multiple:false});
    if(fileStamp(await handle.getFile())!==fileStamp(file)){
     handle=null;throw Error('Choose the same saved file to enable the live link, or drop the updated file again.');
    }
    if(await handle.requestPermission({mode:'read'})!=='granted')throw Error('Read access is required for a live link.');
   }
   if(!valid())throw Error('Map changed. Drop the workbook again.');
   q('.wb-notice').textContent='Preparing selected layers…';
   await importItems(selected,handle,msg=>q('.wb-notice').textContent=msg);
   dialog.close();
  }catch(e){q('.wb-notice').textContent='';error.textContent=e.name==='AbortError'?'File selection cancelled. You can still import a copy.':e.message;}
  finally{pending=false;form.inert=false;}
 };
 render();
 return new Promise(resolve=>dialog.addEventListener('close',resolve,{once:true}));
}
