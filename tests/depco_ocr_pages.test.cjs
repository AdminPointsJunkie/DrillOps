const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
let JSDOM;
try{({JSDOM}=require('jsdom'));}catch{({JSDOM}=require('../fieldops-maps/node_modules/jsdom'));}
const runtime=fs.readFileSync(require('node:path').join(__dirname,'../docs/workspace/runtime.js'),'utf8');
const source=runtime.slice(runtime.indexOf('function ocrInput('),runtime.indexOf('async function importReviewedOcrFile('));
function setup(change){
 const dom=new JSDOM('<button id="ocr-import-btn"></button><div id="ocr-import-log"></div><div data-ocr-import-status hidden></div><div id="ocr-preview-panel"></div>');
 const data={date:'01/12/2026',rig_no:'DR17',shift:'Day',hole_num:'CD1839C',source_pages:[
  {page:1,date:'1/12/26',rig_no:'17',shift:'day',log_number:'101799',activity_count:1,report_comments:'Steering ram leaking',consumables_notes:null},
  {page:2,date:'01/12/2026',rig_no:'Rig 017',shift:'Day shift',log_number:'101798',activity_count:1,report_comments:'Waiting for water',consumables_notes:'6 x PVC PN12 casing used'}
 ],crew:[{name:'D. Neil',role:'Driller',hours:'12',hours_basis:'Shift start/finish',source_page:2,source_log_number:'101798'}],
 consumables:[{consumable:'Cement',quantity:2.5,unit:'m3',hole_num:'IB676C',notes:'#C19053',source_page:1,source_log_number:'101799'}],activities:[
  {hole_num:'CD1839C',comments:'Travel to site',time_from:'05:30',time_to:'06:00',total_time:'0:30',source_page:2,source_log_number:'101798'},
  {hole_num:'CD1839C',comments:'Travel to camp',time_from:'16:30',time_to:'17:30',total_time:'0:15',source_page:1,source_log_number:'101799'}
 ]};
 if(change)change(data);
 const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const context=vm.createContext({document:dom.window.document,ocrCurrentData:data,ocrCurrentFile:{name:'two-sheets.pdf'},
  ocrPreviewContractor:'DEPCO Drilling',ocrImportScope:{contractor:'DEPCO Drilling'},ocrContractRates:[],
  ocrCurrentIntegrityCheck:{warnings:[{issue:'PDF page 1: written duration differs from clock times.'}]},
  ocrPreviewIndex:0,ocrPendingFiles:[{}],ocrPricingDirty:false,esc:escape,attr:escape,
  importReviewedOcrFile(){},previewNextOcrFile(){},cur:value=>'$'+value,toast(){},fetch(){throw Error('Unexpected network call');}});
 vm.runInContext(source,context);context.renderOcrPreview();return {context,document:dom.window.document,window:dom.window};
}
test('multi-sheet review shows page count, original log numbers, notes and duration warning',()=>{
 const {document}=setup(),panel=document.querySelector('#ocr-preview-panel');
 assert.match(panel.textContent,/2 source sheets · one daily report/);
 assert.deepEqual([...panel.querySelectorAll('[data-ocr-source-reference]')].map(el=>el.textContent),['PDF page 2 · Log 101798','PDF page 1 · Log 101799']);
 assert.match(panel.textContent,/Steering ram leaking/);assert.match(panel.textContent,/6 x PVC PN12 casing used/);
 assert.match(panel.textContent,/written duration differs/);
});
test('editing, deleting and adding review rows retain the correct source sheet without copying it onto new rows',()=>{
 const {context,document}=setup();
 document.querySelector('[data-ocr-row="0"][data-ocr-field="comments"]').value='Corrected description';
 let data=context.readOcrPreviewData();
 assert.equal(data.activities[0].source_page,2);assert.equal(data.activities[0].comments,'Corrected description');
 assert.equal(data.activities[1].total_time,'0:15','the handwritten duration is not silently replaced');
 document.querySelector('[data-remove-ocr-row="0"]').click();
 data=context.readOcrPreviewData();assert.equal(data.activities.length,1);assert.equal(data.activities[0].source_page,1);assert.equal(data.activities[0].source_log_number,'101799');
 document.querySelector('#ocr-add-row').click();data=context.readOcrPreviewData();
 assert.equal(data.activities[0].source_page,1);assert.equal(data.activities[1].source_page,undefined);
 assert.equal(data.source_pages.length,2,'original page evidence survives edits');
});
test('repricing receives and returns page evidence before reviewed import',async()=>{
 const {context}=setup();
 context.fetch=async(url,options)=>{
  assert.match(url,/\/import\/depco\/suggestions$/);const data=JSON.parse(options.body).ocr_data;
  assert.equal(data.activities[0].source_page,2);assert.equal(data.activities[1].source_log_number,'101799');
  return {ok:true,json:async()=>({ocr_data:data,contract_rates:[]})};
 };
 context.API='http://fixture';await context.refreshDepcoOcrPrices();
 assert.equal(context.readOcrPreviewData().activities[0].source_page,2);
});


function input(fixture,selector,value){
 const element=fixture.document.querySelector(selector);element.value=value;
 element.dispatchEvent(new fixture.window.Event('input',{bubbles:true}));
}
function change(fixture,selector,value){
 input(fixture,selector,value);
 fixture.document.querySelector(selector).dispatchEvent(new fixture.window.Event('change',{bubbles:true}));
}

test('correcting missing date and rig automatically matches codes without confirming source sheets',async()=>{
 const fixture=setup(data=>{data.date=null;data.rig_no=null;data.identity_review_required=true;});
 const {context,document}=fixture;let requests=0;
 context.API='http://fixture';context.fetch=async(url,options)=>{
  requests++;const data=JSON.parse(options.body).ocr_data;
  assert.equal(data.date,'01/12/2026');assert.equal(data.rig_no,'DR17');
  data.activities[0].pricing={code:'TEST_TRAVEL',unit_rate:350,line_cost:0};
  return {ok:true,json:async()=>({ocr_data:data,contract_rates:[]})};
 };
 change(fixture,'[data-ocr-header="date"]','31/11/2026');
 change(fixture,'[data-ocr-header="rig_no"]','DR17');
 assert.equal(requests,0,'incomplete or invalid identities do not request matching');
 change(fixture,'[data-ocr-header="date"]','01/12/2026');
 assert.equal(requests,1);assert.equal(document.querySelector('#ocr-refresh-prices').disabled,true);
 assert.match(document.querySelector('#ocr-refresh-prices').textContent,/Matching/);
 await new Promise(setImmediate);
 assert.match(document.querySelector('[data-ocr-pricing]').textContent,/TEST_TRAVEL/);
 assert.equal(document.querySelector('#ocr-refresh-prices').disabled,false);
 assert.equal(document.querySelector('#ocr-confirm-import').disabled,true,'matching never confirms source sheets');
 assert.equal(context.readOcrPreviewData().source_pages[0].date,'1/12/26');
});

test('a later rig correction wins over a slow earlier suggestions response',async()=>{
 const fixture=setup(),{context,document}=fixture;const pending=[];
 context.API='http://fixture';context.fetch=(url,options)=>new Promise(resolve=>pending.push({data:JSON.parse(options.body).ocr_data,resolve}));
 change(fixture,'[data-ocr-header="rig_no"]','DR18');
 change(fixture,'[data-ocr-header="rig_no"]','DR17');
 assert.equal(pending.length,2);
 pending[1].resolve({ok:true,json:async()=>({ocr_data:pending[1].data,contract_rates:[]})});
 await new Promise(setImmediate);
 pending[0].resolve({ok:true,json:async()=>({ocr_data:pending[0].data,contract_rates:[]})});
 await new Promise(setImmediate);
 assert.equal(context.ocrCurrentData.rig_no,'DR17');
 assert.equal(document.querySelector('[data-ocr-header="rig_no"]').value,'DR17');
});

test('failed automatic matching preserves edits and allows a manual retry',async()=>{
 const fixture=setup(),{context,document}=fixture;let message='';
 context.API='http://fixture';context.toast=text=>{message=text;};
 context.fetch=async()=>{throw Error('Network unavailable');};
 change(fixture,'[data-ocr-header="rig_no"]','DR18');
 await new Promise(setImmediate);
 assert.equal(context.readOcrPreviewData().rig_no,'DR18');assert.equal(context.ocrPricingDirty,true);
 assert.equal(document.querySelector('#ocr-refresh-prices').disabled,false);
 assert.match(message,/Could not refresh code suggestions/);
});

test('a suggestions response cannot overwrite a newly opened file',async()=>{
 const {context}=setup();let resolve;
 context.API='http://fixture';context.fetch=()=>new Promise(done=>{resolve=done;});
 const request=context.refreshDepcoOcrPrices();
 context.ocrCurrentFile={name:'next-report.pdf'};
 context.ocrCurrentData={date:'02/12/2026',rig_no:'DR18',activities:[]};context.renderOcrPreview();
 resolve({ok:true,json:async()=>({ocr_data:{date:'01/12/2026',rig_no:'DR17',activities:[]},contract_rates:[]})});
 await request;assert.equal(context.ocrCurrentData.rig_no,'DR18');
});
function confirmPages(fixture){
 fixture.document.querySelectorAll('[data-ocr-page-confirm]').forEach(element=>{
  if(!element.checked)element.click();
 });
}
function mismatch(){return setup(data=>{
 data.date=null;data.identity_review_required=true;
 data.source_pages[1].date='7/12/2026';
 data.source_pages[1].identity_original={date:'7/12/2016',rig_no:'17',shift:'Day'};
 data.source_pages[1].identity_reread_error='Header remains uncertain';
});}
function correctMismatch(fixture){
 input(fixture,'[data-ocr-header="date"]','01/12/2026');
 input(fixture,'[data-ocr-page-index="1"][data-ocr-page-field="date"]','1/12/26');
 confirmPages(fixture);
}

test('matching source identities accept equivalent date, rig and shift notation without extra clicks',()=>{
 const fixture=setup();
 assert.equal(fixture.document.querySelector('#ocr-confirm-import').disabled,false);
 assert.equal(fixture.document.querySelector('[data-ocr-page-confirm]').checked,false);
 assert.match(fixture.document.querySelector('[data-ocr-source-pages]').textContent,/OCR reading: Date 1\/12\/26 · Rig 17 · Shift day/);
 for(const [raw,expected] of [['1/12/26','2026-12-01'],['2026-12-01','2026-12-01'],['1/12/68','2068-12-01'],['1/12/69','1969-12-01'],['29/2/2024','2024-02-29'],['29/2/2026',null],['31/4/2026',null]]){
  assert.equal(fixture.context.ocrIdentityDate(raw),expected,raw);
 }
});

test('conflicting dates retain all rows and both readings, block import until each corrected sheet is explicitly confirmed',()=>{
 const fixture=mismatch(),{document,context}=fixture;
 const button=document.querySelector('#ocr-confirm-import');
 assert.equal(button.disabled,true);assert.equal(document.querySelector('[data-ocr-source-details]').open,true);
 assert.equal(document.querySelectorAll('[data-ocr-activity]').length,2);
 assert.match(document.querySelector('[data-ocr-source-pages]').textContent,/First reading: Date 7\/12\/2016/);
 assert.match(document.querySelector('[data-ocr-source-pages]').textContent,/Header remains uncertain/);
 input(fixture,'[data-ocr-header="date"]','01/12/2026');
 confirmPages(fixture);assert.equal(button.disabled,true,'confirmations cannot override different page identities');
 assert.match(document.querySelector('[data-ocr-identity-status]').textContent,/PDF page 2/);
 input(fixture,'[data-ocr-page-index="1"][data-ocr-page-field="date"]','1/12/26');
 assert.equal(document.querySelector('[data-ocr-page-confirm="1"]').checked,false,'editing a page invalidates its confirmation');
 assert.equal(button.disabled,true);
 document.querySelector('[data-ocr-page-confirm="1"]').click();assert.equal(button.disabled,false);
 const data=context.readOcrPreviewData();
 assert.equal(data.source_pages[1].date,'7/12/2026','raw OCR remains unchanged');
 assert.equal(data.source_pages[1].identity_original.date,'7/12/2016');
 assert.equal(data.source_pages[1].reviewed_identity.date,'1/12/26');
 assert.equal(data.source_pages[1].identity_confirmed,true);
 input(fixture,'[data-ocr-header="date"]','02/12/2026');
 assert.equal(button.disabled,true);
 assert.equal([...document.querySelectorAll('[data-ocr-page-confirm]')].some(el=>el.checked),false,'global identity edits invalidate all page confirmations');
});

test('source conflicts are blocked even without a backend flag and invalid calendar dates cannot be confirmed',()=>{
 const fixture=setup(data=>{data.source_pages[1].date='2/12/2026';});
 assert.equal(fixture.document.querySelector('#ocr-confirm-import').disabled,true);
 input(fixture,'[data-ocr-header="date"]','31/11/2026');
 for(const element of fixture.document.querySelectorAll('[data-ocr-page-field="date"]'))input(fixture,'[data-ocr-page-index="'+element.getAttribute('data-ocr-page-index')+'"][data-ocr-page-field="date"]','31/11/2026');
 confirmPages(fixture);
 assert.equal(fixture.document.querySelector('#ocr-confirm-import').disabled,true);
 assert.match(fixture.document.querySelector('[data-ocr-identity-status]').textContent,/Enter the report date/);
});

test('reviewed page identity and confirmations survive activity changes and suggestion refresh',async()=>{
 const fixture=mismatch(),{context,document}=fixture;correctMismatch(fixture);
 document.querySelector('[data-remove-ocr-row="0"]').click();
 document.querySelector('#ocr-add-row').click();
 assert.equal(document.querySelector('#ocr-confirm-import').disabled,false);
 assert.equal(context.readOcrPreviewData().source_pages[1].identity_confirmed,true);
 context.fetch=async(url,options)=>{
  const data=JSON.parse(options.body).ocr_data;
  assert.equal(data.source_pages[1].date,'7/12/2026');
  assert.equal(data.source_pages[1].reviewed_identity.date,'1/12/26');
  assert.equal(data.source_pages.every(page=>page.identity_confirmed),true);
  return {ok:true,json:async()=>({ocr_data:data,contract_rates:[]})};
 };
 context.API='http://fixture';await context.refreshDepcoOcrPrices();
 assert.equal(document.querySelector('#ocr-confirm-import').disabled,false);
 assert.equal(context.readOcrPreviewData().source_pages[1].reviewed_identity.date,'1/12/26');
});


test('directly invoking import cannot bypass the unresolved identity guard',async()=>{
 const fixture=mismatch(),{context}=fixture;
 const importer=runtime.slice(runtime.indexOf('async function importReviewedOcrFile('),runtime.indexOf('function finishOcrPreviews('));
 vm.runInContext(importer,context);
 let requests=0,message='';
 context.fetch=async()=>{requests++;throw Error('Should not import');};
 context.toast=text=>{message=text;};
 await context.importReviewedOcrFile();
 assert.equal(requests,0);assert.match(message,/Enter the report date/);
});

test('failed import is visible beside retry, preserves edits, and prevents duplicate requests while saving',async()=>{
 const {context,document}=setup();
 vm.runInContext(runtime.slice(runtime.indexOf('async function importReviewedOcrFile('),runtime.indexOf('function finishOcrPreviews(')),context);
 context.FormData=class {append(){}set(){}};context.API='http://fixture';
 let release,requests=0;
 context.fetch=()=>{requests++;return new Promise(resolve=>{release=resolve;});};
 const field=document.querySelector('[data-ocr-row="0"][data-ocr-field="bit_type"]');field.value='PQ';
 const pending=context.importReviewedOcrFile();
 assert.equal(field.disabled,true);
 assert.equal(document.querySelector('#ocr-refresh-prices').disabled,true);
 assert.match(document.querySelector('#ocr-import-btn').textContent,/Importing/);
 context.updateOcrIdentityReview();assert.equal(document.querySelector('#ocr-confirm-import').disabled,true);
 await context.importReviewedOcrFile();assert.equal(requests,1);
 release({ok:false,status:400,json:async()=>({detail:'Activity 1: Bit / core is PQ, but the comments mention PCD.'})});await pending;
 const footer=document.querySelector('[data-ocr-review-actions]');
 assert.match(footer.textContent,/Import blocked — this file is not saved/);
 assert.match(footer.textContent,/comments mention PCD/);
 assert.match(footer.textContent,/Go to activity 1/);
 assert.equal(document.querySelector('#ocr-import-btn .spinner'),null);
 assert.equal(field.value,'PQ');assert.equal(field.disabled,false);
 assert.equal(document.querySelector('#ocr-confirm-import').disabled,false);
 assert.equal(context.ocrPreviewIndex,0);
 context.ocrCurrentData=context.readOcrPreviewData();context.renderOcrPreview();
 assert.match(document.querySelector('[data-ocr-review-actions]').textContent,/comments mention PCD/);
 context.fetch=async()=>({ok:true,json:async()=>({status:'imported',rows:2,date:'01/12/2026'})});
 context.updateDbCount=async()=>{};
 await context.importReviewedOcrFile();
 assert.equal(context.ocrPreviewIndex,1);
 assert.match(document.querySelector('#ocr-import-log').textContent,/2 activities/);
});

test('network failure reports an unconfirmed result instead of claiming nothing was saved',async()=>{
 const {context,document}=setup();
 vm.runInContext(runtime.slice(runtime.indexOf('async function importReviewedOcrFile('),runtime.indexOf('function finishOcrPreviews(')),context);
 context.FormData=class {append(){}set(){}};context.API='http://fixture';
 context.fetch=async()=>{throw Error('Connection lost');};await context.importReviewedOcrFile();
 assert.match(document.querySelector('[data-ocr-review-actions]').textContent,/Import not confirmed/);
 assert.match(document.querySelector('[data-ocr-review-actions]').textContent,/Connection lost/);
 assert.equal(document.querySelector('#ocr-import-btn .spinner'),null);
});

test('people and materials can be reviewed, added and removed without losing source references',()=>{
 const {context,document}=setup();
 assert.match(document.querySelector('[data-ocr-resource-section="crew"]').textContent,/People \(1\)/);
 document.querySelector('[data-ocr-resource="crew"] [data-ocr-resource-field="name"]').value='D. NEIL';
 document.querySelector('[data-ocr-resource="crew"] [data-ocr-resource-field="hours"]').value='11.5';
 document.querySelector('[data-ocr-resource="consumables"] [data-ocr-resource-field="quantity"]').value='3';
 let data=context.readOcrPreviewData();
 assert.equal(data.crew[0].name,'D. NEIL');assert.equal(data.crew[0].hours,'11.5');assert.equal(data.crew[0].source_page,2);
 assert.equal(data.consumables[0].quantity,'3');assert.equal(data.consumables[0].notes,'#C19053');
 document.querySelector('[data-add-ocr-resource="crew"]').click();
 data=context.readOcrPreviewData();assert.equal(data.crew.length,2);assert.equal(data.crew[1].source_page,undefined);
 document.querySelector('[data-remove-ocr-resource="consumables"]').click();
 assert.equal(context.readOcrPreviewData().consumables.length,0);
 document.querySelector('[data-remove-ocr-row="0"]').click();
 data=context.readOcrPreviewData();assert.equal(data.crew[0].hours,'11.5');assert.equal(data.crew[0].source_log_number,'101798');
});

test('source text is escaped in editable people and consumables fields',()=>{
 const {context,document}=setup();context.ocrCurrentData.crew[0].name='<img src=x onerror=alert(1)>';
 context.ocrCurrentData.consumables[0].notes='\" autofocus onfocus=alert(1)';context.renderOcrPreview();
 assert.equal(document.querySelectorAll('img,[onfocus],[onerror]').length,0);
 assert.equal(context.readOcrPreviewData().crew[0].name,'<img src=x onerror=alert(1)>');
});
test('correcting printed DAR numbers updates only their own page references and preserves the source',()=>{
 const {context,document}=setup();
 document.querySelector('[data-ocr-page-dar="2"]').value='101788';
 const data=context.readOcrPreviewData();
 assert.equal(data.source_pages[1].log_number,'101788');
 assert.equal(data.activities[0].source_log_number,'101788');
 assert.equal(data.activities[1].source_log_number,'101799');
 assert.equal(data.crew[0].source_log_number,'101788');
 assert.equal(context.ocrCurrentData.source_pages[1].log_number,'101798');
});
