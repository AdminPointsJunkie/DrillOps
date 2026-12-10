const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const {JSDOM}=require('../fieldops-maps/node_modules/jsdom');
const repo=path.join(__dirname,'..'),base=path.join(repo,'docs/workspace');
const fixtureRun=spawnSync('python',['-c',`import sys,json;sys.path.insert(0,'backend');from qaqc_site_audit import site_report
r=[dict(kind='samples',hole_id='CORE-TESTED',year='2026',fields={'Geotech Report Received date UCS (Uniaxial) & SLAKE':'03/11/2026'},metrics={'batches':[{'category':'Geotech','status':'Dispatched','sent_on':'02/11/2026'}]})]
h=[dict(source_project='X',borehole=name,version='1',fields={'BoreholeType':kind}) for name,kind in [('CORE-TESTED','PC'),('CORE-MISSING','FC'),('CHIP-ONLY','OC')]]
for header,status in zip(h,['A','R','Custom <img src=x>']): header['fields']['DataStatus']=status
data=site_report(h,[{**h[0],'sheet':'Point Loads','source_row':1,'fields':{}}],r,{'kind':'site','name':'Test <img src=x>','filename':'Test site'})
data.update(eos_check={'count':0,'holes_checked':3,'findings':[],'note':'test'},alignment={'count':0,'missing_sources':['test.xlsx'],'findings':[],'note':'test'})
print(json.dumps(data))`],{cwd:repo,encoding:'utf8'});
if(fixtureRun.status!==0)throw Error(fixtureRun.stderr);
const fixture=process.env.QAQC_FIXTURE?JSON.parse(fs.readFileSync(process.env.QAQC_FIXTURE,"utf8")):JSON.parse(fixtureRun.stdout),dom=new JSDOM(fs.readFileSync(path.join(base,'panels/qaqc-dashboard.html'),'utf8'),{runScripts:'outside-only',url:'https://www.drillops.com.au/project.html?view=qaqc-dashboard'}),w=dom.window;
w.API='https://api.example';w.triggerPageLoad=()=>{};let printed=0,empty=false,fail=false,exportDue=true;const requests=[];w.print=()=>{printed++;};
w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};
w.fetch=async url=>{requests.push(url);if(fail)return{ok:false,status:500,json:async()=>({detail:'Unavailable'})};if(url.includes('export-status'))return{ok:true,json:async()=>({libraries:[{site:fixture.source.name,can_download:true,due:exportDue}]})};if(url.includes('dashboard-sources'))return{ok:true,json:async()=>empty?[]:[{value:'library:4',label:'Test site'}]};const p=new URL(url).searchParams;return{ok:true,json:async()=>({...fixture,mode:p.get('mode'),category:p.get('category'),start:p.get('start'),end:p.get('end')})};};
w.eval(fs.readFileSync(path.join(base,'report-design.js'),'utf8'));w.eval(fs.readFileSync(path.join(base,'qaqc-dashboard.js'),'utf8'));
const el=id=>w.document.getElementById('qd-'+id),tick=()=>new Promise(r=>setTimeout(r,25)),lastReport=()=>requests.filter(r=>r.includes('dashboard?')).at(-1);
const pageCount=fixture.metrics.some(m=>m.page===4)||(fixture.trackers&&(fixture.trackers.workflow.length||fixture.trackers.reconciliation.some(g=>g.count)))?4:3;
(async()=>{
 await w.loadQaqcDashboard();assert.match(lastReport(),/exclude_historical=true/);el('exclude-historical').checked=false;el('exclude-historical').dispatchEvent(new w.Event('change'));await tick();assert.match(lastReport(),/exclude_historical=false/);assert.equal(el('report').querySelectorAll('.qd-document').length,pageCount);assert.equal(el('report').querySelectorAll('.qd-ring').length,fixture.metrics.filter(m=>!m.unavailable).length);assert.equal(el('report').querySelectorAll('img').length,0);
 assert.equal(el('checks'),null);assert.equal(el('evidence'),null);assert.equal(el('report').querySelectorAll('.qd-definition,.qd-report-notes').length,0);assert.doesNotMatch(el('report').textContent,/EOS cross-check|Spreadsheet alignment/);
 const corrected=fixture.metrics.find(m=>m.id==='borehole-corrected');assert(corrected);
 const correctionButton=el('report').querySelector('[data-metric="borehole-corrected"]');assert.equal(correctionButton.textContent,'Borehole corrected');
 assert.match(correctionButton.closest('.qd-metric').textContent,/corrected \(a \/ f\)/i);correctionButton.click();
 assert.equal(el('detail-rows').querySelectorAll('a').length,corrected.holes.filter(h=>h.state!=='complete').length);
 assert.equal(el('detail-rows').querySelectorAll('img').length,0);
 el('detail-all').checked=true;el('detail-all').dispatchEvent(new w.Event('change'));
 assert.equal(el('detail-rows').querySelectorAll('a').length,corrected.holes.length);el('detail-close').click();
 assert.equal(el('export-reminder').hidden,false);assert.match(el('export-reminder-text').textContent,/Weekly 1Point export due/);assert.equal(el('export-reminder').querySelectorAll('img').length,0);assert.equal(new URL(el('export-link').href).searchParams.get('site'),fixture.source.name);
 exportDue=false;await w.loadQaqcDashboard();assert.equal(el('export-reminder').hidden,true,'recent export suppresses weekly reminder');exportDue=true;
 assert.match(lastReport(),/category=without-sis/);el('category').value='Exploration';el('category').dispatchEvent(new w.Event('change'));await tick();assert.match(lastReport(),/category=Exploration/);
 const tracker=fixture.metrics.find(m=>m.holes?.length);if(tracker){el('report').querySelector('[data-metric="'+tracker.id+'"]').click();assert(el('detail').open);assert.equal(el('detail-rows').querySelectorAll('a').length,tracker.holes.filter(h=>h.state!=='complete').length);el('detail-all').checked=true;el('detail-all').dispatchEvent(new w.Event('change'));assert.equal(el('detail-rows').querySelectorAll('a').length,tracker.holes.length);const link=new URL(el('detail-rows').querySelector('a').href);assert.equal(link.searchParams.get('site'),fixture.source.name);assert.equal(link.searchParams.get('hole'),tracker.holes[0].hole);el('detail-close').click();assert(!el('detail').open);}
 const chart=el('report').querySelector('[data-chart]');if(chart){chart.click();assert(el('detail').open);assert(el('detail-rows').querySelectorAll('a').length>0);assert(el('detail-filter').hidden);el('detail-close').click();}
 assert.equal(el('print').disabled,false);el('print').click();assert.equal(printed,1);assert.equal(w.document.querySelectorAll('#qd-print-document .qd-document').length,pageCount);w.dispatchEvent(new w.Event('afterprint'));assert(!w.document.body.classList.contains('qd-printing'));
 el('mode').value='period';el('mode').dispatchEvent(new w.Event('change'));assert.equal(el('print').disabled,true);el('from').value='2026-11-01';el('to').value='2026-12-03';el('form').dispatchEvent(new w.Event('submit',{cancelable:true}));await tick();assert.match(lastReport(),/start=2026-11-01/);assert.equal(el('report').querySelectorAll('.do-report-meta strong').length,pageCount);
 el('from').value='2026-12-04';el('form').dispatchEvent(new w.Event('submit',{cancelable:true}));await tick();assert.match(el('message').textContent,/From on or before/);assert.equal(el('report').hidden,true);
 el('mode').value='latest';el('mode').dispatchEvent(new w.Event('change'));await w.loadQaqcDashboard();
 if(process.env.QAQC_PREVIEW_DIR){el('category').value=fixture.category||'';await w.loadQaqcDashboard();}
 if(process.env.QAQC_PREVIEW_DIR){const dir=process.env.QAQC_PREVIEW_DIR;fs.mkdirSync(dir,{recursive:true});const css=fs.readFileSync(path.join(base,'qaqc-dashboard.css'),'utf8');fs.writeFileSync(path.join(dir,'index.html'),'<!doctype html><html><head><meta charset="utf-8"><style>body{margin:24px;font:14px Arial;background:#f4f7f4}'+css+w.DrillOpsReport.css+'</style></head><body>'+el('report').innerHTML+'</body></html>');}
 fail=true;await w.loadQaqcDashboard();assert.equal(el('report').hidden,true);assert.equal(el('print').disabled,true);assert.match(el('message').textContent,/Unavailable/);
 fail=false;empty=true;await w.loadQaqcDashboard();assert.match(el('message').textContent,/No accessible/);
 console.log('QAQC UI passed: metric rings, date requests, safe text, print pages, stale output clearing, errors and empty sources.');dom.window.close();
})().catch(e=>{console.error(e);process.exitCode=1;dom.window.close();});
