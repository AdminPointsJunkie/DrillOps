import {toolDialog} from './explore-dialogs.js';
import {layerColumns,readSheets,planUpdates} from './spreadsheet-link.js';
import {fileStamp} from './spreadsheet-sync.js';

const types=[{description:'Excel or delimited table',accept:{
 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':['.xlsx','.xlsm','.xls'],
 'text/csv':['.csv','.tsv']
}}];
function choices(select,items,value){
 select.replaceChildren(...items.map(name=>new Option(name,name)));
 if(items.includes(value))select.value=value;
}
const normal=name=>name.toLowerCase().replace(/[\s_-]/g,'');

export function openLinkDialog(layer,link,state,actions){
 const dialog=toolDialog(link?'Spreadsheet link':'Link spreadsheet',`
  <p data-layer></p>
  <section data-current hidden>
   <strong data-source></strong><p data-time></p><p data-detail></p>
   <div class="sheet-actions"><button type="button" data-check>Check now</button><button type="button" data-pause></button><button type="button" data-unlink>Unlink</button></div>
  </section>
  <section data-picker>
   <button type="button" data-choose>Choose spreadsheet</button>
   <p>Choose a local file or a synced OneDrive or SharePoint file in File Explorer.</p>
  </section>
  <section data-setup hidden>
   <strong data-name></strong>
   <label data-worksheet>Worksheet<select name="worksheet"></select></label>
   <div class="sheet-pair"><label>Spreadsheet ID<select name="rowKey"></select></label><label>Layer ID<select name="layerKey"></select></label></div>
   <div class="sheet-pair"><b>Spreadsheet column</b><b>Layer field</b></div>
   <div data-mappings></div>
   <button type="button" data-add>+ Add column</button>
   <p>Only selected fields update. Blank cells, unmatched rows and locations stay unchanged.</p>
   <p data-preview aria-live="polite"></p>
   <details data-review hidden><summary>Preview changes</summary><div></div></details>
  </section>
  <p class="sheet-note">This browser checks the file when the map opens and every 30 seconds while visible. Updates save to the draft. Use SYNC to publish.</p>`,{modal:true});
 dialog.classList.add('sheet-dialog');
 const q=selector=>dialog.querySelector(selector),form=q('form'),submit=q('[type=submit]'),error=q('.error');
 const fields=layerColumns(layer),mappings=q('[data-mappings]'),worksheet=q('[name=worksheet]'),layerKey=q('[name=layerKey]'),rowKey=q('[name=rowKey]');
 let handle,sheets,stamp,pending=false,sheet;
 q('[data-layer]').textContent=layer.name;
 submit.hidden=true;
 q('.dialog-actions [data-dismiss]').textContent='Close';
 async function run(fn){
  if(pending)return;
  pending=true;error.textContent='';form.inert=true;
  try{await fn();}
  catch(e){if(e.name!=='AbortError')error.textContent=e.message||'Could not read this file.';}
  finally{form.inert=false;pending=false;}
 }
 dialog.oncancel=e=>{if(pending)e.preventDefault();};
 if(link){
  q('[data-current]').hidden=false;
  q('[data-source]').textContent=[link.handle.name,link.sheet,link.table].filter(Boolean).join(' · ');
  q('[data-time]').textContent=`${state?.label||'Linked'} · Last checked ${new Date(state?.checked||link.checked).toLocaleString()} · ${link.matched} matched · ${link.skipped} skipped`;
  q('[data-detail]').textContent=state?.detail||link.columns.map(([a,b])=>a===b?a:a+' → '+b).join(', ');
  q('[data-check]').textContent=state?.label==='Reconnect'?'Reconnect':'Check / edit';
  q('[data-check]').onclick=()=>run(async()=>{
   if(await link.handle.requestPermission({mode:'read'})!=='granted')throw Error('Read access is needed. Allow it or choose the file again.');
   await load(link.handle,link);
  });
  q('[data-pause]').textContent=link.paused?'Resume':'Pause';
  q('[data-pause]').onclick=()=>run(async()=>{await actions.pause(!link.paused);dialog.close();});
  q('[data-unlink]').onclick=()=>run(async()=>{await actions.unlink();dialog.close();});
  q('[data-choose]').textContent='Choose another file';
 }
 if(!window.showOpenFilePicker){
  q('[data-choose]').disabled=true;
  error.textContent='Open FieldMaps in desktop Chrome or Edge to link a file.';
 }
 q('[data-choose]').onclick=()=>run(async()=>{
  const [file]=await window.showOpenFilePicker({types,multiple:false});
  await load(file,link);
 });
 async function load(selected,previous){
  const file=await selected.getFile();
  const data=await readSheets(file,selected===link?.handle?previous:null);
  handle=selected;stamp=fileStamp(file);sheets=data;
  q('[data-current]').hidden=true;
  q('[data-setup]').hidden=false;
  q('[data-picker] p').hidden=true;
  q('[data-name]').textContent=file.name;
  q('[data-worksheet]').hidden=sheets.length===1;
  choices(worksheet,sheets.map(s=>s.sheet),previous?.sheet);
  submit.hidden=false;
  submit.textContent=link?.paused?'Update & resume':link?'Update link':'Link & update';
  selectSheet(previous);
 }
 function selectSheet(previous){
  sheet=sheets[worksheet.selectedIndex];
  const common=fields.find(f=>/^(holeid|boreholeid|id|assetid|siteid)$/i.test(normal(f))&&sheet.fields.some(k=>normal(k)===normal(f)))||fields.find(f=>sheet.fields.includes(f));
  choices(layerKey,['',...fields],previous?.layerKey||common);layerKey.options[0].text='Choose field';
  choices(rowKey,['',...sheet.fields],previous?.rowKey||sheet.fields.find(k=>normal(k)===normal(layerKey.value)));rowKey.options[0].text='Choose column';
  mappings.replaceChildren();
  if(previous?.columns)for(const pair of previous.columns)addPair(...pair);
  else addPair();
  preview();
 }
 function addPair(from='',to=''){
  const row=document.createElement('div');row.className='sheet-pair';
  row.innerHTML='<select aria-label="Spreadsheet column"></select><select aria-label="Layer field"></select><button type="button" aria-label="Remove mapping">×</button>';
  const [src,dest]=row.querySelectorAll('select');
  choices(src,['',...sheet.fields.filter(k=>k!==rowKey.value&&!k.startsWith('_'))],from);
  src.options[0].text='Choose column';
  function setDestination(preferred){
   const names=fields.filter(k=>k!==layerKey.value);
   const existing=names.find(k=>normal(k)===normal(src.value));
   const create=src.value&&src.value!==layerKey.value&&!names.includes(src.value);
   if(create)names.push(src.value);
   choices(dest,['',...names],preferred??(existing||src.value));
   dest.options[0].text='Choose field';
   if(create)dest.options[dest.options.length-1].text='New · '+src.value;
  }
  setDestination(to||undefined);
  src.onchange=()=>{setDestination();preview();};
  dest.onchange=preview;
  row.querySelector('button').onclick=()=>{row.remove();preview();};
  mappings.append(row);
 }
 function options(){
  return {handle,sheet:sheet.sheet,header:sheet.header,table:sheet.table,layerKey:layerKey.value,rowKey:rowKey.value,
   columns:[...mappings.children].map(r=>[...r.querySelectorAll('select')].map(s=>s.value))};
 }
 function preview(){
  error.textContent='';submit.disabled=true;
  const note=q('[data-preview]'),config=options(),review=q('[data-review]');
  review.hidden=true;
  const list=review.querySelector('div');list.replaceChildren();
  if(!config.layerKey||!config.rowKey){note.textContent='Choose two columns with matching IDs.';return;}
  if(!config.columns.length||config.columns.some(pair=>pair.includes(''))){note.textContent='Choose the columns to link.';return;}
  try{
   const plan=planUpdates(layer,sheet,config);
   note.textContent=`${plan.matched} matched · ${plan.changed} to update · ${plan.skipped} skipped`;
   if(plan.changed){
    review.hidden=false;
    let count=0;
    for(const [i,feature] of plan.fc.features.entries()){
     const original=layer.fc.features[i];
     if(feature===original)continue;
     if(count++===5)break;
     const line=document.createElement('p');
     const changes=config.columns.map(([,key])=>key).filter(k=>original.properties[k]!==feature.properties[k])
      .map(k=>k+' · '+(original.properties[k]??'—')+' → '+feature.properties[k]);
     line.textContent=original.properties[config.layerKey]+' · '+changes.join(', ');
     list.append(line);
    }
    review.querySelector('summary').textContent=plan.changed>5?'Preview first 5 changes':'Preview changes';
    review.open=!!state?.detail;
   }
   submit.disabled=false;
  }catch(e){note.textContent='';error.textContent=e.message;}
 }
 worksheet.onchange=()=>selectSheet();
 layerKey.onchange=rowKey.onchange=()=>{mappings.replaceChildren();addPair();preview();};
 q('[data-add]').onclick=()=>{addPair();preview();};
 form.onsubmit=e=>{
  e.preventDefault();
  if(submit.hidden||submit.disabled)return;
  void run(async()=>{
   if(fileStamp(await handle.getFile())!==stamp)throw Error('The file changed. Choose it again to check the latest values.');
   const config=options(),plan=planUpdates(layer,sheet,config);
   await actions.apply(config,plan,stamp);
   dialog.close();
  });
 };
 return dialog;
}
