const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');

(async()=>{
 const docs=path.resolve('docs');
 const server=http.createServer((req,res)=>{
  const file=path.resolve(docs,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname));
  if(!file.startsWith(docs+path.sep)){res.writeHead(403).end();return;}
  fs.readFile(file,(error,body)=>{if(error){res.writeHead(404).end();return;}res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'})[path.extname(file)]||'application/octet-stream');res.end(body);});
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin=process.env.EOS_TEST_URL||'http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
 const context=await browser.newContext({viewport:{width:1440,height:1000}});
 const contractors=[
  {name:'LMP',category:'Earthworks',eos_imports_enabled:true,eos_reports_enabled:true},
  {name:'DEPCO Drilling',category:'Drilling',eos_imports_enabled:true,eos_reports_enabled:true},
  {name:'Fortem',category:'Geological Support',eos_imports_enabled:false,eos_reports_enabled:false,eos_day_rates_enabled:true},
  {name:'Import only',category:'Earthworks',eos_imports_enabled:true,eos_reports_enabled:false},
  {name:'Report only',category:'Drilling',eos_imports_enabled:false,eos_reports_enabled:true}
 ];
 const timeRows=[
  {id:'d1',contractor:'DEPCO Drilling',person:'DR17',rigs:['DR17'],date:'2026-12-01',project:'Ironbark',program:'Exploration',hours:12,days:null,basis:'Rig hours'},
  {id:'d2',contractor:'DEPCO Drilling',person:'DR20',rigs:['DR20'],date:'2026-12-02',project:'Burton',program:'Exploration',hours:8,days:null,basis:'Rig hours'},
  {id:'d3',contractor:'DEPCO Drilling',person:'DR17',rigs:['DR17'],date:'2026-12-02',project:'Ironbark',program:'Gas Riser',hours:5,days:null,basis:'Rig hours'},
  {id:'f1',contractor:'Fortem',person:'Sample person',rigs:[],date:'2026-12-01',project:'Ironbark',program:'Exploration',hours:null,days:1,basis:'Worked days'}
 ];
 await context.addInitScript(()=>{
  localStorage.setItem('drillops_supabase_session',JSON.stringify({access_token:'test',expires_at:9999999999,user:{id:'test-user'}}));
  localStorage.setItem('drillops_business_scope',JSON.stringify({subject:'test-user',workspace_id:'w',project_id:'p',campaign_id:'c'}));
  if(!sessionStorage.getItem('drillops_contractor'))sessionStorage.setItem('drillops_contractor','LMP');
 });
 let requests=[],holdTime=false,releaseTime,failTime=false;
 const apiRoute=async route=>{
  const url=new URL(route.request().url()),p=url.pathname;requests.push(p);
  let data=[];
  if(p==='/mobile/me')data={name:'Example user',role:'System Administrator',management_portal_access:true,apps:['eos'],owner:true};
  if(p==='/platform/context')data={platform_admin:true,workspaces:[{id:'w',name:'Example company',role:'owner'}],projects:[{id:'p',workspace_id:'w',name:'Exploration'}],campaigns:[{id:'c',workspace_id:'w',project_id:'p',name:'Ironbark 2026',legacy_name:'Ironbark',legacy_program:'Exploration',client_id:1}],shares:[]};
  if(p==='/contractors')data=contractors;
  if(p==='/projects')data=[{id:1,client_id:1,name:'Ironbark',program:'Exploration'},{id:2,client_id:1,name:'Burton',program:'Exploration'}];
  if(p==='/activity-report-data')data={activities:[],crew:[],consumables:[],report_approvals:[],activity_sheet_locks:[]};
  if(p==='/eos/lmp/catalog')data={rates:[],activity_codes:[],can_import:true};
  if(p==='/eos/lmp/report')data={rows:[],totals:{},warnings:[],page_states:[]};
  if(p==='/eos/lmp/pages')data={pages:[],next:null};
  if(p==='/eos/lmp/fleet')data={fleet:[],can_manage:true};
  if(p==='/crew/time-register'){
   if(failTime)return route.fulfill({status:503,json:{detail:'Example failure'}});
   if(holdTime){holdTime=false;await new Promise(resolve=>releaseTime=resolve);}
   data={rows:timeRows,contractors:contractors.map(c=>c.name)};
  }
  if(p==='/day-rate-tracking')data={rosters:[],days:[],projects:[],locations:[],rigs:[]};
  if(p==='/filters')data={dates:[],holes:[],sites:[],codes:[]};
  if(p==='/rates/years')data={years:[]};
  if(p==='/rig-rate-schedules')data=[
   {id:2,name:'ARGO DR17 approved schedule',contractor:'DEPCO Drilling',rig_no:'DR17',rig_model:'UDR650',status:'Active',pricing_available:true,start_date:'2025-01-01',source_reference:'Approved UDR650 source',rate_count:1,rates:[{cost_code:'DEPCO_A_RIG_RATE',name:'Active Rig Rate',unit:'hour',charge:630,status:'Active'}]},
   {id:3,name:'Gas Riser copied schedule',contractor:'DEPCO Drilling',rig_no:null,rig_model:null,status:'Needs Review',pricing_available:false,rate_count:0,rates:[]}
  ];
  if(p==='/costing')data={by_hole:[],by_date:[],grand_total:0};
  await route.fulfill({json:data});
 };
 await context.route('http://localhost:8000/**',apiRoute);
 await context.route('https://api.drillops.com.au/**',apiRoute);
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 const nav=async view=>page.locator('.drawer-nav-item[data-page="'+view+'"]').click();
 const choose=async name=>page.evaluate(name=>switchContractor(name),name);
 const selected=()=>page.evaluate(()=>activeContractor);
 const label=()=>page.locator('.drawer-nav-item[data-page="activities"] span').innerText();
 const available=async view=>page.locator('.drawer-nav-item[data-page="'+view+'"]').isVisible();
 const readyTime=()=>page.waitForFunction(()=>!document.getElementById('tr-content').hidden);
 const stable=async name=>{
  assert.equal(await selected(),name);
  assert.equal(await page.locator('#eos-scope-contractor-label').innerText(),name);
  assert.deepEqual(await page.locator('#eos-contractor-filter option').allTextContents(),contractors.map(c=>c.name));
 };
 try{
  await page.goto(origin+'/eos.html');
  await page.waitForFunction(()=>document.getElementById('eos-contractor-filter')?.options.length===5);
  assert.equal(await page.locator('#eos-completed-holes summary strong').textContent(),'Holes worked','rebuilding preserves the existing report wording');
  assert.equal(await label(),'Earthworks Activity Reports');
  await choose('DEPCO Drilling');
  assert.equal(await label(),'Drilling Activity Reports','Overview updates the label immediately when leaving Earthworks');
  assert.equal(await available('day-rates'),false,'day rates are hidden for DEPCO');
  for(const view of ['time-register','reports','activities','report-calendar','rates','cost-contracts','importer','settings']){
   await nav(view);await stable('DEPCO Drilling');assert.equal(await label(),'Drilling Activity Reports');assert.equal(await available('day-rates'),false);
  }
  for(const view of ['cost-contracts','rates']){
   await nav(view);
   const host=page.locator('#depco-rig-'+(view==='rates'?'rates':'contracts'));
   await host.locator('[data-rig-schedule="2"]').waitFor();
   assert.match(await host.innerText(),/All Example company sites, projects and campaigns/);
   assert.match(await host.innerText(),/DR17 · UDR650/);
   assert.match(await host.locator('[data-rig-schedule="3"]').innerText(),/Needs Review — unavailable for pricing/);
   assert.doesNotMatch(await host.locator('[data-rig-schedule="3"]').innerText(),/UDR1200|Approved rig schedule/);
   await host.locator('[data-rig-schedule="2"] button').click();
   assert.equal(await host.getByText('Active Rig Rate',{exact:true}).isVisible(),true);
   assert.match(await host.innerText(),/Approved UDR650 source/);
   assert.equal(await host.locator('[contenteditable], [data-add]').count(),0);
   assert.equal(await page.locator(view==='rates'?'#rates-legacy':'#cost-contract-legacy').isVisible(),false);
   await host.locator('[data-back]').click();
  }
  await page.setViewportSize({width:390,height:844});
  await page.evaluate(()=>closeDrawer());
  await page.waitForFunction(()=>document.getElementById('drawer').getBoundingClientRect().right<=1);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'rig schedule details stay within the mobile page');
  if(process.env.EOS_SCREENSHOT_DIR){fs.mkdirSync(process.env.EOS_SCREENSHOT_DIR,{recursive:true});await page.screenshot({path:path.join(process.env.EOS_SCREENSHOT_DIR,'depco-rig-rates-mobile.png'),fullPage:true});}
  await page.setViewportSize({width:1440,height:1000});
  await page.locator('.drawer-nav-item[href="./eos.html"]').click();await stable('DEPCO Drilling');
  const dayRequests=requests.filter(p=>p==='/day-rate-tracking').length;
  await page.evaluate(()=>drawerNav(document.querySelector('[data-page="day-rates"]')));
  await stable('DEPCO Drilling');assert.equal(await page.locator('#page-app-home').isVisible(),true);
  assert.equal(requests.filter(p=>p==='/day-rate-tracking').length,dayRequests,'unavailable route cannot load another contractor');
  await nav('time-register');await readyTime();
  assert.doesNotMatch(await page.locator('#tr-summary').innerText(),/Fortem|Sample person/);
  assert.equal(await page.locator('#tr-contractor').inputValue(),'DEPCO Drilling');
  await page.evaluate(()=>{document.getElementById('eos-project-filter').value='Ironbark';document.getElementById('eos-program-filter').value='Exploration';changeEosScope();});
  await readyTime();assert.equal(await page.locator('#tr-summary tr').count(),1);assert.match(await page.locator('#tr-totals').innerText(),/Rig hours\s*12/);
  await page.locator('#tr-reset').click();assert.equal(await page.locator('#tr-summary tr').count(),1,'local reset preserves the EOS scope');
  const downloadPromise=page.waitForEvent('download');await page.locator('#tr-export').click();
  const download=await downloadPromise,csv=fs.readFileSync(await download.path(),'utf8');
  assert.match(csv,/DEPCO Drilling/);assert.doesNotMatch(csv,/Fortem|Burton|Gas Riser/);
  holdTime=true;await page.locator('#tr-refresh').click();while(!releaseTime)await new Promise(resolve=>setTimeout(resolve,10));
  await page.locator('#tr-contractor').selectOption('Fortem');await readyTime();await stable('Fortem');
  releaseTime();await page.waitForTimeout(100);
  assert.match(await page.locator('#tr-summary').innerText(),/Sample person/);assert.doesNotMatch(await page.locator('#tr-summary').innerText(),/DEPCO/);
  assert.equal(await available('day-rates'),true);assert.equal(await available('reports'),false);assert.equal(await available('activities'),false);
  await nav('day-rates');await page.waitForFunction(()=>!document.getElementById('dr-content').hidden);await stable('Fortem');
  await choose('DEPCO Drilling');await stable('DEPCO Drilling');assert.equal(await page.locator('#page-app-home').isVisible(),true);
  await page.goBack();await stable('DEPCO Drilling');assert.equal(await available('day-rates'),false);
  await nav('activities');await choose('Report only');await stable('Report only');assert.equal(await page.locator('#page-app-home').isVisible(),true);assert.equal(await available('importer'),false);
  await choose('Import only');await stable('Import only');assert.equal(await page.locator('#page-activities').isVisible(),true);assert.equal(await available('reports'),false);
  await choose('LMP');assert.equal(await label(),'Earthworks Activity Reports');await choose('DEPCO Drilling');assert.equal(await label(),'Drilling Activity Reports');
  await page.setViewportSize({width:390,height:844});await page.evaluate(()=>drawerNav(document.querySelector('[data-page="time-register"]')));await readyTime();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.equal(await page.locator('.app-local-nav a[href$="view=day-rates"]').evaluate(el=>getComputedStyle(el).display),'none');
  await stable('DEPCO Drilling');assert.deepEqual(errors,[]);
  await page.reload();await readyTime();await stable('DEPCO Drilling');assert.equal(await label(),'Drilling Activity Reports');
  failTime=true;await page.locator('#tr-refresh').click();await page.waitForFunction(()=>document.getElementById('tr-message').textContent.includes('Could not load'));
  assert.equal(await page.locator('#tr-content').isVisible(),false);assert.equal(await page.locator('#tr-export').isDisabled(),true);failTime=false;
  await page.goto(origin+'/eos.html?view=day-rates');await page.waitForFunction(()=>document.getElementById('eos-overview-contractor-name').textContent==='DEPCO Drilling');
  await stable('DEPCO Drilling');assert.equal(await page.locator('#page-app-home').isVisible(),true);assert.equal(await available('day-rates'),false);
  assert.deepEqual(errors,[]);
  console.log('PASS: stable contractor/menu across pages, Earthworks to DEPCO, capability routing/bookmarks, scoped people/hours and CSV, reset, stale responses, reload, errors, history and mobile');
 }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
