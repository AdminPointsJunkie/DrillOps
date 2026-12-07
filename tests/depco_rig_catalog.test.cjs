const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
let JSDOM;
try{({JSDOM}=require('jsdom'));}catch{({JSDOM}=require('../fieldops-maps/node_modules/jsdom'));}
const root=path.resolve(__dirname,'..'),runtime=fs.readFileSync(path.join(root,'docs/workspace/runtime.js'),'utf8');
const source=runtime.slice(runtime.indexOf('let depcoRigSchedulesData='),runtime.indexOf('function renderRateLibrarySummary('))
  +runtime.slice(runtime.indexOf('async function initRatesTab('),runtime.indexOf('async function loadRates('))
  +runtime.slice(runtime.indexOf('function depcoOcrContractWarning('),runtime.indexOf('async function refreshDepcoOcrPrices('));
const schedules=[
 {id:2,name:'Argo DR17 schedule',contractor:'DEPCO Drilling',rig_no:'DR17',rig_model:'UDR650',status:'Active',pricing_available:true,start_date:'2025-01-01',source_reference:'Approved UDR650 rate schedule',rate_count:3,
  rates:[{cost_code:'DEPCO_A_RIG_RATE',name:'Active Rig Rate',unit:'hour',charge:630,status:'Active',depth_from:null,depth_to:null},
   {cost_code:'DEPCO_A_PCD_90_125',name:'PCD 90–125 mm',unit:'metre',charge:45,status:'Active',depth_from:0,depth_to:50},
   {cost_code:'DEPCO_A_PCD_90_125',name:'PCD 90–125 mm',unit:'metre',charge:51,status:'Active',depth_from:50,depth_to:100}]},
 {id:3,name:'Gas Riser copied schedule',contractor:'DEPCO Drilling',rig_no:null,rig_model:null,status:'Needs Review',pricing_available:false,rate_count:1,
  rates:[{cost_code:'DEPCO_C_RIG_RATE',name:'Copied rate requiring verification',unit:'hour',charge:630,status:'Active'}]},
];
function fixture(){
 const dom=new JSDOM(fs.readFileSync(path.join(root,'docs/eos.html'),'utf8'));
 const calls=[],company={id:'argo',name:'ARGO'};
 const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const context=vm.createContext({document:dom.window.document,WORKSPACE_APP:'eos',activeContractor:'DEPCO Drilling',API:'/api',
  activeProjectName:'Ironbark',activeProgram:'Exploration',eosScopeVersion:0,projects:[{id:1,name:'Ironbark'}],
  dataCompany:()=>company,esc:escape,cur:value=>'$'+value,contractDateDisplay:value=>value||'--',
  populateCostContractProjectOptions(){},activeWorkspaceProject:()=>({id:1}),renderRateLibrarySummary(){},renderCostContracts(){},
  costContractsData:[],rateLibrarySummaryData:[],selectedCostContractId:null,
  renderDrillingRates(){},renderHourlyRates(){},renderConsumableRates(){},buildRateYearSelector(){},
  fetch:async url=>{calls.push(url);return {ok:true,json:async()=>url.includes('/rig-rate-schedules')?schedules:url.includes('/rates/years')?{years:[]}:[]};}});
 vm.runInContext(source,context);
 return {context,document:dom.window.document,calls,company};
}

test('DEPCO contracts and rate library show the approved rig across campaigns without project contract copies',async()=>{
 const {context,document,calls}=fixture();
 for(const [project,program] of [['Ironbark','Exploration'],['Carborough Downs','Gas Riser'],['Other ARGO campaign','SIS']]){
  context.activeProjectName=project;context.activeProgram=program;
  await context.loadCostContracts();
  const host=document.getElementById('depco-rig-contracts');
  assert.equal(host.hidden,false);assert.equal(document.getElementById('cost-contract-legacy').hidden,true);
  assert.match(host.textContent,/All ARGO sites, projects and campaigns/);
  assert.match(host.textContent,/DR17 · UDR650/);assert.match(host.textContent,/Approved rig schedule/);
  assert.match(host.textContent,/DEPCO_A_RIG_RATE/);assert.match(host.textContent,/\$630/);
  const rateRows=host.querySelectorAll('[data-rig-schedule="2"] tbody tr');
  assert.match(host.textContent,/Depth from \(m\)/);assert.match(host.textContent,/Depth to \(m\)/);
  assert.deepEqual([...rateRows].map(row=>[row.cells[2].textContent,row.cells[3].textContent,row.cells[5].textContent]),[['—','—','$630'],['0','50','$45'],['50','100','$51']], 'identical PCD descriptions show their distinct depth bands; missing depths never become zero');
  assert.equal(host.querySelectorAll('[contenteditable],input,select').length,0,'source rates are read-only');
 }
 await context.initRatesTab();
 assert.equal(document.getElementById('rates-legacy').hidden,true);
 assert.equal(document.getElementById('depco-rig-rates').hidden,false);
 assert.match(document.getElementById('depco-rig-rates').textContent,/DR17 · UDR650/);
 assert.equal(calls.length,4);
 assert.ok(calls.every(url=>/^\/api\/rig-rate-schedules\?_=[0-9]+$/.test(url)),'catalog requests have no campaign or project dependency');
});

test('an unverified copied schedule cannot be presented as an approved rig or UDR1200 schedule',async()=>{
 const {context,document}=fixture();await context.loadCostContracts();
 const unverified=document.querySelector('[data-rig-schedule="3"]');
 assert.match(unverified.textContent,/Rig not verified/);
 assert.match(unverified.textContent,/Needs Review — unavailable for pricing/);
 assert.doesNotMatch(unverified.textContent,/Approved rig schedule|UDR1200|DR17/);
 assert.match(unverified.textContent,/rig assignment and source rates must be verified/);
 assert.match(document.querySelector('[data-rig-schedule="2"]').textContent,/Source reference: Approved UDR650 rate schedule/);
});

test('switching away from DEPCO restores existing contracts and rate library behavior',async()=>{
 const {context,document,calls}=fixture();await context.loadCostContracts();await context.initRatesTab();
 context.activeContractor='Weatherford';await context.loadCostContracts();await context.initRatesTab();
 assert.equal(document.getElementById('depco-rig-contracts').hidden,true);
 assert.equal(document.getElementById('cost-contract-legacy').hidden,false);
 assert.equal(document.getElementById('depco-rig-rates').hidden,true);
 assert.equal(document.getElementById('rates-legacy').hidden,false);
 assert.ok(calls.some(url=>url.startsWith('/api/cost-contracts?')));
 assert.ok(calls.some(url=>url.startsWith('/api/rate-library-summary?')));
 assert.ok(calls.some(url=>url==='/api/rates/years?contractor=Weatherford'));
});

test('catalog responses cannot cross a company switch and failed loads do not expose legacy project rates',async()=>{
 const f=fixture();let finish;
 f.context.fetch=()=>new Promise(resolve=>{finish=resolve;});
 const loading=f.context.loadCostContracts();f.company.id='other';f.company.name='Other company';
 finish({ok:true,json:async()=>schedules});await loading;
 assert.doesNotMatch(f.document.getElementById('depco-rig-contracts').textContent,/DR17/);
 f.context.fetch=async()=>({ok:false});await f.context.loadCostContracts();
 assert.match(f.document.getElementById('depco-rig-contracts').textContent,/could not be loaded/);
 assert.equal(f.document.getElementById('cost-contract-legacy').hidden,true);
});

test('missing OCR prices identify the actual report rig without requiring a campaign-specific contract',()=>{
 const {context}=fixture();
 const warning=context.depcoOcrContractWarning({rig_no:'DR8',activities:[{}]},[]);
 assert.match(warning,/rig DR8/);assert.match(warning,/sites, projects and campaigns/);
 assert.doesNotMatch(warning,/exact project|for this project|another project|link an active/);
 assert.equal(context.depcoOcrContractWarning({rig_no:'DR17',activities:[{}]},[{}]),'');
 assert.equal(context.depcoOcrContractWarning({activities:[]},[]),'');
});
