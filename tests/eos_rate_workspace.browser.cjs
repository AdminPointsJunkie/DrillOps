const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');

(async()=>{
 const docs=path.resolve('docs'),shots=path.resolve('tmp/eos-layout-shots');fs.mkdirSync(shots,{recursive:true});
 const server=http.createServer((req,res)=>{
  const file=path.resolve(docs,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname));
  if(!file.startsWith(docs+path.sep)){res.writeHead(403).end();return;}
  fs.readFile(file,(err,body)=>{if(err){res.writeHead(404).end();return;}res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'})[path.extname(file)]||'application/octet-stream');res.end(body);});
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
 const context=await browser.newContext({viewport:{width:1440,height:1000}});
 const contractors=['Mitchells Drilling','DEPCO Drilling','LMP'].map(name=>({name,category:name==='LMP'?'Earthworks':'Drilling',eos_reports_enabled:true,eos_imports_enabled:true}));
 const contracts=[{id:1,name:'Ironbark 2026',contractor:'Mitchells Drilling',status:'Active',project_id:1,project_name:'Ironbark',client_name:'Example company',start_date:'2026-06-23',rate_year:'2026',rate_count:35},{id:2,name:'Exploration revision',contractor:'Mitchells Drilling',status:'Draft',project_id:1,project_name:'Ironbark',rate_year:'2026'}];
 let contractRates=[...Array.from({length:30},(_,i)=>({id:i+1,contract_id:1,section:'Time Activities',name:i===0?'Adverse "Drilling"':`Activity ${String(i).padStart(2,'0')}`,rig_type:'All',category:'Active (productive)',unit:'hour',charge:725,reference_name:'A_'+i,status:i===29?'Inactive':'Active'})),
  {id:31,contract_id:1,section:'Drilling Rates',name:'HQ3 Coring',depth_from:0,depth_to:100,charge:190,unit:'Per Metre',status:'Active'},
  {id:32,contract_id:1,section:'Drilling Rates',name:'HQ3 Coring',depth_from:100,depth_to:200,charge:238,unit:'Per Metre',status:'Active'},
  {id:33,contract_id:1,section:'Consumables',name:'Cement 20kg',unit:'each',charge:16.87,status:'Active'}];
 const library={drilling:[{id:41,year:'2026',bit_type:'HQ3 Coring',depth_from:0,depth_to:100,rate:190}],hourly:[{id:51,year:'2026',code:'STANDBY',description:'Standby',unit:'hour',rate:650}],consumables:[{id:61,year:'2026',product:'Cement',description:'20kg bag',unit:'each',unit_price:16.87}]};
 const rigSchedules=[{id:5,name:'DR17 approved schedule',contractor:'DEPCO Drilling',rig_no:'DR17',rig_model:'UDR650',status:'Active',pricing_available:true,start_date:'2025-01-01',source_reference:'Approved UDR650 source',rates:[{section:'Time Activities',name:'Active Rig Rate',charge:630,unit:'hour',status:'Active',cost_code:'RIG'},{section:'Drilling Rates',name:'PCD',depth_from:0,depth_to:50,charge:45,unit:'metre',status:'Active'},{section:'Drilling Rates',name:'PCD',depth_from:50,depth_to:100,charge:51,unit:'metre',status:'Active'}]}, {id:6,name:'Copied source',contractor:'DEPCO Drilling',status:'Needs Review',pricing_available:false,rates:[]}];
 rigSchedules.push({id:7,name:'Sample PDF source',contractor:'DEPCO Drilling',status:'Needs Review',pricing_available:false,source_reference:'Sample schedule.pdf',rates:[
  {name:'BOP Equipment',section:'Equipment',unit:'actual cost',charge:null,charge_basis:'at_cost',estimated_charge:555,estimate_unit:'day',conditions:'Estimate only; excludes freight.',reference_name:'Sample schedule.pdf | p. 3',source_document:{title:'Sample schedule.pdf',currency:'AUD',tax_basis:'Excludes GST',conditions:['Written approval required.', '<img src=x onerror=alert(1)>'] }},
  {name:'Plant mobilisation',section:'Equipment',charge:1200,unit:'each',additional_charges:'VEMP charges',conditions:'VEMP additional.'},
  {name:'Accommodation',section:'Miscellaneous',charge:null,charge_basis:'cost_plus',markup_percent:10,unit:'actual cost'},
  {name:'Unavailable drilling',section:'Drilling Rates',depth_from:0,depth_to:100,charge:null,charge_basis:'not_applicable',unit:'metre'},
  {name:'Consumables at cost',section:'Consumables',charge:null,charge_basis:'at_cost',unit:'actual cost'}
 ]});
 rigSchedules.push({id:8,name:'DR28 Package A',contractor:'DEPCO Drilling',rig_no:'DR28',rig_model:'UDR1200',status:'Active',pricing_available:true,start_date:'2026-09-01',rates:[
  {name:'Site move',section:'Time Activities',rig_no:'DR28',rig_type:'UDR1200',charge:873,unit:'hour',status:'Active',cost_code:'DEPCO_DR28_A_SITE_MOVE',source_cost_code:'ARGO_SOR_A_048',source_rate_name:'UDR1200 — Active Rig Rate',conditions:'Site move uses the active rig rate; not an additional charge.',reference_name:'ARGO Contract SOR.pdf | Table C1.3 | p. 16'},
  {name:'Tripping rods',section:'Time Activities',charge:873,unit:'hour',status:'Active',cost_code:'DEPCO_DR28_A_TRIPPING_RODS',source_cost_code:'ARGO_SOR_A_048',source_rate_name:'UDR1200 — Active Rig Rate'}
 ]});
 let writes=[],failWrite=false,failLibrary=false,holdContract=false,release;
 await context.addInitScript(()=>{
  localStorage.setItem('drillops_supabase_session',JSON.stringify({access_token:'test',expires_at:9999999999,user:{id:'test-user'}}));
  localStorage.setItem('drillops_business_scope',JSON.stringify({subject:'test-user',workspace_id:'w',project_id:'p',campaign_id:'c'}));
  sessionStorage.setItem('drillops_contractor','Mitchells Drilling');
 });
 const api=async route=>{
  const url=new URL(route.request().url()),p=url.pathname,method=route.request().method();let data=[];
  if(method!=='GET'&&method!=='OPTIONS'){
   const payload=route.request().postDataJSON();writes.push({p,method,payload});
   if(failWrite)return route.fulfill({status:503,json:{detail:'Temporary failure'}});
   if(p.startsWith('/cost-contract-rates/'))Object.assign(contractRates.find(r=>r.id===Number(p.split('/').at(-1))),payload);
   if(p==='/cost-contract-rates')contractRates.push({...payload,id:100});
   const match=p.match(/^\/rates\/(drilling|hourly|consumables)\/(\d+)$/);if(match)Object.assign(library[match[1]].find(r=>r.id===Number(match[2])),payload);
   return route.fulfill({json:{status:'updated'}});
  }
  if(p==='/mobile/me')data={name:'Example user',role:'System Administrator',management_portal_access:true,apps:['eos'],owner:true};
  if(p==='/platform/context')data={platform_admin:true,workspaces:[{id:'w',name:'Example company',role:'owner'}],projects:[{id:'p',workspace_id:'w',name:'Exploration'}],campaigns:[{id:'c',workspace_id:'w',project_id:'p',name:'Ironbark 2026',legacy_name:'Ironbark',legacy_program:'Exploration',client_id:1}],shares:[]};
  if(p==='/contractors')data=contractors;
  if(p==='/clients')data=[{id:1,name:'Example company',status:'Active'}];
  if(p==='/projects')data=[{id:1,client_id:1,name:'Ironbark',program:'Exploration'}];
  if(p==='/activity-report-data')data={activities:[],crew:[],consumables:[],report_approvals:[],activity_sheet_locks:[]};
  if(p==='/filters')data={dates:[],holes:[],sites:[],codes:[]};
  if(p==='/cost-contracts')data=contracts;
  if(p==='/cost-contracts/1'&&holdContract){holdContract=false;await new Promise(resolve=>release=resolve);}
  if(/^\/cost-contracts\/\d+$/.test(p))data=contracts.find(c=>c.id===Number(p.split('/').at(-1)));
  if(p==='/cost-contract-rates')data=contractRates.filter(r=>r.contract_id===Number(url.searchParams.get('contract_id')));
  if(p==='/rates/years')data={years:['2026','2025']};
  if(/^\/rates\/(drilling|hourly|consumables)$/.test(p)){if(failLibrary)return route.fulfill({status:503,json:{detail:'Unavailable'}});data=library[p.split('/').at(-1)];}
  if(p==='/rig-rate-schedules')data=rigSchedules;
  if(p==='/eos/lmp/catalog')data={version:'Supplied 2026',rates:[{id:'LMP-001',name:'Operator',group:'Labour',rate:'90',unit:'hr',page:1},{id:'LMP-002',name:'Dozer D6',group:'Plant',rate:'120',unit:'hr',minimum:100,minimum_basis:'month',mobilisation:'0',demobilisation:'1500',page:2}],activity_codes:[],can_import:true};
  if(p==='/eos/lmp/report')data={rows:[],totals:{},warnings:[],page_states:[]};
  if(p==='/eos/lmp/pages')data={pages:[],next:null};
  if(p==='/eos/lmp/fleet')data={fleet:[],can_manage:true};
  await route.fulfill({json:data});
 };
 await context.route('http://localhost:8000/**',api);await context.route('https://api.drillops.com.au/**',api);
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 const nav=async view=>page.locator('.drawer-nav-item[data-page="'+view+'"]').click();
 const category=async name=>page.locator('.page.active .contract-side').getByRole('button',{name:new RegExp('^'+name+'\\s')}).click();
 const sheet=page.locator('#eos-rate-drawer');
 try{
  await page.goto('http://127.0.0.1:'+server.address().port+'/eos.html');
  await page.waitForFunction(()=>document.getElementById('eos-contractor-filter')?.options.length===3);
  await nav('cost-contracts');await page.getByRole('button',{name:'Ironbark 2026',exact:true}).click();
  await page.locator('#eos-contract-workspace .eos-rate-grid').waitFor();
  assert.equal(await page.locator('#eos-contract-list').isVisible(),false);
  assert.equal(await page.locator('.page.active .contract-side button').count(),9);
  await page.screenshot({path:path.join(shots,'contract-desktop.png')});
  await page.locator('#eos-contract-workspace .eos-rate-filters summary').click();await page.getByLabel('Rate status',{exact:true}).selectOption('Inactive');assert.match(await page.locator('#eos-contract-workspace .eos-rate-grid').innerText(),/Activity 29/);assert.doesNotMatch(await page.locator('#eos-contract-workspace .eos-rate-grid').innerText(),/Activity 01/);await page.getByLabel('Rate status',{exact:true}).selectOption('');await page.locator('#eos-contract-workspace .eos-rate-filters summary').click();
  await page.getByRole('button',{name:'Next rate page'}).click();assert.match(await page.locator('.page.active .eos-rate-workspace .eos-rate-pagination').innerText(),/Page 2 of 2/);
  await page.getByRole('searchbox',{name:'Search rates'}).fill('Adverse');assert.match(await page.locator('.page.active .eos-rate-workspace .eos-rate-pagination').innerText(),/Showing 1 rates/);
  await page.getByRole('button',{name:'Adverse "Drilling"',exact:true}).click();
  assert.equal(await sheet.getByLabel('Name',{exact:false}).first().inputValue(),'Adverse "Drilling"');
  await sheet.getByLabel('Charge',{exact:true}).fill('800');await sheet.getByRole('button',{name:'Cancel',exact:true}).click();assert.equal(writes.length,0,'cancel never persists');
  await page.getByRole('button',{name:'Adverse "Drilling"',exact:true}).click();await sheet.getByLabel('Charge',{exact:true}).fill('800');failWrite=true;
  await sheet.getByRole('button',{name:'Save rate'}).click();await sheet.getByRole('alert').filter({hasText:'could not be saved'}).waitFor();assert.equal(await sheet.getByLabel('Charge',{exact:true}).inputValue(),'800');
  failWrite=false;await sheet.getByRole('button',{name:'Save rate'}).click();await sheet.waitFor({state:'hidden'});await page.getByRole('button',{name:'Adverse "Drilling"',exact:true}).waitFor();assert.equal(contractRates[0].charge,800);
  assert.equal(writes.at(-1).method,'PATCH');assert.equal(writes.at(-1).p,'/cost-contract-rates/1');
  await page.getByRole('searchbox',{name:'Search rates'}).fill('');await category('Drilling Rates');
  assert.equal(await page.locator('.page.active .eos-rate-group').count(),1);assert.match(await page.locator('.page.active .eos-rate-grid:visible').innerText(),/100 – 200/);
  await page.getByRole('button',{name:'0 – 100',exact:true}).click();await sheet.getByLabel('Depth to (m)').fill('0');const before=writes.length;await sheet.getByRole('button',{name:'Save rate'}).click();assert.equal(writes.length,before);assert.match(await sheet.innerText(),/must be greater/);await sheet.getByRole('button',{name:'Cancel',exact:true}).click();
  await category('MDR / MSE');assert.match(await page.locator('.page.active .eos-rate-grid:visible').innerText(),/No minimum drilling rate schedule/);assert.equal(await page.locator('.page.active [data-add]').count(),0);
  await category('Consumables');await page.getByRole('button',{name:'Add rate',exact:true}).click();await sheet.getByLabel('Name',{exact:false}).first().fill('New additive');await sheet.getByLabel('Charge',{exact:true}).fill('25');await sheet.getByRole('button',{name:'Save rate'}).click();await sheet.waitFor({state:'hidden'});await page.getByRole('button',{name:'New additive',exact:true}).waitFor();assert.equal(writes.at(-1).method,'POST');assert.equal(writes.at(-1).payload.section,'Consumables');assert.equal(writes.at(-1).payload.contract_id,1);
  await page.locator('.eos-rate-breadcrumb button').click();assert.equal(await page.locator('#eos-contract-list').isVisible(),true);
  await page.locator('.eos-register-columns summary').click();await page.locator('.eos-register-columns').getByLabel('Rate lines',{exact:true}).uncheck();assert.equal(await page.locator('#cost-contract-register th').filter({hasText:'Rate lines'}).isVisible(),false);await page.locator('.eos-register-columns summary').click();await page.locator('#cost-contract-search').fill('no matching contract');assert.match(await page.locator('#cost-contract-body').innerText(),/No cost contracts match/);await page.locator('#cost-contract-search').fill('');
  await page.locator('#cost-contract-tabs').getByRole('button',{name:'Draft',exact:true}).click();assert.equal(await page.getByRole('button',{name:'Ironbark 2026',exact:true}).count(),0);await page.getByRole('button',{name:'Exploration revision',exact:true}).click();await page.locator('#eos-contract-workspace h2').filter({hasText:'Exploration revision'}).waitFor();
  await page.locator('.eos-rate-breadcrumb button').click();holdContract=true;
  await page.evaluate(()=>{openCostContract(1);});await page.waitForTimeout(60);await page.evaluate(()=>openCostContract(2));release();await page.waitForTimeout(100);assert.equal(await page.locator('#eos-contract-workspace h2').textContent(),'Exploration revision','late request cannot replace selected contract');
  await nav('rates');await page.getByRole('button',{name:'Standby',exact:true}).click();await sheet.getByLabel('Charge',{exact:false}).fill('660');await sheet.getByRole('button',{name:'Save rate'}).click();await sheet.waitFor({state:'hidden'});assert.equal(library.hourly[0].rate,660);assert.equal(writes.at(-1).method,'PUT');
  await category('Drilling Rates');await page.getByRole('button',{name:'0 – 100',exact:true}).click();await page.screenshot({path:path.join(shots,'rate-drawer.png')});await sheet.getByRole('button',{name:'Cancel',exact:true}).click();
  failLibrary=true;await page.getByRole('button',{name:'2025',exact:true}).click();await page.locator('#eos-library-workspace [role="alert"]').waitFor();assert.equal(await page.getByRole('button',{name:'0 – 100',exact:true}).count(),0);failLibrary=false;await page.getByRole('button',{name:'Try again',exact:true}).click();await page.getByRole('button',{name:'0 – 100',exact:true}).waitFor();
  await page.evaluate(()=>switchContractor('DEPCO Drilling'));await page.getByRole('button',{name:'DR17 approved schedule',exact:true}).click();await page.getByRole('button',{name:'Active Rig Rate',exact:true}).click();assert.equal(await sheet.locator('input,select,button[type=submit]').count(),0);await sheet.getByRole('button',{name:'Close',exact:true}).click();
  assert.match(await page.locator('#depco-rig-rates').innerText(),/All Example company sites, projects and campaigns/);await category('Drilling Rates');assert.match(await page.locator('.page.active .eos-rate-grid:visible').innerText(),/50 – 100/);
  await page.locator('#depco-rig-rates [data-back]').click();await page.getByRole('button',{name:'DR28 Package A',exact:true}).click();
  await page.getByRole('button',{name:'Site move',exact:true}).click();
  assert.match(await sheet.innerText(),/Underlying contract rate\s*UDR1200 — Active Rig Rate/);
  assert.match(await sheet.innerText(),/Source contract code\s*ARGO_SOR_A_048/);
  assert.match(await sheet.innerText(),/\$873\.00/);
  assert.match(await sheet.innerText(),/DEPCO_DR28_A_SITE_MOVE/);
  await sheet.getByRole('button',{name:'Close',exact:true}).click();
  assert.equal(await page.getByRole('button',{name:'Tripping rods',exact:true}).count(),1);
  await page.locator('#depco-rig-rates [data-back]').click();await page.getByRole('button',{name:'Sample PDF source',exact:true}).click();
  await page.getByText('Contract conditions and source',{exact:true}).click();assert.match(await page.locator('.eos-source-conditions').innerText(),/Written approval required/);assert.equal(await page.locator('.eos-source-conditions img').count(),0);
  await category('Equipment');assert.match(await page.locator('.page.active .eos-rate-grid:visible').innerText(),/At cost \(estimate \$555\.00\/day\)/);assert.match(await page.locator('.page.active .eos-rate-grid:visible').innerText(),/\$1,200\.00 \+ VEMP charges/);
  await page.getByRole('button',{name:'BOP Equipment',exact:true}).click();assert.match(await sheet.innerText(),/Estimate only; excludes freight/);assert.match(await sheet.innerText(),/Sample schedule.pdf \| p. 3/);assert.equal(await sheet.locator('input,select,button[type=submit]').count(),0);await sheet.getByRole('button',{name:'Close',exact:true}).click();
  await category('Miscellaneous');assert.match(await page.locator('.page.active .eos-rate-grid:visible').innerText(),/Cost \+ 10%/);
  await category('Drilling Rates');assert.match(await page.locator('.page.active .eos-rate-grid:visible').innerText(),/Not applicable/);assert.doesNotMatch(await page.locator('.page.active .eos-rate-grid:visible').innerText(),/\$0\.00/);
  await category('Consumables');assert.match(await page.locator('.page.active .eos-rate-grid:visible').innerText(),/At cost/);
  await category('Equipment');await page.screenshot({path:path.join(shots,'source-contract-conditions.png')});
  await page.setViewportSize({width:390,height:844});await page.evaluate(()=>closeDrawer());await page.waitForTimeout(200);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.screenshot({path:path.join(shots,'rates-mobile.png')});
  await page.setViewportSize({width:1440,height:1000});await page.evaluate(()=>switchContractor('LMP'));await page.getByRole('button',{name:'Dozer D6',exact:true}).click();assert.match(await sheet.innerText(),/Minimum hours\s*100/);await sheet.getByRole('button',{name:'Close',exact:true}).click();await category('Personnel');assert.equal(await page.getByRole('button',{name:'Operator',exact:true}).isVisible(),true);
  await page.screenshot({path:path.join(shots,'lmp-library.png')});
  assert.deepEqual(errors,[]);console.log('PASS contracts, category browsing, grouped depths, paging, escaped names, cancel/save/failure, validation, stale reads, library endpoints, source charge bases and conditions, DEPCO read-only scope, LMP and mobile');
 }catch(error){console.error('Page errors:',errors);console.error('Contract detail:',await page.locator('#cost-contract-detail').innerText());await page.screenshot({path:path.join(shots,'failure.png')});throw error;}finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
