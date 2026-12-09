/* Regression: unassigned LMP drafts must be reachable from project and workspace views. */
const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
(async()=>{
 const docs=path.resolve('docs');
 const server=http.createServer((request,response)=>{
  const file=path.resolve(docs,'.'+new URL(request.url,'http://localhost').pathname);
  if(!file.startsWith(docs+path.sep)){response.writeHead(403).end();return;}
  fs.readFile(file,(error,body)=>{if(error){response.writeHead(404).end();return;}response.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css'})[path.extname(file)]||'application/octet-stream');response.end(body);});
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
 const context=await browser.newContext({viewport:{width:1440,height:1000}});
 await context.addInitScript(()=>{
  localStorage.setItem('drillops_supabase_session',JSON.stringify({access_token:'test',expires_at:9999999999,user:{id:'reviewer'}}));
  if(!localStorage.getItem('drillops_business_scope'))localStorage.setItem('drillops_business_scope',JSON.stringify({subject:'reviewer',workspace_id:'w',project_id:'p',campaign_id:'c'}));
  sessionStorage.setItem('drillops_contractor','LMP');
 });
 const unassigned={id:'unassigned',import_id:'pdf1',workspace_id:'w',business_project_id:null,campaign_id:null,filename:'Mixed sites.pdf',page_number:1,state:'ready',revision:1,can_edit:true,document:{date:'2026-12-01',operator:'Example operator',notes:'',rows:[{task:'Unassigned earthworks',imported:false,removed:false,reviewed:false,chargeable:true,issues:[]}]}};
 const assigned={...structuredClone(unassigned),id:'assigned',business_project_id:'p',campaign_id:'d',filename:'Assigned.pdf'};
 assigned.document.rows[0].task='Campaign D earthworks';
 const records=[unassigned,assigned],requests=[],mutations=[];
 await context.route('http://localhost:8000/**',async route=>{
  const request=route.request(),url=new URL(request.url()),p=url.pathname,headers=request.headers();requests.push({p,headers});
  if(request.method()!=='GET')mutations.push(p);
  const visible=records.filter(record=>(!headers['x-business-project-id']||headers['x-business-project-id']===record.business_project_id)&&(!headers['x-campaign-id']||headers['x-campaign-id']===record.campaign_id));
  let data=[];
  if(p==='/mobile/me')data={name:'Reviewer',role:'System Administrator',management_portal_access:true,apps:['eos'],owner:true};
  if(p==='/platform/context')data={platform_admin:true,workspaces:[{id:'w',name:'Example company',role:'owner'}],projects:[{id:'p',workspace_id:'w',name:'Exploration'},{id:'gas',workspace_id:'w',name:'Gas Riser'}],campaigns:['c','d'].map(id=>({id,workspace_id:'w',project_id:'p',name:'Campaign '+id.toUpperCase(),legacy_name:id,legacy_program:'Exploration',client_id:1})),shares:[]};
  if(p==='/contractors')data=[{name:'LMP',category:'Earthworks',eos_imports_enabled:true,eos_reports_enabled:true}];
  if(p==='/eos/lmp/catalog')data={rates:[],activity_codes:[],can_import:!!headers['x-campaign-id']};
  if(p==='/eos/lmp/report')data={rows:[],periods:[],page_states:[]};
  if(p==='/eos/lmp/pages'||p==='/eos/lmp/staging')data={pages:visible,next:null};
  if(p.startsWith('/eos/lmp/pages/'))data=visible.find(record=>record.id===p.split('/').at(-1));
  if(p.endsWith('/image'))return route.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jFioAAAAASUVORK5CYII=','base64')});
  return route.fulfill({json:data||{}});
 });
 const page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
 const ready=()=>page.waitForFunction(()=>document.querySelector('#lmp-draft-status')&&!document.querySelector('#lmp-status').textContent.startsWith('Loading'));
 const selection=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('drillops_business_scope')));
 try{
  await page.goto(origin+'/eos.html?view=importer');await ready();
  assert.equal(await page.locator('.lmp-edit-grid tbody tr').count(),0,'selected campaign hides unassigned rows');
  assert.equal(await page.locator('#lmp-scope-notice').isVisible(),true);
  await page.locator('#business-campaign').selectOption('d');await ready();
  assert.equal(await page.locator('[data-field=task]').inputValue(),'Campaign D earthworks','changing campaign refreshes LMP staging');
  await page.locator('[data-field=task]').fill('Unsaved edit');
  await page.locator('#lmp-all-projects').click();
  assert.equal((await selection()).campaign_id,'d','all-projects action protects draft edits');
  await page.locator('#business-campaign').selectOption('c');
  assert.equal(await page.locator('#business-campaign').inputValue(),'d','campaign change protects draft edits');
  await page.locator('#lmp-discard-drafts').click();await ready();
  await page.locator('#lmp-all-projects').click();await ready();
  assert.match(page.url(),/view=importer/,'all-projects route retains importer');
  assert.equal(await page.locator('#eos-contractor-filter').inputValue(),'LMP');
  assert.deepEqual([(await selection()).workspace_id,(await selection()).project_id,(await selection()).campaign_id],['w','','']);
  assert.equal(await page.locator('.lmp-edit-grid tbody tr').count(),2,'unassigned and assigned sources are available in all-projects review');
  assert.equal(await page.locator('#lmp-scope-notice').isVisible(),false);
  assert.equal(await page.locator('#lmp-upload').isDisabled(),true,'new uploads still require a campaign');
  const stagingRequest=requests.filter(request=>request.p==='/eos/lmp/staging').at(-1);
  assert.equal(stagingRequest.headers['x-workspace-id'],'w');
  assert.equal(stagingRequest.headers['x-business-project-id'],undefined);
  assert.equal(stagingRequest.headers['x-campaign-id'],undefined);
  await page.getByRole('button',{name:'Page 1 · row 1',exact:true}).last().click();
  await page.locator('#lmp-review[open]').waitFor();
  await page.locator('#lmp-close').click();
  await page.goto(origin+'/workspace.html');
  await page.locator('#workspace-open-all-projects').waitFor();
  await page.locator('[data-open-project="gas"]').click();
  await page.locator('#business-all-projects').waitFor();
  assert.equal((await selection()).project_id,'gas');
  await page.goto(origin+'/workspace.html');
  await page.locator('#workspace-open-all-projects').click();
  await page.locator('#lmp-report-document').waitFor();
  assert.equal((await selection()).project_id,'','workspace card clears the previously selected project');
  await page.getByRole('button',{name:'Import reports',exact:true}).click();await ready();
  assert.equal(await page.locator('.lmp-edit-grid tbody tr').count(),2);
  await page.setViewportSize({width:390,height:844});
  await page.goto(origin+'/workspace.html');
  await page.locator('#workspace-open-all-projects').waitFor();
  assert.equal(await page.locator('#workspace-open-all-projects').isVisible(),true,'all-projects entry is available on mobile');
  await page.route('**/eos.html?legacy=1&view=importer',route=>route.fulfill({contentType:'text/html',body:fs.readFileSync(path.join(docs,'eos.html'),'utf8').replace(/ <div id="lmp-scope-notice"[^\n]+\n/,'')}));
  await page.goto(origin+'/eos.html?legacy=1&view=importer');await ready();
  assert.equal(await page.locator('.lmp-edit-grid tbody tr').count(),2,'cached HTML without the new controls still loads the review queue');
  assert.deepEqual(mutations,[],'browsing and clearing filters must not assign or import reports');
  assert.deepEqual(errors,[]);
  console.log('PASS: project/campaign filters, campaign refresh, draft protection, unassigned review and source preview, scoped request headers, upload restriction, workspace entry, mobile, no report mutations');
 }catch(error){fs.mkdirSync('tmp',{recursive:true});await page.screenshot({path:'tmp/lmp-scope-failure.png',fullPage:true});console.error('UI errors:',errors);throw error;}
 finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exit(1);});
