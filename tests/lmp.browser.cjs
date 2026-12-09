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
from lmp_activities import ACTIVITY_CODES
document=priced();document['rows'][0]['imported']=True
record={'id':'11111111-1111-4111-8111-111111111111','document':validate(document),'page_number':2,'filename':'Example LMP.pdf','revision':1,'can_edit':True,'state':'ready','raw_ocr':{'warnings':['Check shift-level SMU']}}
print(json.dumps({'record':record,'report':summary([record]),'catalog':{'rates':RATES,'version':VERSION,'can_import':True,'activity_codes':ACTIVITY_CODES},'pdf':base64.b64encode(source_pdf_fixture()).decode()}))
`],{encoding:'utf8'}));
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
await context.addInitScript(scope=>{localStorage.setItem('drillops_supabase_session',JSON.stringify({access_token:'test',expires_at:9999999999,user:{id:'test-user'}}));if(!localStorage.getItem('drillops_business_scope'))localStorage.setItem('drillops_business_scope',JSON.stringify(scope));},scope);
let saved=null,fail=false,pdfRequests=[],savedMapping=null,applied=false,importPayload=null,releaseSave=null,saveFailure='';
let weatherFail=false,holdWeather=true,releaseWeather=null,weatherRequests=[];
fixture.record.document.rows[0].imported=true;
const staged=structuredClone(fixture.record);staged.id='22222222-2222-4222-8222-222222222222';staged.page_number=3;
staged.document.rows=[0,1].map(()=>({...structuredClone(fixture.record.document.rows[0]),imported:false,reviewed:false,activity_code:'',suggested_activity_code:'EXCAVATE',activity_suggestion_reason:'Task mentions excavating a sump',cost:null,issues:['OCR / allocation review required']}));
let fleet={fleet:[{call_sign:'ABI09',description:'',equipment_rate_id:'',labour_rate_id:'',notes:'',revision:0,mapped:false}],can_manage:true};
await context.route('http://localhost:8000/**',async route=>{
 const request=route.request(),url=new URL(request.url()),path=url.pathname;
 let data=[];
 if(path==='/mobile/me')data={name:'Example reviewer',role:'System Administrator',management_portal_access:true,apps:['eos'],owner:true};
 if(path==='/platform/context')data={platform_admin:true,workspaces:[{id:'w',name:'Example company',role:'owner'}],projects:[{id:'p',workspace_id:'w',name:'Exploration'}],campaigns:[{id:'c',workspace_id:'w',project_id:'p',name:'Ironbark 2026',legacy_name:'Ironbark',legacy_program:'Exploration',client_id:1}],shares:[]};
 if(path==='/contractors')data=[{name:'LMP',category:'Earthworks',eos_imports_enabled:true,eos_reports_enabled:true},{name:'DEPCO Drilling',category:'Drilling',eos_imports_enabled:true,eos_reports_enabled:true},{name:'Other earthworks',category:'Earthworks',eos_imports_enabled:true,eos_reports_enabled:true}];
 if(path==='/eos/weather'){
  const start=url.searchParams.get('start'),end=url.searchParams.get('end');weatherRequests.push({start,end});
  if(holdWeather)await new Promise(resolve=>{releaseWeather=resolve;});
  if(weatherFail)return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({detail:'Weather unavailable'})});
  const days=[];for(let day=new Date(start+'T00:00:00Z'),last=new Date(end+'T00:00:00Z'),index=0;day<=last;day.setUTCDate(day.getUTCDate()+1),index++)days.push({date:day.toISOString().slice(0,10),max_c:index===1?null:31+index%5,humidity_at_max:index===1?null:55+index%12,rain_mm:index===2?8:0,condition_code:index===2?25:2});
  data={available:true,days};
 }
 if(path==='/eos/lmp/catalog')data=fixture.catalog;
 if(path==='/eos/lmp/fleet')data=fleet;
 if(path==='/eos/lmp/fleet/ABI09'&&request.method()==='PUT'){savedMapping=JSON.parse(request.postData());fleet.fleet[0]={...fleet.fleet[0],...savedMapping,revision:1,mapped:true};data={item:fleet.fleet[0]};}
 if(path==='/eos/lmp/fleet/apply'&&request.method()==='POST'){applied=true;data={pages_updated:1,rows_updated:1};}
 if(path==='/eos/lmp/report'){if(fail)return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({detail:'Example failure'})});data={...fixture.report,page_states:[]};}
 if(path==='/eos/lmp/staging')data={pages:[staged,fixture.record],next:null};
 if(path==='/eos/lmp/staging/save'){if(saveFailure)return route.fulfill({status:409,contentType:'application/json',body:JSON.stringify({detail:saveFailure})});saved=JSON.parse(request.postData());await new Promise(resolve=>{releaseSave=resolve;});assert.equal(saved.pages[0].revision,staged.revision);staged.document=saved.pages[0].document;staged.revision++;data={pages:[staged],saved_pages:1};}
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
 await page.waitForSelector('#page-reports.lmp-contractor-mode #lmp-report-document');
 assert.match(page.url(),/view=reports/,'legacy bookmark opens regular Production Report');
 assert.equal(await page.locator('.drawer-nav-item[data-page=lmp]').count(),0);
 assert.equal(await page.locator('#eos-contractor-filter').inputValue(),'LMP');
 assert.equal(await page.locator('#lmp-upload-panel').isVisible(),false);
 const chartRows=kind=>page.locator('[data-lmp-chart="'+kind+'"] .lmp-chart-row');
 assert.equal(await chartRows('activity-hours').count(),4,'all classified and unclassified activity groups appear');
 assert.equal(await chartRows('activity-hours').filter({hasText:'Active work'}).getAttribute('data-value'),'3.5');
 assert.equal(await chartRows('activity-cost').filter({hasText:'EXCAVATE'}).getAttribute('data-value'),'595.5');
 assert.equal(await chartRows('activity-cost').filter({hasText:'SAFE'}).getAttribute('data-value'),'0','reviewed zero is a known amount');
 assert.equal(await chartRows('activity-cost').filter({hasText:'TRAVEL'}).getAttribute('data-value'),'','unresolved costs are not plotted as zero');
 assert.equal(await chartRows('activity-hours').filter({hasText:'Travel / mobilisation'}).getAttribute('data-missing'),'1');
 assert.match(await page.locator('#lmp-report-activity').innerText(),/Unclassified/);
 assert.equal(await chartRows('period-cost').count(),4,'cost trend includes separate dated and undated periods');
 assert.equal(await chartRows('daily-work').count(),8,'main daily plot includes calendar gaps between reports');
 assert.equal(await page.locator('.lmp-daily-work-point[data-label="2026-12-03"] rect[data-category=active]').getAttribute('data-hours'),'3.5');
 assert.equal(await page.locator('.lmp-daily-work-point[data-label="2026-12-04"] rect[data-category=other]').getAttribute('data-hours'),'0.5');
 assert.equal(await page.locator('.lmp-daily-work-point[data-label="2026-12-05"]').getAttribute('data-count'),'0','no entries is distinct from unresolved time');
 assert.equal(await page.locator('.lmp-daily-work-point[data-label="2026-12-10"]').getAttribute('data-missing'),'1');
 assert.deepEqual(await page.locator('[data-chart-type]').evaluateAll(figures=>[...new Set(figures.map(figure=>figure.dataset.chartType))].sort()),['donut','line','stacked-columns'],'report uses the drilling-style chart variety');
 assert.equal(await page.locator('#lmp-report-document table:not([role="presentation"])').count(),0,'production report is diagram-led, not a data table');
 assert.match(await page.locator('#lmp-report-allocation').innerText(),/Unallocated/);
 assert.match(await page.locator('.lmp-weather-status').first().innerText(),/Loading historical/,'weather never blocks activity figures');
 await page.evaluate(()=>{window.__printCalls=0;window.print=()=>{window.__printCalls++;};});await page.locator('#lmp-print').click();
 assert.equal(await page.evaluate(()=>window.__printCalls),0,'Print waits for pending weather');
 while(!releaseWeather)await new Promise(resolve=>setTimeout(resolve,10));holdWeather=false;releaseWeather();
 await page.waitForFunction(()=>window.__printCalls===1);
 await page.waitForSelector('[data-weather-date]');
 const weatherAligned=await page.locator('[data-lmp-chart=daily-work]').evaluateAll(figures=>figures.every(figure=>{
  const strip=figure.querySelector('.lmp-weather-strip'),work=figure.querySelector('.lmp-daily-work-svg');
  return !!(strip.compareDocumentPosition(work)&Node.DOCUMENT_POSITION_FOLLOWING)&&[...strip.querySelectorAll('circle[data-weather-date]')].every(point=>{
   const bar=figure.querySelector('.lmp-daily-work-point[data-label="'+point.dataset.weatherDate+'"] rect');
   return bar&&Math.abs(Number(point.getAttribute('cx'))-(Number(bar.getAttribute('x'))+Number(bar.getAttribute('width'))/2))<0.001;
  });
 }));assert.equal(weatherAligned,true,'regional weather is above and horizontally aligned to the same daily dates');
 assert.equal(await page.locator('circle[data-weather-date="2026-12-04"]').count(),0,'missing weather observations stay gaps');
 assert.equal(await page.locator('[data-weather-series=high]').first().getAttribute('d').then(value=>(value.match(/M/g)||[]).length),2,'weather line breaks at missing observations');
 await page.emulateMedia({media:'print'});
 assert.equal(await page.locator('#lmp-report-activity').isVisible(),true,'print includes the activity diagrams');assert.equal(await page.locator('#lmp-report-period').isVisible(),true,'print includes period diagrams');
 assert.equal(await page.locator('#lmp-controls').isVisible(),false);assert.equal(await page.locator('.drawer').isVisible(),false);
 await page.pdf({path:'tmp/lmp-activities.pdf',printBackground:true,preferCSSPageSize:true});await page.emulateMedia({media:'screen'});await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
 await page.locator('.drawer-nav-item[data-page=activities]').click();
 await page.waitForSelector('#lmp-content [data-lmp-open]');
 assert.equal(await page.locator('#page-lmp').isVisible(),true);
 assert.match(await page.locator('#lmp-kpis').innerText(),/595\.50/);
 await page.locator('#lmp-search').fill('not-present');assert.match(await page.locator('#lmp-content').innerText(),/No matching/);
 await page.locator('#lmp-search').fill('Safety');assert.equal(await page.locator('#lmp-content tbody tr').count(),1,'search matches activity labels');
 await page.locator('#lmp-search').fill('ABI09');assert.equal(await page.locator('#lmp-content tbody tr').count(),1);
 weatherFail=true;await page.locator('[data-lmp-tab=periods]').click();assert.match(await page.locator('#lmp-content').innerText(),/2026-12-03/);
 assert.equal(await chartRows('activity-hours').count(),1,'activity diagrams follow the search filter');assert.equal(await chartRows('daily-work').count(),1);
 await page.waitForSelector('[data-lmp-weather-retry]');assert.equal(await chartRows('activity-cost').first().getAttribute('data-value'),'595.5','weather failure leaves report figures intact');
 weatherFail=false;await page.locator('[data-lmp-weather-retry]').first().click();await page.waitForSelector('circle[data-weather-date="2026-12-03"]');
 const requestsBeforeGrouping=weatherRequests.length;
 await page.locator('#lmp-period').selectOption('week');await page.waitForFunction(()=>document.querySelector('#lmp-content').textContent.includes('2026-11-30'));
 assert.equal(weatherRequests.length,requestsBeforeGrouping,'changing summary grouping reuses the same daily weather window');
 await page.locator('.drawer-nav-item[data-page=rates]').click();await page.waitForSelector('#lmp-sor tbody tr');
 await page.getByLabel('Rate rows per page').selectOption('100');assert.equal(await page.locator('#lmp-sor tbody tr').count(),45);
 await page.locator('#lmp-sor [data-section=Personnel]').click();assert.equal(await page.locator('#lmp-sor tbody tr').count(),7);
 await page.locator('.eos-lmp-fleet summary').click();
 await page.locator('[data-lmp-fleet="ABI09"]').click();await page.waitForSelector('#lmp-fleet-dialog[open]');
 await page.locator('#lmp-fleet-form [name=description]').fill('25 tonne excavator');
 const equipmentRate=fixture.catalog.rates.find(r=>r.name==='Excavator 25T').id;
 await page.locator('#lmp-fleet-form [name=equipment_rate_id]').selectOption(equipmentRate);
 await page.locator('#lmp-fleet-save').click();await page.waitForSelector('#lmp-fleet-dialog[open]',{state:'hidden'});
 await page.waitForFunction(()=>document.querySelector('#lmp-status').textContent.startsWith('Fleet mapping saved'));
 await page.locator('.eos-lmp-fleet summary').click();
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
 assert.equal(await page.locator('[data-lmp-group=equipment]').count(),0);
 assert.equal(await page.getByRole('textbox',{name:'Page 3 row 1 Call sign',exact:true}).isVisible(),true);
 const task=page.getByRole('textbox',{name:'Page 3 row 2 Task',exact:true});
 await task.fill('Prestart checks\nTravel to site and inspect the water truck before starting the next task');
 assert.equal(await task.evaluate(el=>el.tagName),'TEXTAREA');
 assert.equal(await task.evaluate(el=>el.scrollHeight<=el.clientHeight+2),true,'task grows to fit wrapped text');
 await page.getByRole('checkbox',{name:'Select page 3 row 2',exact:true}).check();
 await page.getByRole('button',{name:'Remove page 3 row 2',exact:true}).click();
 assert.equal(await page.locator('.lmp-edit-grid tbody tr').count(),1);
 assert.equal(await page.locator('#lmp-import-selection').isDisabled(),true,'removed selection cannot import');
 await page.locator('#lmp-include-removed').check();
 await page.getByRole('button',{name:'Restore page 3 row 2',exact:true}).click();
 await page.locator('#lmp-include-removed').uncheck();
 assert.equal(await page.locator('.lmp-edit-grid tbody tr').count(),2);
 const activityCell=page.getByRole('combobox',{name:'Page 3 row 1 Activity code',exact:true});
 assert.equal(await activityCell.inputValue(),'','suggestions do not automatically classify rows');
 await page.locator('[data-lmp-suggest]').first().click();assert.equal(await activityCell.inputValue(),'EXCAVATE','a suggestion requires explicit acceptance');
 await activityCell.selectOption('SAFE');
 await page.getByRole('textbox',{name:'Page 3 row 2 Task',exact:true}).fill('Travel between sites');
 assert.equal(await page.locator('[data-lmp-suggest][data-row="1"]').count(),0,'editing task clears the previous suggestion');
 assert.equal(await page.locator('.lmp-location-details').count(),0,'no fields hidden in expanding groups');
 assert.equal(await page.locator('.lmp-edit-grid tbody tr').first().locator('td:has([data-field])').count(),22,'each work and equipment field has its own cell');
 assert.equal(await page.locator('.lmp-edit-grid tbody tr').first().evaluate(row=>[...row.querySelectorAll('td')].every(cell=>cell.querySelectorAll('[data-field]').length<=1)),true);
 assert.equal(await page.locator('.lmp-grid-scroll').evaluate(el=>el.scrollWidth>el.clientWidth),true,'spreadsheet scrolls horizontally');
 assert.equal(await page.locator('[data-field=pad_ids]').count(),0,'Pad ID is represented by Site IDs');
 await page.locator('[data-field=site_ids][data-row="0"]').fill('IB-26-011');
 await page.locator('[data-field=hole_ids][data-row="0"]').fill('IB-26-054A');
 await page.locator('[data-lmp-group=raw]').click();await page.locator('[data-lmp-group=essentials]').click();
 assert.equal(await page.locator('[data-field=hole_ids][data-row="0"]').inputValue(),'IB-26-054A','column changes preserve draft edits');
 assert.equal(await activityCell.inputValue(),'SAFE','activity survives switching column groups');assert.equal(await page.locator('[data-lmp-suggest][data-row="1"]').count(),0,'stale suggestion stays cleared after re-render');
 await page.locator('[data-lmp-source]').first().click();await page.waitForSelector('#lmp-review[open]');
 assert.equal(await page.locator('#lmp-review-form input').count(),0,'source preview does not show the old tall edit form');
 await page.locator('#lmp-close').click();
 assert.equal(await page.locator('[data-field=hole_ids][data-row="0"]').inputValue(),'IB-26-054A','source preview preserves draft edits');
 await page.locator('#lmp-save-drafts').click();await page.waitForFunction(()=>document.querySelector('#lmp-status').textContent==='Saving draft edits…');
 assert.equal(await page.locator('[data-field=hole_ids][data-row="0"]').isDisabled(),true,'pending save locks cells before the response');
 assert.equal(await page.locator('[data-lmp-group=raw]').isDisabled(),true);
 assert.equal(await page.locator('[data-lmp-source]').first().isDisabled(),true);
 assert.equal(await page.locator('#lmp-import-selection').isDisabled(),true);
 while(!releaseSave)await new Promise(resolve=>setTimeout(resolve,10));releaseSave();
 await page.waitForFunction(()=>document.querySelector('#lmp-status').textContent.startsWith('Draft edits saved'));
 assert.equal(await page.locator('[data-field=hole_ids][data-row="0"]').isDisabled(),false,'saved grid unlocks after refresh');
 assert.equal(saved.pages[0].document.rows[0].activity_code,'SAFE');assert.equal(saved.pages[0].document.rows[1].activity_code,'','unaccepted suggestions remain unclassified');
 assert.equal(saved.pages[0].document.rows[0].reviewed,false,'activity selection does not review costing');assert.equal(saved.pages[0].document.rows[0].labour_rate_id,fixture.record.document.rows[0].labour_rate_id,'classification does not change rates');
 assert.equal(saved.pages[0].document.rows[0].site_ids,'IB-26-011');assert.equal(saved.pages[0].document.rows[0].pad_ids,'IB-26-011');assert.equal(saved.pages[0].document.rows[0].hole_ids,'IB-26-054A');assert.equal(saved.pages[0].revision,1);assert.equal(staged.document.rows[0].imported,false,'save does not import');
 await page.getByRole('checkbox',{name:'Select page 3 row 1',exact:true}).check();
 await page.locator('#lmp-import-selection').click();await page.waitForFunction(()=>document.querySelector('#lmp-status').textContent.startsWith('1 rows imported'));
 assert.equal(staged.document.rows[0].activity_code,'SAFE','import preserves the saved activity');assert.deepEqual(importPayload.pages[0].row_indices,[0]);assert.equal(importPayload.pages[0].revision,2);assert.equal(staged.document.rows[1].imported,false);assert.equal(await page.locator('.lmp-edit-grid tbody tr').count(),1);
 await page.locator('#lmp-include-imported').check();assert.equal(await page.locator('.lmp-edit-grid tbody tr').count(),3);
 assert.deepEqual(await page.locator('[data-lmp-source]').allTextContents(),['Page 2 · row 1','Page 3 · row 1','Page 3 · row 2'],'staging pages follow PDF source order despite unordered API results');
 await page.screenshot({path:'tmp/lmp-staging-grid.png',fullPage:true});
 // A missing activity can be added even when its source page is already imported.
 await page.locator('#lmp-include-imported').uncheck();
 assert.equal(await page.locator('#lmp-add-row').isVisible(),true,'Add row is discoverable above the grid');
 assert.equal(await page.locator('#lmp-add-page option[value="'+fixture.record.id+'"]').count(),1,'fully imported pages remain available as an addition destination');
 await page.locator('#lmp-add-page').selectOption(fixture.record.id);
 await page.locator('#lmp-add-row').click();
 const discardedTask=page.getByRole('textbox',{name:'Page 2 row 2 Task',exact:true});
 assert.equal(await discardedTask.isVisible(),true,'a new staged row is visible without including imported rows');
 await discardedTask.fill('This unsaved addition will be discarded');
 await page.getByRole('checkbox',{name:'Select page 2 row 2',exact:true}).check();
 await page.locator('#lmp-discard-drafts').click();
 await page.waitForFunction(()=>document.querySelector('#lmp-status').textContent.startsWith('Discarded unsaved'));
 assert.equal(await discardedTask.count(),0,'discard removes an unsaved appended row');
 assert.equal(fixture.record.document.rows.length,1,'discard never changes the saved source document');
 assert.equal(await page.locator('#lmp-import-selection').isDisabled(),true,'discard clears the appended row selection');
 const originalRows=structuredClone(staged.document.rows),originalRevision=staged.revision;
 await page.locator('[data-lmp-group=raw]').click();
 await page.locator('#lmp-search').fill('no-existing-activity-matches-this');
 assert.equal(await page.locator('.lmp-edit-grid tbody tr').count(),0);
 await page.locator('#lmp-add-page').selectOption(staged.id);
 await page.locator('#lmp-add-row').click();
 const newTask=page.getByRole('textbox',{name:'Page 3 row 3 Task',exact:true});
 assert.equal(await page.locator('#lmp-search').inputValue(),'','adding clears a search that would hide the blank row');
 assert.equal(await page.locator('[data-lmp-group=essentials]').getAttribute('aria-pressed'),'true','adding opens editable work columns');
 assert.equal(await newTask.evaluate(el=>document.activeElement===el),true,'adding focuses the new Task cell');
 assert.equal(await newTask.inputValue(),'','a new activity does not copy another task');
 assert.equal(await page.getByRole('checkbox',{name:'Select page 3 row 3',exact:true}).isChecked(),false,'adding does not implicitly select a row for import');
 assert.equal(await page.getByRole('checkbox',{name:'Page 3 row 3 Reviewed',exact:true}).isChecked(),false,'a new activity remains unreviewed');
 assert.equal(await page.getByRole('textbox',{name:'Page 3 row 3 Start',exact:true}).inputValue(),'','times are not copied from an existing activity');
 await newTask.fill('Added missing water delivery');
 await page.getByRole('textbox',{name:'Page 3 row 3 Start',exact:true}).fill('10:00');
 await page.getByRole('textbox',{name:'Page 3 row 3 Finish',exact:true}).fill('11:00');
 await page.locator('[data-lmp-group=raw]').click();await page.locator('[data-lmp-group=essentials]').click();
 assert.equal(await newTask.inputValue(),'Added missing water delivery','new row edits survive changing columns');
 await page.locator('[data-lmp-source="'+staged.id+'"]').last().click();await page.waitForSelector('#lmp-review[open]');
 await page.locator('#lmp-close').click();
 assert.equal(await newTask.inputValue(),'Added missing water delivery','new row edits survive viewing the source');
 saveFailure='A source page changed. Refresh before saving.';
 await page.locator('#lmp-save-drafts').click();
 await page.waitForFunction(()=>document.querySelector('#lmp-status').textContent.includes('Your grid entries have been kept'));
 assert.equal(await newTask.inputValue(),'Added missing water delivery','failed saves retain the appended draft');
 assert.equal(staged.document.rows.length,2,'failed saves leave server rows unchanged');
 saveFailure='';releaseSave=null;
 await page.locator('#lmp-save-drafts').click();
 await page.waitForFunction(()=>document.querySelector('#lmp-status').textContent==='Saving draft edits…');
 assert.equal(await page.locator('#lmp-add-row').isDisabled(),true,'cannot append rows while saving');
 assert.equal(await page.locator('#lmp-add-page').isDisabled(),true,'cannot switch the addition destination while saving');
 while(!releaseSave)await new Promise(resolve=>setTimeout(resolve,10));releaseSave();
 await page.waitForFunction(()=>document.querySelector('#lmp-status').textContent.startsWith('Draft edits saved'));
 assert.equal(staged.document.rows.length,3,'save appends the new activity');
 assert.deepEqual(staged.document.rows.slice(0,2),originalRows,'adding leaves original rows and their indices intact');
 assert.equal(staged.revision,originalRevision+1);
 assert.equal(staged.document.rows[2].imported,false,'saving a new row does not import it');
 assert.equal(staged.document.rows[2].reviewed,false);
 assert.equal(staged.document.rows[2].removed,false);
 assert.equal(staged.document.rows[2].chargeable,true);
 assert.equal(await newTask.inputValue(),'Added missing water delivery','appended row survives the save reload');
 await page.getByRole('checkbox',{name:'Select page 3 row 3',exact:true}).check();
 await page.locator('#lmp-import-selection').click();
 await page.waitForFunction(()=>document.querySelector('#lmp-status').textContent.startsWith('1 rows imported'));
 assert.deepEqual(importPayload.pages[0].row_indices,[2],'only the explicitly selected appended row is imported');
 assert.equal(staged.document.rows[2].imported,true);
 assert.equal(staged.document.rows[1].imported,false,'other staged activities remain unimported');
 assert.equal(await newTask.count(),0,'the imported addition follows the existing imported-row filter');
 // Addition availability follows permission and the total retained row count.
 fixture.record.can_edit=false;staged.can_edit=false;
 await page.locator('#lmp-refresh').click();
 await page.waitForFunction(()=>document.querySelector('[data-field=task]')?.disabled===true);
 assert.equal(await page.locator('#lmp-add-row').isDisabled(),true,'read-only source pages cannot receive rows');
 const savedRows=structuredClone(staged.document.rows);staged.can_edit=true;
 staged.document.rows=Array.from({length:100},()=>({...structuredClone(savedRows[0]),imported:true}));
 await page.locator('#lmp-refresh').click();
 await page.waitForFunction(()=>document.querySelector('#lmp-add-page option[value="22222222-2222-4222-8222-222222222222"]')?.disabled===true);
 assert.equal(await page.locator('#lmp-add-row').isDisabled(),true,'100 retained source rows prevent another addition');
 staged.document.rows=savedRows;fixture.record.can_edit=true;
 await page.locator('#lmp-refresh').click();await page.waitForSelector('.lmp-edit-grid tbody tr');
 await page.locator('#lmp-include-imported').check();
 await page.screenshot({path:'tmp/lmp-add-row.png',fullPage:true});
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
 await page.waitForSelector('#page-reports.lmp-contractor-mode #lmp-report-document');
 assert.match(await page.locator('#lmp-page-title').innerText(),/Earthworks production/);
 await page.screenshot({path:'tmp/lmp-desktop.png',fullPage:true});
 await page.setViewportSize({width:390,height:844});await page.evaluate(()=>closeDrawer());await page.waitForTimeout(300);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await page.screenshot({path:'tmp/lmp-mobile.png',fullPage:true});
 // Exercise the actual print document with every activity class and enough groups to
 // require continuation pages. Distinct quantities prevent day rates posing as hours.
 await page.setViewportSize({width:1500,height:1000});
 fixture.report.rows=Array.from({length:24},(_,index)=>{
  const activity=fixture.catalog.activity_codes[index%fixture.catalog.activity_codes.length];
  return {...fixture.report.rows[0],date:index===22?'':new Date(Date.UTC(2026,10,8+index)).toISOString().slice(0,10),
   report_id:'report-'+index,operator:'Operator '+index,task:'Reviewed activity '+index,
   activity_code:index===23?'':activity.code,activity_label:index===23?'Unclassified':activity.label,
   activity_category:index===23?'unclassified':activity.category,activity_hours:index===2?null:'3.5',
   cost:index===2?null:index===1?'0.00':String(100+index),reviewed:index!==4,
   equipment_id:'LMP '+(100+index)+' - fleet unit with a long descriptive call sign',
   machine_hours:'2.25',equipment_quantity:'1',equipment_rate_id:fixture.catalog.rates.find(r=>r.unit==='day')?.id||'',
   site:index===23?'':'Site '+String(index+1).padStart(2,'0')+' - North rehabilitation and exploration access road at Carborough Downs',
   workstream:['Exploration','SIS','Gas Riser',''][index%4]};
 });
 await page.locator('#lmp-search').fill('');await page.locator('#lmp-period').selectOption('day');
 await page.waitForFunction(()=>document.querySelectorAll('[data-lmp-chart="site-cost"] .lmp-chart-row').length===24);
 assert.equal(await chartRows('activity-cost').count(),18,'all seventeen codes and unclassified are retained');
 assert.equal(await chartRows('activity-hours').count(),8,'activity share diagram includes every category and Unclassified');
 assert.equal(await chartRows('site-cost').count(),24,'large charts do not silently omit sites');
 assert.equal(await chartRows('period-cost').count(),24,'all selected dated and undated periods are retained');
 assert.equal(await chartRows('daily-work').count(),24,'main timeline preserves the complete calendar span');
 assert.equal(await page.locator('.lmp-daily-work-point[data-label="2026-11-30"]').getAttribute('data-count'),'0','undated activities are not assigned to a calendar day');
 assert.equal(await chartRows('equipment-hours').count(),24,'all equipment identifiers are retained');
 assert.equal(await chartRows('equipment-hours').first().getAttribute('data-value'),'2.25','day-rate quantity is not treated as machine hours');
 assert.equal(await chartRows('equipment-hours').filter({hasText:'LMP 104'}).getAttribute('data-value'),'','unreviewed machine hours remain unresolved');
 assert.equal(await page.locator('#lmp-report-document svg').count()>5,true,'report contains vector diagrams');
 assert.equal(await page.locator('[data-lmp-chart]').evaluateAll(figures=>figures.every(figure=>figure.querySelectorAll('.lmp-chart-row').length<=({donut:8,line:12,'stacked-columns':14}[figure.dataset.chartType]||6))),true,'long charts have printable continuation groups');
 await page.waitForSelector('circle[data-weather-date="2026-11-08"]');
 assert.equal(await page.locator('[data-lmp-chart=daily-work] .lmp-weather-strip').count(),2,'each daily continuation repeats aligned regional weather');
 await page.screenshot({path:'tmp/lmp-visual-report.png',fullPage:true});
 await page.evaluate(()=>{eosPeriodSummary={};window.dispatchEvent(new Event('beforeprint'));});
 assert.equal(await page.evaluate(()=>document.body.classList.contains('lmp-print')),true,'Ctrl+P prepares the same document');
 assert.equal(await page.evaluate(()=>document.body.classList.contains('eos-period-print')),false,'stale drilling summary cannot change LMP print state');
 await page.emulateMedia({media:'print'});
 assert.equal(await page.locator('#lmp-report-document .do-report-header').isVisible(),true,'standard report branding is printable');
 assert.equal(await page.locator('#lmp-controls').isVisible(),false);assert.equal(await page.locator('.drawer').isVisible(),false);
 assert.equal(await page.locator('#lmp-report-document').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true,'print document has no horizontal overflow');
 await page.pdf({path:'tmp/lmp-visual-report.pdf',printBackground:true,preferCSSPageSize:true});
 const pdfCheck=JSON.parse(require('node:child_process').execFileSync('python',['-X','utf8','-c',`
import json,re
from pypdf import PdfReader
report=PdfReader('tmp/lmp-visual-report.pdf')
texts=[page.extract_text() for page in report.pages]
assert len(report.pages)>1, 'Large report should paginate'
assert all(abs(float(page.mediabox.width)-595.28)<1 and abs(float(page.mediabox.height)-841.89)<1 for page in report.pages), 'Report must use A4 portrait'
assert all('DrillOps' in re.sub(r'\\s+','',text) and 'LMP' in re.sub(r'\\s+','',text) for text in texts), 'Branded heading must repeat on every page'
assert not any('Import reports' in text or 'Workspace settings' in text for text in texts), 'Application chrome leaked into PDF'
joined='\\n'.join(texts)
assert 'Unclassified' in joined and 'Unallocated' in joined, 'Unclassified allocations must remain visible'
assert 'Prepared' in joined and 'AEST' in joined, 'Report needs preparation footer'
assert 'Weather' in texts[0] and 'Daily active earthworks' in texts[0], 'Main weather and daily work chart must be on page one'
print(json.dumps({'pages':len(report.pages),'a4':True,'repeated_header':True}))
`],{encoding:'utf8'}));console.log('PDF checks:',pdfCheck);
 await page.emulateMedia({media:'screen'});await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
 assert.equal(await page.evaluate(()=>document.body.classList.contains('lmp-print')),false,'afterprint restores normal screen mode');
 const printedBeforeNavigation=await page.evaluate(()=>window.__printCalls);
 holdWeather=true;releaseWeather=null;await page.locator('#lmp-from').fill('2026-11-09');await page.locator('#lmp-from').press('Tab');
 while(!releaseWeather)await new Promise(resolve=>setTimeout(resolve,10));
 await page.locator('#lmp-print').click();
 await page.locator('#eos-scope-switcher summary').click();await page.locator('#eos-contractor-filter').selectOption('DEPCO Drilling');
 await page.waitForFunction(()=>!document.body.classList.contains('lmp-contractor-active'));
 const weatherResponse=page.waitForResponse(response=>response.url().includes('/eos/weather?')&&response.url().includes('2026-11-09'));holdWeather=false;releaseWeather();await weatherResponse;
 await page.evaluate(()=>window.dispatchEvent(new Event('beforeprint')));
 assert.equal(await page.evaluate(()=>document.body.classList.contains('lmp-print')),false,'other contractors never receive LMP print styling');
 await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
 await page.locator('#eos-contractor-filter').selectOption('LMP');await page.waitForSelector('#lmp-report-document');
 await page.waitForSelector('circle[data-weather-date="2026-11-09"]');
 assert.equal(await page.evaluate(()=>window.__printCalls),printedBeforeNavigation,'navigating during pending weather aborts the old print request');
 assert.equal(await page.locator('.lmp-weather-status').filter({hasText:'Loading historical'}).count(),0,'returning to the same contractor does not leave stale loading state');
 await page.locator('#business-all-projects').click();
 await page.waitForSelector('#lmp-report-document');
 assert.equal(await page.locator('#eos-contractor-filter').inputValue(),'LMP','All projects retains the normal contractor selection');
 assert.match(await page.locator('#business-context').innerText(),/All projects/);
 assert.deepEqual(await page.evaluate(()=>{const s=JSON.parse(localStorage.getItem('drillops_business_scope'));return [s.project_id,s.campaign_id];}),['','']);
 assert.match(await page.locator('#lmp-scope-description').innerText(),/without a campaign assignment/);
 assert.equal(await page.locator('#lmp-kpis article').filter({hasText:'Source pages'}).locator('strong').innerText(),'2','Saved source pages remain available without an artificial campaign');
 fail=true;await page.locator('#lmp-refresh').click();await page.waitForFunction(()=>document.querySelector('#lmp-status').textContent==='Example failure');
 assert.equal(await chartRows('activity-cost').count(),0,'failed load clears stale amounts');
 assert.deepEqual(errors,[]);console.log('PASS: add/discard/save/reload/import rows, add permissions/limits, activity grid/save/import, explicit suggestions, filtered activity reports and CSV, contractor routing, importer, Production Report, source PDFs, register, 52 rates, fleet save/apply/read-only, review/save, CSV, contractor isolation, mobile, failure state');
}catch(error){console.error('Page errors:',errors);console.error('UI status:',await page.locator('body').innerText());await page.screenshot({path:'tmp/lmp-test-failure.png',fullPage:true});throw error;}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(e=>{console.error(e);process.exit(1)});
