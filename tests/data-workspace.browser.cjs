const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=path.resolve(__dirname,'../docs');
(async()=>{const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
try{const context=await browser.newContext(),errors=[],calls=[];
await context.addInitScript(()=>{
 localStorage.setItem('drillops_supabase_session',JSON.stringify({access_token:'test',expires_at:9999999999,user:{id:'test'}}));
 localStorage.setItem('drillops_business_scope',JSON.stringify({subject:'test',workspace_id:'workspace',project_id:'project',campaign_id:'campaign'}));
});
await context.route('**/*',async route=>{const req=route.request(),u=new URL(req.url());
 if(u.origin==='http://localhost:8000'){
  calls.push({path:u.pathname,query:u.search,app:req.headers()['x-drillops-app'],workspace:req.headers()['x-workspace-id'],project:req.headers()['x-business-project-id'],campaign:req.headers()['x-campaign-id']});
  const data=u.pathname==='/mobile/me'?{name:'Test',role:'System Administrator',management_portal_access:true,apps:['project']}:
   u.pathname==='/platform/context'?{platform_admin:true,workspaces:[{id:'workspace',name:'Test workspace',role:'admin'}],projects:[{id:'project',workspace_id:'workspace',name:'Exploration'}],campaigns:[{id:'campaign',workspace_id:'workspace',project_id:'project',name:'Ironbark 2026',legacy_name:'Ironbark',legacy_program:'Exploration',client_id:1,year:2026}],shares:[]}:
   u.pathname==='/clients'?[{id:1,name:'Test'}]:u.pathname==='/projects'?[{id:4,name:'Ironbark',program:'Exploration',year:2026,client_id:1}]:
   u.pathname==='/project-registers'?{records:[],imports:[]}:u.pathname==='/project-labs'?{samples:[],rates:[]}:
   u.pathname==='/project-registers/ironbark-sources'?{sources:[],destinations:[{id:4,name:'Ironbark',program:'Exploration',year:2026}]}:
   u.pathname==='/borehole-library/grid'?{columns:['Borehole'],rows:[],total:0,writable_imports:[],counts:{}}:
   u.pathname==='/borehole-library/collars'?{columns:['Borehole','Site','Campaign','Easting','Checks'],rows:[{fields:{Borehole:'IB458',Site:'Ironbark No.1',Campaign:'Ironbark 2026',Easting:100,'1Point versions':'2',Checks:'1 field differences'},conflicts:{Easting:[{value:100,source:'1Point'},{value:101,source:'Plan'}]},provenance:{Easting:'1Point'},sources:[{source:'1Point',filename:'IB.xlsx',version:'2'}]}],total:1,summary:{holes:1,differences:1,without_header:0},campaigns:[{id:'campaign',name:'Ironbark 2026'}]}:[];
  return route.fulfill({json:data});
 }
 if(u.origin==='http://localhost:8766'){
  if(u.pathname==='/auth/unified-client.bundle.js')return route.fulfill({contentType:'text/javascript',body:''});
  const file=path.join(root,decodeURIComponent(u.pathname));if(!fs.existsSync(file))return route.fulfill({status:404,body:'Not found'});
  const type={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'}[path.extname(file)]||'application/octet-stream';return route.fulfill({contentType:type,body:fs.readFileSync(file)});
 }
 return route.fulfill({contentType:'text/javascript',body:u.pathname.includes('chart')?'window.Chart=class {static register(){} static defaults={};destroy(){} update(){}};':''});
});
const page=await context.newPage();page.on('pageerror',e=>errors.push(e.stack));
for(const view of ['borehole-library','data-imports','qaqc-dashboard','borehole-qaqc','project-registers','labs']){
 await page.goto('http://localhost:8766/data.html?view='+view);
 await page.waitForSelector('#page-'+view+'.active');
 assert.equal(await page.locator('body').getAttribute('data-workspace-area'),'data');
 assert.equal(await page.locator('#drawer [data-page="boreholes"]').count(),0);
 await page.waitForTimeout(150);
 assert.equal(await page.locator('#business-campaign,.workspace-create,#mc-campaign').count(),0);
 assert.equal(await page.locator('#business-company').inputValue(),'workspace');
 assert.doesNotMatch(await page.locator('#business-context').innerText(),/Exploration|Ironbark 2026/);
 assert.deepEqual(errors,[],view);console.log('PASS Data '+view);
}
await page.goto('http://localhost:8766/data.html?view=data-imports');await page.waitForSelector('#page-data-imports.active');
assert.equal(await page.locator('#bl-file').isVisible(),true);assert.equal(await page.locator('#ib-connect').isVisible(),true);assert.equal(await page.locator('#page-qaqc-dashboard #ib-source-panel').count(),0);
await page.locator('#bl-import-site').selectOption('Ironbark No.1');await page.waitForTimeout(150);assert.equal(await page.locator('#bl-site').inputValue(),'Ironbark No.1');
assert.equal(await page.locator('#mc-footnote').count(),0);console.log('PASS dedicated Data imports: 1Point upload/history and source refresh, outside QAQC');
assert(calls.some(c=>c.path==='/project-labs'));assert(calls.some(c=>c.path==='/project-registers'));
await page.goto('http://localhost:8766/data.html');await page.waitForSelector('#mc-rows .mc-hole');
assert.equal(await page.locator('#bl-dataset-view').isVisible(),false);assert.equal(await page.locator('#mc-rows tr').count(),1);
await page.locator('#mc-rows .mc-hole').click();assert.equal(await page.locator('#mc-detail').isVisible(),true);assert.match(await page.locator('#mc-detail-body').innerText(),/Values to reconcile/);
await page.locator('#mc-datasets').click();await page.waitForSelector('#bl-dataset-view', {state:'visible'});assert.equal(await page.locator('#bl-site').inputValue(),'Ironbark No.1');
await page.locator('#bl-show-collars').click();await page.waitForSelector('#bl-collar-view', {state:'visible'});
await page.locator('#mc-historical').check();await page.waitForTimeout(100);
await page.setViewportSize({width:1450,height:950});await page.screenshot({path:path.resolve(__dirname,'../tmp/master-collars-desktop.png'),fullPage:true});
await page.setViewportSize({width:390,height:844});await page.waitForTimeout(450);await page.screenshot({path:path.resolve(__dirname,'../tmp/master-collars-mobile.png'),fullPage:true});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
console.log('PASS unified collar table, provenance, dataset navigation and mobile layout');
await page.setViewportSize({width:1450,height:950});await page.waitForTimeout(450);
assert(calls.every(c=>c.app==='project'),'Data must retain existing app permission boundary');
assert(calls.every(c=>c.workspace==='workspace'),'workspace scope must remain attached');
assert(calls.every(c=>!c.project&&!c.campaign),'Data must ignore the previously selected project/campaign');
assert(calls.filter(c=>['/project-labs','/project-registers'].includes(c.path)).every(c=>!c.query.includes('project_id')),'samples and Labs must read across campaigns');
await page.goto('http://localhost:8766/project.html?view=qaqc-dashboard');await page.waitForURL('**/data.html?view=qaqc-dashboard');await page.waitForSelector('#page-qaqc-dashboard.active');
await page.locator('#drawer [data-page="labs"]').click();assert.match(page.url(),/data.html\?view=labs/);await page.waitForSelector('#page-labs.active');
await page.setViewportSize({width:390,height:844});await page.waitForTimeout(450);await page.screenshot({path:path.resolve(__dirname,'../tmp/data-mobile.png'),fullPage:true});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
assert.deepEqual(errors,[]);console.log('PASS old bookmarks, sidebar routing, scoped permissions and mobile width');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
