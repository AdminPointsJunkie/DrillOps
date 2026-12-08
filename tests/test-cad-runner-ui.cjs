const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const repo=process.env.DRILLOPS_REPO||path.join(__dirname,'..');
const {JSDOM}=require(path.join(repo,'fieldops-maps/node_modules/jsdom'));
const base=path.join(repo,'docs/workspace'),code=fs.readFileSync(path.join(base,'cad-runner.js'),'utf8');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(fragment='#cad-runner=56789&cad-key='+'A'.repeat(43)){
 const dom=new JSDOM(fs.readFileSync(path.join(base,'panels/data-imports.html'),'utf8'),{runScripts:'outside-only',url:'https://www.drillops.com.au/data.html?view=data-imports'+fragment}),w=dom.window;
 let company={id:'argo',name:'Argo NR'},state={state:'complete',run_id:'r1',summary:{passed:2},progress:100,message:'Audit complete'},timers=[];
 const calls=[],raw='{"preserve":"\\u0061", "n":1}\r\n',bundle={audit:raw,metadata:raw,verification:raw,manifest:raw,fingerprints:{master:'a'.repeat(64)}};
 let onBundle=null,failImport=false,refreshes=0,resultRun=null;
 w.API='https://api.drillops.com.au';w.dataCompany=()=>company;w.AbortSignal.timeout=()=>undefined;w.loadMasterCollars=()=>{refreshes++;};
 w.setTimeout=(fn,delay)=>{timers.push(fn);return timers.length;};w.clearTimeout=()=>{};
 w.fetch=async(url,options={})=>{
  calls.push({url,options});
  if(url.endsWith('/status'))return {ok:true,json:async()=>state};
  if(url.endsWith('/bundle')){onBundle?.();return {ok:true,json:async()=>bundle};}
  if(url.endsWith('/history'))return {ok:true,json:async()=>[]};
  if(url==='https://api.drillops.com.au/project-registers/cad-audit')return {ok:!failImport,json:async()=>failImport?{detail:'Save failed'}:{records:2,run_id:resultRun||state.run_id,site:state.site||'Ironbark No.1'}};
  return {ok:true,json:async()=>({ok:true})};
 };
 w.eval(code);
 return {w,dom,calls,raw,setCompany:v=>company=v,setState:v=>state=v,setBundle:f=>onBundle=f,setFailure:v=>failImport=v,setResultRun:v=>resultRun=v,nextPoll:async()=>{const fn=timers.shift();assert(fn,'poll must continue after completion');await fn();},refreshes:()=>refreshes};
}
(async()=>{
 const f=fixture();assert.equal(f.w.document.querySelectorAll('#cad-checklist .done').length,0);await f.w.loadDataImports();
 assert.equal(f.w.location.hash,'','connection secret must leave address bar');
 const local=f.calls.filter(c=>c.url.startsWith('http://127.0.0.1'));
 assert(local.length>=3);for(const c of local){assert.equal(c.options.headers.Authorization,'Bearer '+'A'.repeat(43));assert.equal(c.options.credentials,'omit');assert.equal(c.options.redirect,'error');assert.equal(c.options.referrerPolicy,'no-referrer');}
 let imports=f.calls.filter(c=>c.url==='https://api.drillops.com.au/project-registers/cad-audit');assert.equal(imports.length,1);assert(!imports[0].options.headers?.Authorization);assert.equal(imports[0].options.body.get('project_id'),null);
 const file=imports[0].options.body.get('audit'),reader=new f.w.FileReader();const text=new Promise(resolve=>{reader.onload=()=>resolve(reader.result);reader.readAsText(file);});assert.equal(await text,f.raw,'preserve raw JSON bytes');assert.equal(f.refreshes(),1);
 await f.nextPoll();assert.equal(f.calls.filter(c=>c.url==='https://api.drillops.com.au/project-registers/cad-audit').length,1,'one sync per completed run');
 f.setState({state:'complete',run_id:'r2',progress:100,site:'Carborough Downs',profile:'carborough',summary:{collar:{total:3,passed:2,exceptions:1,review:0}}});await f.nextPoll();assert.equal(f.refreshes(),2,'a later native run should also sync');
 assert.match(f.w.document.getElementById('cad-site').textContent,/Carborough Downs/);assert.match(f.w.document.getElementById('cad-message').textContent,/Carborough Downs/);assert.match(f.w.document.getElementById('cad-summary').textContent,/2 \/ 3/);
 assert.equal(f.w.document.querySelectorAll('#cad-checklist li').length,18);assert.equal(f.w.document.querySelectorAll('#cad-checklist .done').length,7,'complete collar run ticks its checks even with an exception; empty gas checks are not performed');
 assert.equal(f.w.document.querySelectorAll('#cad-checklist [aria-label$="Not checked"]').length,6,'legacy runs never claim to have checked tails');
 assert.match(f.w.document.getElementById('cad-checklist').textContent,/Weighted-average gas available/);assert.equal(f.w.document.querySelectorAll('#cad-checklist [aria-label$="No applicable records"]').length,5);
 f.setState({state:'running',run_id:'r3'});await f.nextPoll();assert.equal(f.w.document.querySelectorAll('#cad-checklist .done').length,0,'new run must clear previous completion ticks');
 f.setState({state:'idle'});await f.nextPoll();f.w.document.getElementById('cad-run').click();await tick();await tick();
 const run=f.calls.find(c=>c.url.endsWith('/run'));assert.equal(run.options.headers['Content-Type'],'application/json');assert.equal(run.options.body,'{}');
 f.setCompany({id:'another',name:'Other'});await f.nextPoll();assert.match(f.w.document.getElementById('cad-message').textContent,/company changed/);assert.equal(f.refreshes(),2);f.dom.window.close();
 const switched=fixture();switched.setBundle(()=>switched.setCompany({id:'another',name:'Other'}));await switched.w.loadDataImports();assert(!switched.calls.some(c=>c.url==='https://api.drillops.com.au/project-registers/cad-audit'));assert.match(switched.w.document.getElementById('cad-message').textContent,/company changed/);switched.dom.window.close();
 const failure=fixture();failure.setFailure(true);await failure.w.loadDataImports();assert.equal(failure.refreshes(),0);assert(failure.calls.some(c=>c.url.endsWith('/sync-result')&&JSON.parse(c.options.body).ok===false));failure.setFailure(false);failure.w.document.getElementById('cad-sync').click();await tick();await tick();assert.equal(failure.refreshes(),1);failure.dom.window.close();
 const receipt=fixture();receipt.setResultRun('older-run');await receipt.w.loadDataImports();assert.equal(receipt.w.document.getElementById('cad-state').textContent,'Audit complete','a receipt for an earlier bundle cannot mark the current run synced');assert.equal(JSON.parse(receipt.calls.find(c=>c.url.endsWith('/sync-result')).options.body).run_id,'older-run');receipt.setResultRun(null);await receipt.nextPoll();assert.equal(receipt.refreshes(),2,'new current run remains available to sync');receipt.setCompany({id:'other',name:'Other'});receipt.w.document.getElementById('cad-connect').click();await tick();await tick();assert.equal(receipt.refreshes(),3,'receipt is scoped to the original company');receipt.dom.window.close();
 const tails=fixture();tails.setState({state:'complete',run_id:'tails',profile:'ironbark',summary:{tails:{supported:true,total:70,passed:62,exceptions:6,review:2,workbook_errors:1}}});await tails.w.loadDataImports();
 assert.equal(tails.w.document.querySelectorAll('#cad-checklist .done').length,8);assert.match(tails.w.document.getElementById('cad-summary').textContent,/62 \/ 70/);assert.match(tails.w.document.getElementById('cad-summary').textContent,/1 workbook errors/);
 tails.setState({state:'complete',run_id:'cd',profile:'carborough',summary:{tails:{supported:false,total:0}}});await tails.nextPoll();assert.equal(tails.w.document.querySelectorAll('#cad-checklist [aria-label$="Not configured"]').length,6);assert.match(tails.w.document.getElementById('cad-summary').textContent,/Not configured/);assert.doesNotMatch(tails.w.document.getElementById('cad-summary').textContent,/0%/);tails.dom.window.close();
 for(const fragment of ['', '#cad-runner=8000&cad-key='+'A'.repeat(43),'#cad-runner=56789&cad-key=short']){const absent=fixture(fragment);await absent.w.loadDataImports();assert(absent.w.document.getElementById('cad-run').disabled);assert(!absent.calls.some(c=>c.url.startsWith('http://')));absent.dom.window.close();}
 console.log('CAD runner UI passed: nonce-only loopback requests, raw evidence, tenant switch, continuous sync, errors/retry and invalid connection rejection.');
})().catch(e=>{console.error(e);process.exitCode=1;});
