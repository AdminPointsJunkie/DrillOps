const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const repo=process.env.DRILLOPS_REPO||path.join(__dirname,'..');
const {JSDOM}=require(path.join(repo,'fieldops-maps/node_modules/jsdom'));
const base=path.join(repo,'docs/workspace'),code=fs.readFileSync(path.join(base,'onepoint-reconciliation.js'),'utf8');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(){
 const dom=new JSDOM(fs.readFileSync(path.join(base,'panels/data-imports.html'),'utf8'),{runScripts:'outside-only',url:'https://www.drillops.com.au/data.html?view=data-imports'}),w=dom.window;
 let company='argo',fail=false,onExport=null,clicks=0;
 const calls=[],data={generated_at:'2026-12-08T08:00:00+10:00',totals:{changed_cells:2,changed_holes:1,collar_conflicts:1,missing_headers:1,new_samples:1},
 libraries:[{site:'Ironbark No.1',filename:'1Point.xlsx',imported_at:'2026-12-01T00:00:00Z',can_download:true,last_export_prepared_at:'2026-12-01T00:00:00Z',next_export_due_at:'2026-12-08T00:00:00Z',review_reasons:[{message:'1 missing header'}]},{site:'Carborough Downs',filename:'CD.xlsx',can_download:false}],
 issues:{changed_cells:[{site:'Ironbark No.1',borehole:'IB606CR',version:'1',sheet:'Borehole Header',source_row:2,column:'Comment',imported_value:'<script>bad</script>',current_value:'new'}],missing_headers:[{site:'Ironbark No.1',borehole:'IB606C',status:'Drilled',reason:'Missing'}]},truncated:{changed_cells:true}};
 w.API='https://api.drillops.com.au';w.dataCompany=()=>({id:company});w.AbortSignal.timeout=()=>undefined;w.URL.createObjectURL=()=> 'blob:test';w.URL.revokeObjectURL=()=>{};w.HTMLAnchorElement.prototype.click=()=>{clicks++;};
 w.fetch=async(url,options)=>{calls.push({url,options});if(url.includes('/export-workbook')){onExport?.();return {ok:!fail,json:async()=>({detail:'Export failed'}),headers:{get:()=>"attachment; filename*=UTF-8''IB%20export.xlsx"},blob:async()=>new w.Blob(['xlsx'])};}return {ok:!fail,json:async()=>fail?{detail:'Access denied'}:data};};
 w.eval(code);return {w,dom,calls,data,clicks:()=>clicks,setCompany:v=>company=v,setFailure:v=>fail=v,onExport:f=>onExport=f};
}
(async()=>{
 const f=fixture();await f.w.loadDataImports();assert.equal(f.calls.length,1,'loading only reconciles; never exports automatically');
 assert.match(f.w.document.getElementById('op-counts').textContent,/Expected headers missing/);assert.equal(f.w.document.querySelectorAll('#op-findings script').length,0);assert.match(f.w.document.getElementById('op-findings').textContent,/<script>bad<\/script>/);assert.match(f.w.document.getElementById('op-findings').textContent,/IB606CR/);assert.match(f.w.document.getElementById('op-findings').textContent,/first 1 shown/);
 const buttons=f.w.document.querySelectorAll('[data-op-export]');assert.equal(buttons[1].disabled,true);buttons[0].click();await tick();await tick();
 assert.equal(f.clicks(),1);assert(f.calls.some(c=>c.url.endsWith('/export-workbook?site=Ironbark+No.1')));assert.equal(f.calls.filter(c=>c.url.includes('/reconciliation?')).length,2,'refresh prepared export receipt after download');
 f.setFailure(true);await f.w.loadDataImports();assert.match(f.w.document.getElementById('op-status').textContent,/Access denied/);assert.equal(f.w.document.querySelectorAll('[data-op-export]').length,0,'failed fetch must clear stale export controls');f.dom.window.close();
 const switched=fixture();await switched.w.loadDataImports();switched.onExport(()=>switched.setCompany('other'));switched.w.document.querySelector('[data-op-export]').click();await tick();await tick();assert.equal(switched.clicks(),0,'company switch prevents stale download');switched.dom.window.close();
 console.log('1Point reconciliation UI passed: scoped review, source escaping, exact-site export, receipt refresh, failures and company changes.');
})().catch(e=>{console.error(e);process.exitCode=1;});
