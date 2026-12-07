const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {JSDOM}=require('../fieldops-maps/node_modules/jsdom');
const runtime=fs.readFileSync(require('node:path').join(__dirname,'../docs/workspace/runtime.js'),'utf8');
const source=runtime.slice(runtime.indexOf('function ocrInput('),runtime.indexOf('async function importReviewedOcrFile('));
function setup(){
 const dom=new JSDOM('<div id="ocr-preview-panel"></div>');
 const data={date:'01/12/2026',hole_num:'CD1839C',source_pages:[
  {page:1,log_number:'101799',activity_count:1,report_comments:'Steering ram leaking',consumables_notes:null},
  {page:2,log_number:'101798',activity_count:1,report_comments:'Waiting for water',consumables_notes:'6 x PVC PN12 casing used'}
 ],activities:[
  {hole_num:'CD1839C',comments:'Travel to site',time_from:'05:30',time_to:'06:00',total_time:'0:30',source_page:2,source_log_number:'101798'},
  {hole_num:'CD1839C',comments:'Travel to camp',time_from:'16:30',time_to:'17:30',total_time:'0:15',source_page:1,source_log_number:'101799'}
 ]};
 const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const context=vm.createContext({document:dom.window.document,ocrCurrentData:data,ocrCurrentFile:{name:'two-sheets.pdf'},
  ocrPreviewContractor:'DEPCO Drilling',ocrImportScope:{contractor:'DEPCO Drilling'},ocrContractRates:[],
  ocrCurrentIntegrityCheck:{warnings:[{issue:'PDF page 1: written duration differs from clock times.'}]},
  ocrPreviewIndex:0,ocrPendingFiles:[{}],ocrPricingDirty:false,esc:escape,attr:escape,
  importReviewedOcrFile(){},previewNextOcrFile(){},cur:value=>'$'+value,toast(){},fetch(){throw Error('Unexpected network call');}});
 vm.runInContext(source,context);context.renderOcrPreview();return {context,document:dom.window.document};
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
