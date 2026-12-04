const {chromium}=require('playwright');
const fs=require('fs');const assert=require('node:assert/strict');
(async()=>{
fs.mkdirSync('tmp',{recursive:true});
const fixture=JSON.parse(require('node:child_process').execFileSync('python',['-X','utf8','-c',`
import sys,json,base64
sys.path.insert(0,'backend')
from test_lmp import priced,source_pdf_fixture
from lmp_model import validate,summary
from lmp_rates import RATES,VERSION
document=priced();document['rows'][0]['imported']=True
record={'id':'11111111-1111-4111-8111-111111111111','document':validate(document),'page_number':2,'filename':'Example LMP.pdf','revision':1,'can_edit':True,'state':'ready','raw_ocr':{'warnings':['Check shift-level SMU']}}
print(json.dumps({'record':record,'report':summary([record]),'catalog':{'rates':RATES,'version':VERSION,'can_import':True},'pdf':base64.b64encode(source_pdf_fixture()).decode()}))
`],{encoding:'utf8'}));
fixture.catalog.activity_codes=[{code:'EXCAVATE',label:'Excavation / sump construction',category:'productive'},{code:'SAFE',label:'Safety / meetings',category:'safety'},{code:'TRAVEL',label:'Travel between sites',category:'travel'}];
Object.assign(fixture.report.rows[0],{activity_code:'EXCAVATE',activity_hours:'3.5',activity_hours_issue:''});
fixture.report.rows.push(
 {...fixture.report.rows[0],date:'2026-12-04',task:'Toolbox meeting',equipment_id:'',activity_code:'SAFE',activity_hours:'0.5',cost:'0.00'},
 {...fixture.report.rows[0],date:'2026-12-10',task:'Travel to next site',equipment_id:'LMP 140',activity_code:'TRAVEL',activity_hours:null,activity_hours_issue:'Time interval needs review',cost:null},
 {...fixture.report.rows[0],date:'',task:'Unclear handwritten task',equipment_id:'LMP 136',activity_code:'',activity_hours:null,activity_hours_issue:'Date needs review',cost:null}
);
const path=require('node:path'),http=require('node:http'),docs=path.resolve('docs');
const server=http.createServer((request,response)=>{
 const file=path.resolve(docs,'.'+decodeURIComponent(new URL(request.url,'http://localhost').pathname));
 if(!file.startsWith(docs+path.sep)){response.writeHead(403).end();return;}
 fs.readFile(file,(error,body)=>{if(error){response.writeHead(404).end();return;}response.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png'})[path.extname(file)]||'application/octet-stream');response.end(body);});
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const testURL=process.env.LMP_TEST_URL||'http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
const context=await browser.newContext({viewport:{width:1500,height:1000}});
const scope={subject:'test-user',workspace_id:'w',project_id:'p',campaign_id:'c'};
await context.addInitScript(scope=>{localStorage.setItem('drillops_supabase_session',JSON.stringify({access_token:'test',expires_at:9999999999,user:{id:'test-user'}}));localStorage.setItem('drillops_business_scope',JSON.stringify(scope));},scope);
let saved=null,fail=false,pdfRequests=[],savedMapping=null,applied=false,importPayload=null,releaseSave=null;
fixture.record.document.rows[0].imported=true;
const staged=structuredClone(fixture.record);staged.id='22222222-2222-4222-8222-222222222222';staged.page_number=3;
staged.document.rows=[0,1].map(()=>({...structuredClone(fixture.record.document.rows[0]),imported:false,reviewed:false,activity_code:'',suggested_activity_code:'EXCAVATE',activity_suggestion_reason:'Task mentions excavating a sump',cost:null,issues:['OCR / allocation review required']}));
let fleet={fleet:[{call_sign:'ABI09',description:'',equipment_rate_id:'',labour_rate_id:'',notes:'',revision:0,mapped:false}],can_manage:true};
await context.route('http://localhost:8000/**',async route=>{
 const request=route.request(),url=new URL(request.url()),path=url.pathname;
 let data=[];
 if(path==='/mobile/me')data={name:'Example reviewer',role:'System Administrator',management_portal_access:true,apps:['eos'],owner:true};
 if(path==='/platform/context')data={platform_admin:true,workspaces:[{id:'w',name:'Example company',role:'owner'}],projects:[{id:'p',workspace_id:'w',name:'Earthworks'}],campaigns:[{id:'c',workspace_id:'w',project_id:'p',name:'LMP 2026',legacy_name:'LMP 2026',legacy_program:'Earthworks',client_id:1}],shares:[]};
 if(path==='/contractors')data=[{name:'LMP',category:'Earthworks',eos_imports_enabled:true,eos_reports_enabled:true},{name:'DEPCO Drilling',category:'Drilling',eos_imports_enabled:true,eos_reports_enabled:true},{name:'Other earthworks',category:'Earthworks',eos_imports_enabled:true,eos_reports_enabled:true}];
 if(path==='/eos/lmp/catalog')data=fixture.catalog;
 if(path==='/eos/lmp/fleet')data=fleet;
 if(path==='/eos/lmp/fleet/ABI09'&&request.method()==='PUT'){savedMapping=JSON.parse(request.postData());fleet.fleet[0]={...fleet.fleet[0],...savedMapping,revision:1,mapped:true};data={item:fleet.fleet[0]};}
 if(path==='/eos/lmp/fleet/apply'&&request.method()==='POST'){applied=true;data={pages_updated:1,rows_updated:1};}
 if(path==='/eos/lmp/report'){if(fail)return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({detail:'Example failure'})});data={...fixture.report,page_states:[]};}
 if(path==='/eos/lmp/staging')data={pages:[staged,fixture.record],next:null};
 if(path==='/eos/lmp/staging/save'){saved=JSON.parse(request.postData());await new Promise(resolve=>{releaseSave=resolve;});assert.equal(saved.pages[0].revision,staged.revision);staged.document=saved.pages[0].document;staged.revision++;data={pages:[staged],saved_pages:1};}
 if(path==='/eos/lmp/staging/import'){importPayload=JSON.parse(request.postData());assert.equal(importPayload.pages[0].revision,staged.revision);for(const index of importPayload.pages[0].row_indices)staged.document.rows[index].imported=true;staged.revision++;data={pages:[staged],imported_rows:importPayload.pages[0].row_indices.length};}
 if(path==='/eos/lmp/pages')data={pages:[fixture.record,staged],next:null};
 if(path==='/eos/lmp/pages/'+staged.id)data=staged;
 if(path==='/eos/lmp/pages/'+fixture.record.id){data=fixture.record;if(request.method()==='PUT'){saved=JSON.parse(request.postData());data={document:saved.document,revision:2};}}
 if(path.endsWith('/pdf')){pdfRequests.push(url.searchParams.get('original'));return route.fulfill({contentType:'application/pdf',body:Buffer.from(fixture.pdf,'base64')});}
 if(path.endsWith('/image'))return route.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jFioAAAAASUVORK5CYII=','base64')});
 return route.fulfill({contentType:'application/json',body:JSON.stringify(data)});
});
const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
try{
 await page.goto(testURL+'/eos.html?view=lmp');
 await page.waitForSelector('#page-reports.lmp-contractor-mode #lmp-content tbody tr');
 assert.match(page.url(),/view=reports/,'legacy bookmark opens regular Production Report');
 assert.equal(await page.locator('.drawer-nav-item[data-page=lmp]').count(),0);
 assert.equal(await page.locator('#eos-contractor-filter').inputValue(),'LMP');
 assert.equal(await page.locator('#lmp-upload-panel').isVisible(),false);
 assert.equal(await page.locator('#lmp-activity-summary tbody tr').count(),4,'all classified and unclassified activity groups appear');
 assert.deepEqual(await page.locator('#lmp-activity-summary tbody tr').filter({hasText:'EXCAVATE'}).locator('td').allTextContents(),['EXCAVATE','Excavation / sump construction','Productive','1','3.5','0','$595.50','0']);
 assert.deepEqual(await page.locator('#lmp-activity-summary tbody tr').filter({hasText:'TRAVEL'}).locator('td').allTextContents(),['TRAVEL','Travel between sites','Travel','1','0 (partial)','1','$0.00','1']);
 assert.match(await page.locator('#lmp-activity-summary').innerText(),/Unclassified/);
 assert.equal(await page.locator('#lmp-period-activity-summary tbody tr').count(),4,'activity report includes separate dated and undated periods');
 await page.evaluate(()=>{window.print=()=>{};});await page.locator('#lmp-print').click();await page.emulateMedia({media:'print'});
 assert.equal(await page.locator('#lmp-activity-summary').isVisible(),true,'print includes the activity summary');assert.equal(await page.locator('#lmp-period-activity-summary').isVisible(),true,'print includes period activities');
 await page.pdf({path:'tmp/lmp-activities.pdf',printBackground:true});await page.emulateMedia({media:'screen'});await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
 await page.locator('.drawer-nav-item[data-page=activities]').click();
 await page.waitForSelector('#lmp-content [data-lmp-open]');
 assert.equal(await page.locator('#page-lmp').isVisible(),true);
 assert.match(await page.locator('#lmp-kpis').innerText(),/595\.50/);
 await page.locator('#lmp-search').fill('not-present');assert.match(await page.locator('#lmp-content').innerText(),/No matching/);
 await page.locator('#lmp-search').fill('Safety');assert.equal(await page.locator('#lmp-content tbody tr').count(),1,'search matches activity labels');
 await page.locator('#lmp-search').fill('ABI09');assert.equal(await page.locator('#lmp-content tbody tr').count(),1);
 await page.locator('[data-lmp-tab=periods]').click();assert.match(await page.locator('#lmp-content').innerText(),/2026-12-03/);
 assert.equal(await page.locator('#lmp-activity-summary tbody tr').count(),1,'activity totals follow the search filter');assert.equal(await page.locator('#lmp-period-activity-summary').count(),0);
 await page.locator('#lmp-period').selectOption('week');await page.waitForFunction(()=>document.querySelector('#lmp-content').textContent.includes('2026-11-30'));
 await page.locator('.drawer-nav-item[data-page=rates]').click();await page.waitForSelector('#page-rates.lmp-contractor-mode #lmp-content tbody tr');assert.equal(await page.locator('#lmp-sor tbody tr').count(),52);
 await page.locator('[data-lmp-fleet="ABI09"]').click();await page.waitForSelector('#lmp-fleet-dialog[open]');
 await page.locator('#lmp-fleet-form [name=description]').fill('25 tonne excavator');
 const equipmentRate=fixture.catalog.rates.find(r=>r.name==='Excavator 25T').id;
 await page.locator('#lmp-fleet-form [name=equipment_rate_id]').selectOption(equipmentRate);
 await page.locator('#lmp-fleet-save').click();await page.waitForSelector('#lmp-fleet-dialog[open]',{state:'hidden'});
 await page.waitForFunction(()=>document.querySelector('#lmp-status').textContent.startsWith('Fleet mapping saved'));
 assert.equal(savedMapping.revision,0);assert.equal(savedMapping.equipment_rate_id,equipmentRate);assert.equal(savedMapping.labour_rate_id,'');
 assert.match(await page.locator('.lmp-fleet').innerText(),/25 tonne excavator/);
 await page.locator('#lmp-apply-fleet').click();await page.waitForFunction(()=>document.querySelector('#lmp-status').textContent.startsWith('Applied mappings'));
 assert.equal(applied,true);
 await page.screenshot({path:'tmp/lmp-fleet.png',fullPage:true});
 fleet.can_manage=false;await page.locator('#lmp-refresh').click();await page.waitForFunction(()=>document.querySelector('.lmp-fleet')?.textContent.includes('A workspace administrator'));
 assert.equal(await page.locator('[data-lmp-fleet]').count(),0,'read-only users cannot edit fleet mappings');
 await page.locator('.drawer-nav-item[data-page=importer]').click();await page.waitForSelector('.lmp-edit-grid tbody tr');
 assert.equal(await page.locator('#lmp-upload-panel').isVisible(),true);
 assert.equal(await page.locator('#operational-import-title').isVisible(),false);
 assert.equal(await page.locator('.lmp-edit-grid tbody tr').count(),2,'only staged rows shown initially');
 assert.equal(await page.locator('#lmp-kpis article').filter({hasText:'Rows needing cost review'}).locator('strong').innerText(),'2','cost-review KPI counts staged unresolved rows even when production rows are priced');
 const activityCell=page.getByRole('combobox',{name:'Page 3 row 1 Activity code',exact:true});
 assert.equal(await activityCell.inputValue(),'','suggestions do not automatically classify rows');
 await page.locator('[data-lmp-suggest]').first().click();assert.equal(await activityCell.inputValue(),'EXCAVATE','a suggestion requires explicit acceptance');
 await activityCell.selectOption('SAFE');
 await page.getByRole('textbox',{name:'Page 3 row 2 Task',exact:true}).fill('Travel between sites');
 assert.equal(await page.locator('[data-lmp-suggest][data-row="1"]').count(),0,'editing task clears the previous suggestion');
 await page.getByRole('textbox',{name:'Page 3 row 1 Hole IDs',exact:true}).fill('IB-26-054A');
 await page.locator('[data-lmp-group=equipment]').click();await page.locator('[data-lmp-group=essentials]').click();
 assert.equal(await page.getByRole('textbox',{name:'Page 3 row 1 Hole IDs',exact:true}).inputValue(),'IB-26-054A','column changes preserve draft edits');
 assert.equal(await activityCell.inputValue(),'SAFE','activity survives switching column groups');assert.equal(await page.locator('[data-lmp-suggest][data-row="1"]').count(),0,'stale suggestion stays cleared after re-render');
 await page.locator('[data-lmp-source]').first().click();await page.waitForSelector('#lmp-review[open]');
 assert.equal(await page.locator('#lmp-review-form input').count(),0,'source preview does not show the old tall edit form');
 await page.locator('#lmp-close').click();
 assert.equal(await page.getByRole('textbox',{name:'Page 3 row 1 Hole IDs',exact:true}).inputValue(),'IB-26-054A','source preview preserves draft edits');
 await page.locator('#lmp-save-drafts').click();await page.waitForFunction(()=>document.querySelector('#lmp-status').textContent==='Saving draft edits…');
 assert.equal(await page.getByRole('textbox',{name:'Page 3 row 1 Hole IDs',exact:true}).isDisabled(),true,'pending save locks cells before the response');
 assert.equal(await page.locator('[data-lmp-group=equipment]').isDisabled(),true);
 assert.equal(await page.locator('[data-lmp-source]').first().isDisabled(),true);
 assert.equal(await page.locator('#lmp-import-selection').isDisabled(),true);
 while(!releaseSave)await new Promise(resolve=>setTimeout(resolve,10));releaseSave();
 await page.waitForFunction(()=>document.querySelector('#lmp-status').textContent.startsWith('Draft edits saved'));
 assert.equal(await page.getByRole('textbox',{name:'Page 3 row 1 Hole IDs',exact:true}).isDisabled(),false,'saved grid unlocks after refresh');
 assert.equal(saved.pages[0].document.rows[0].activity_code,'SAFE');assert.equal(saved.pages[0].document.rows[1].activity_code,'','unaccepted suggestions remain unclassified');
 assert.equal(saved.pages[0].document.rows[0].reviewed,false,'activity selection does not review costing');assert.equal(saved.pages[0].document.rows[0].labour_rate_id,fixture.record.document.rows[0].labour_rate_id,'classification does not change rates');
 assert.equal(saved.pages[0].document.rows[0].hole_ids,'IB-26-054A');assert.equal(saved.pages[0].revision,1);assert.equal(staged.document.rows[0].imported,false,'save does not import');
 await page.getByRole('checkbox',{name:'Select page 3 row 1',exact:true}).check();
 await page.locator('#lmp-import-selection').click();await page.waitForFunction(()=>document.querySelector('#lmp-status').textContent.startsWith('1 rows imported'));
 assert.equal(staged.document.rows[0].activity_code,'SAFE','import preserves the saved activity');assert.deepEqual(importPayload.pages[0].row_indices,[0]);assert.equal(importPayload.pages[0].revision,2);assert.equal(staged.document.rows[1].imported,false);assert.equal(await page.locator('.lmp-edit-grid tbody tr').count(),1);
 await page.locator('#lmp-include-imported').check();assert.equal(await page.locator('.lmp-edit-grid tbody tr').count(),3);
 assert.deepEqual(await page.locator('[data-lmp-source]').allTextContents(),['Page 2 · row 1','Page 3 · row 1','Page 3 · row 2'],'staging pages follow PDF source order despite unordered API results');
 await page.screenshot({path:'tmp/lmp-staging-grid.png',fullPage:true});
 await page.locator('[data-lmp-tab=pages]').click();await page.locator('#lmp-content [data-lmp-open]').first().click();
 await page.waitForSelector('#lmp-review[open]');
 for(const [id,name]of [['lmp-page-pdf','Example LMP-page-2.pdf'],['lmp-original-pdf','Example LMP.pdf']]){const downloading=page.waitForEvent('download');await page.locator('#'+id).click();const file=await downloading;assert.equal(file.suggestedFilename(),name);assert.deepEqual(fs.readFileSync(await file.path()),Buffer.from(fixture.pdf,'base64'));}
 assert.deepEqual(pdfRequests,[null,'true']);
 await page.locator('#lmp-close').click();
 const download=page.waitForEvent('download');await page.locator('#lmp-csv').click();const csv=await download;assert.match(csv.suggestedFilename(),/LMP-EOS/);const csvText=fs.readFileSync(await csv.path(),'utf8');assert.match(csvText,/Activity code/);assert.match(csvText,/Safety \/ meetings/);assert.match(csvText,/Unclassified/);
 await page.locator('#eos-scope-switcher summary').click();
 await page.locator('#eos-contractor-filter').selectOption('DEPCO Drilling');
 await page.waitForSelector('#operational-import-title',{state:'visible'});
 assert.equal(await page.locator('#page-lmp').isVisible(),false,'other contractor never sees LMP records');
 assert.match(await page.locator('#operational-import-title').innerText(),/Depco/i);
 await page.locator('#eos-contractor-filter').selectOption('Other earthworks');
 assert.equal(await page.locator('#page-lmp').isVisible(),false,'Earthworks category alone does not select LMP data');
 await page.locator('#eos-contractor-filter').selectOption('LMP');
 await page.waitForSelector('#page-importer.lmp-contractor-mode .lmp-edit-grid tbody tr');
 await page.locator('.drawer-nav-item[data-page=reports]').click();
 await page.waitForSelector('#page-reports.lmp-contractor-mode #lmp-content tbody tr');
 assert.match(await page.locator('#lmp-page-title').innerText(),/Earthworks production/);
 await page.screenshot({path:'tmp/lmp-desktop.png',fullPage:true});
 await page.setViewportSize({width:390,height:844});await page.evaluate(()=>closeDrawer());await page.waitForTimeout(300);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await page.screenshot({path:'tmp/lmp-mobile.png',fullPage:true});
 fail=true;await page.locator('#lmp-refresh').click();await page.waitForFunction(()=>document.querySelector('#lmp-status').textContent==='Example failure');
 assert.equal(await page.locator('#lmp-content tbody tr').count(),0,'failed load clears stale amounts');
 assert.deepEqual(errors,[]);console.log('PASS: activity grid/save/import, explicit suggestions, filtered activity reports and CSV, contractor routing, importer, Production Report, source PDFs, register, 52 rates, fleet save/apply/read-only, review/save, CSV, contractor isolation, mobile, failure state');
}catch(error){console.error('Page errors:',errors);console.error('UI status:',await page.locator('body').innerText());await page.screenshot({path:'tmp/lmp-test-failure.png',fullPage:true});throw error;}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(e=>{console.error(e);process.exit(1)});
