import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir,readFile} from 'node:fs/promises';
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
const context=await browser.newContext({viewport:{width:1440,height:1050}});
await context.addInitScript(()=>{
 localStorage.setItem('drillops_supabase_session',JSON.stringify({access_token:'test',expires_at:9999999999,user:{id:'test-user'}}));
 localStorage.setItem('drillops_business_scope',JSON.stringify({subject:'test-user',workspace_id:'w',project_id:'',campaign_id:''}));
 sessionStorage.setItem('drillops_contractor','Mitchells Drilling');
});
const contractor='Mitchells Drilling',common={contractor,project:'Alpha',program:'Exploration',date:'2026-11-20',drill_rig:'Rig 1',source_file:'mixed-methods.pdf',hole_num:'A1',shift:'Day'};
const rows=[
 {...common,id:1,code:'Drill_Core',total_metres:30,total_time:'3:00',line_cost:6000},
 {...common,id:2,code:'Drill_Chip_or_Open_hole',total_metres:270,total_time:'3:00',line_cost:10800},
 {...common,id:3,code:'H_Standby_Wet_Weath',total_time:'2:00',unit_rate:500,line_cost:1000},
 {...common,id:4,date:'2026-11-21',source_file:'core-heavy.pdf',code:'Drill_Core',total_metres:270,total_time:'9:00',line_cost:54000},
 {...common,id:5,date:'2026-11-21',source_file:'core-heavy.pdf',code:'Drill_Chip_or_Open_hole',total_metres:30,total_time:'1:00',line_cost:1200},
 {...common,id:6,project:'Beta',drill_rig:'Rig 2',source_file:'unpriced.pdf',code:'Drill_Core',total_metres:90,total_time:'3:00',line_cost:null},
];
const supplies=[{...common,id:10,line_cost:200}];
const real=process.env.DR17_ANALYSIS?JSON.parse(await readFile(process.env.DR17_ANALYSIS,'utf8')):null;
let requests=0;
await context.route('http://localhost:8000/**',async route=>{
 const url=new URL(route.request().url()),path=url.pathname;
 if(path==='/activity-report-data')requests++;
 const depco=url.searchParams.get('contractor')==='DEPCO Drilling';
 if(path==='/platform/context')return route.fulfill({json:{platform_admin:true,workspaces:[{id:'w',name:'Sample company',role:'owner'}],projects:[{id:'p',workspace_id:'w',name:'Exploration'}],campaigns:[],shares:[]}});
 const data=path==='/mobile/me'?{name:'Sample',role:'System Administrator',management_portal_access:true}:path==='/contractors'?[{name:contractor,category:'Drilling',program:'Exploration'},{name:'DEPCO Drilling',category:'Drilling',program:'Exploration'}]:path==='/clients'?[{id:1,name:'Sample'}]:path==='/projects'?[{id:1,client_id:1,name:'Alpha',program:'Exploration'},{id:2,client_id:1,name:'Beta',program:'Exploration'},{id:3,client_id:1,name:'Ironbark',program:'Exploration'}]:path==='/activity-report-data'?{activities:depco&&real?real.activities:rows,crew:[],consumables:depco&&real?real.supplies:supplies,report_approvals:[],activity_sheet_locks:[]}:[];
 if(path==='/mobile/me'){data.apps=['eos'];data.owner=true;}
 await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)});
});
const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
const text=id=>page.locator('#'+id).innerText();
try{
 await page.goto((process.env.TEST_BASE_URL||'http://localhost:8768')+'/eos.html?view=reports');
 await page.waitForFunction(()=>document.querySelector('#page-reports.active')&&!document.getElementById('eos-period-document').hidden);
 await page.locator('#eos-period-preset').selectOption('all');
 await page.locator('#eos-project-filter').selectOption('Alpha',{force:true});
 await page.waitForFunction(()=>document.getElementById('eos-period-narrative').textContent.startsWith('600.0 m'));
 assert.match(await text('eos-cost-time-insights'),/Total cost per metre[\s\S]*\$122.00[\s\S]*\$73,200.00 ÷ 600 m/);
 assert.match(await text('eos-cost-time-insights'),/Coring[\s\S]*50.0%[\s\S]*\$60,900.00[\s\S]*\$203.00/);
 assert.match(await text('eos-cost-time-insights'),/Chipping[\s\S]*50.0%[\s\S]*\$12,300.00[\s\S]*\$41.00/);
 assert.match(await text('eos-cost-time-insights'),/Shared costs, including days with no drilling, allocated by recorded drilling hours/);
 const panel=await page.locator('#eos-cost-time-insights').boundingBox(),bar=await page.locator('#eos-cost-time-insights .eos-utilisation-bar').boundingBox(),comparison=await page.locator('.eos-method-comparison').boundingBox();
 assert.ok(bar.width>panel.width*.9,'active drilling bar uses the full panel width');assert.ok(bar.y>comparison.y+comparison.height,'bar sits below the cost breakdown');
 assert.ok(panel.height<330,'cost panel stays compact');
 const headline=await page.locator('.eos-cost-summary').boundingBox();assert.ok(headline.y<comparison.y,'entire period cost is shown before method allocation');
 assert.equal(await page.locator('#eos-period-charge-totals').isVisible(),false);
 const previous=requests;await page.locator('#eos-period-show-charges').check();assert.equal(requests,previous);
 const totalText=await text('eos-period-charge-totals');
 assert.match(totalText,/Activity charges[\s\S]*\$73,000.00/);assert.match(totalText,/Supplies[\s\S]*\$200.00/);assert.match(totalText,/Total charges[\s\S]*\$73,200.00/);
 assert.match(await text('eos-period-register-total'),/\$73,000.00[\s\S]*\$200.00[\s\S]*\$73,200.00/);
 await page.locator('#eos-period-from').fill('2026-11-21');await page.locator('#eos-period-from').dispatchEvent('change');
 assert.match(await text('eos-cost-time-insights'),/Coring[\s\S]*90.0%[\s\S]*\$200.00/);assert.match(await text('eos-cost-time-insights'),/Chipping[\s\S]*10.0%[\s\S]*\$40.00/);
 assert.match(await text('eos-period-charge-totals'),/\$55,200.00/);
 await page.locator('#eos-period-preset').selectOption('all');await page.locator('#eos-project-filter').selectOption('',{force:true});
 await page.waitForFunction(()=>document.getElementById('eos-period-narrative').textContent.startsWith('690.0 m'));
 assert.match(await text('eos-cost-time-insights'),/Total cost per metre · partial[\s\S]*\$106.09/);assert.match(await text('eos-period-charge-totals'),/Partial total/);
 await page.locator('#eos-period-rig').selectOption('Rig 2');assert.match(await text('eos-cost-time-insights'),/Charges not yet priced · 90 m/);assert.doesNotMatch(await text('eos-cost-time-insights'),/\$0.00 ÷/);
 await page.locator('#eos-period-rig').selectOption('Rig 1');assert.doesNotMatch(await text('eos-period-charge-totals'),/Partial total/);
 await page.locator('#eos-period-include-nonchargeable').check();assert.match(await text('eos-period-charge-totals'),/\$73,200.00/);
 if(process.env.CAPTURE_EOS){
  await mkdir(process.env.CAPTURE_EOS,{recursive:true});
  await page.locator('#eos-cost-time-insights').screenshot({path:process.env.CAPTURE_EOS+'/method-costs.png'});
  await page.locator('.eos-period-register').screenshot({path:process.env.CAPTURE_EOS+'/shift-totals.png'});
 }
 await page.emulateMedia({media:'print'});assert.equal(await page.locator('#eos-period-charge-totals').isVisible(),true);assert.equal(await page.locator('.eos-method-costs').isVisible(),true);
 if(process.env.CAPTURE_EOS)await page.pdf({path:process.env.CAPTURE_EOS+'/report.pdf',preferCSSPageSize:true,printBackground:true});
 await page.emulateMedia({media:'screen'});
 await page.setViewportSize({width:390,height:844});await page.evaluate(()=>closeDrawer());assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await page.locator('#drawer').evaluate(el=>Promise.all(el.getAnimations().map(animation=>animation.finished)));
 assert.equal(await page.locator('#eos-cost-time-insights').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true,'method costs must fit inside their mobile panel');
 if(process.env.CAPTURE_EOS)await page.locator('#eos-cost-time-insights').screenshot({path:process.env.CAPTURE_EOS+'/method-costs-mobile.png'});
 await page.setViewportSize({width:1440,height:1050});
 await page.locator('#eos-period-from').fill('2026-12-01');await page.locator('#eos-period-to').fill('2026-12-31');await page.locator('#eos-period-to').dispatchEvent('change');
 assert.match(await text('eos-period-charge-totals'),/0 displayed shifts/);assert.equal(await text('eos-period-register-total'),'');assert.doesNotMatch(await text('eos-cost-time-insights'),/NaN|Infinity/);
 if(real){
  await page.evaluate(()=>{activeContractor='DEPCO Drilling';eosScope={project:'',program:''};document.getElementById('eos-period-rig').value='';});
  await page.evaluate(()=>loadReportsPage());await page.locator('#eos-period-preset').selectOption('all');
  assert.equal(await page.locator('#eos-period-register tr').count(),12);
  assert.match(await text('eos-period-charge-totals'),/\$58,573.70[\s\S]*\$4,831.13[\s\S]*\$63,404.83/);
  assert.doesNotMatch(await text('eos-period-charge-totals'),/Partial/);
  assert.match(await text('eos-cost-time-insights'),/Total cost per metre[\s\S]*\$209.62[\s\S]*\$63,404.83 ÷ 302.48 m/);
  assert.match(await text('eos-cost-time-insights'),/Coring[\s\S]*\$37,011.08[\s\S]*\$881.64/);
  assert.match(await text('eos-cost-time-insights'),/Chipping[\s\S]*\$26,393.75[\s\S]*\$101.32/);
  if(process.env.CAPTURE_EOS)await page.locator('.eos-period-register').screenshot({path:process.env.CAPTURE_EOS+'/dr17-reconciled-totals.png'});
  if(process.env.CAPTURE_EOS)await page.locator('#eos-cost-time-insights').screenshot({path:process.env.CAPTURE_EOS+'/dr17-full-costs.png'});
 }
 assert.deepEqual(errors,[]);console.log('PASS whole-period cost, shared-cost allocation, compact layout, totals, filters, standby independence, print, mobile and empty data'+(real?' plus reconciled DR17 claim':''));
}catch(error){console.error('Page errors:',errors);console.error('Page state:',await page.locator('body').innerText());throw error;}finally{await browser.close();}
