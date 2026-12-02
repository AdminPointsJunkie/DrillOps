const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require(process.env.DRILLOPS_JSDOM_PATH||'../fieldops-maps/node_modules/jsdom');
const base=path.join(__dirname,'../docs/workspace');
const dom=new JSDOM(fs.readFileSync(path.join(base,'panels/borehole-qaqc.html'),'utf8'),{runScripts:'outside-only',url:'https://www.drillops.com.au/project.html'});
const w=dom.window;w.API='https://api.drillops.com.au';w.activeProjectName='Preview campaign';w.activeProgram='Exploration';let pid=3,noData=false,printed=0;
w.activeWorkspaceProject=()=>({id:pid,year:2026});w.triggerPageLoad=()=>{};w.print=()=>{printed++;};
w.URL.createObjectURL=()=> 'blob:test';w.URL.revokeObjectURL=()=>{};w.HTMLAnchorElement.prototype.click=function(){};
const findings=Array.from({length:105},(_,i)=>({id:String(i),rule:'reversed_interval',severity:i%2?'Review':'Error',title:'Reversed depth interval',source_project:'CDOWNS',borehole:'CD'+String(i+1).padStart(4,'0'),version:'1',sheet:'Lithology',source_row:i+2,related_row:null,evidence:{FromDepth:20,ToDepth:10,Comment:'<img src=x onerror=alert(1)>'},action:'Confirm the source log before correcting the depth values.'}));
const fixture={status:'complete',source:{import_id:'00000000-0000-4000-a000-000000000001',filename:'Preview-workbook.xlsx',sha256:'preview-sha256',project_id:3},campaign:{name:'Preview campaign',program:'Exploration',year:2026},ruleset_version:'1.0',generated_at:'2026-12-02T03:00:00Z',summary:{borehole_versions:105,source_rows:210,errors:53,reviews:52,findings:105,affected_boreholes:105},coverage:[{sheet:'Lithology',supplied:true,source_rows:105,borehole_versions:105}],checks:[{rule:'reversed_interval',title:'Reversed depth interval',severity:'Error',evaluations:105,findings:105}],limitations:['Synthetic preview only. Automated data-integrity checks are not geological sign-off.']};
const requests=[];
w.fetch=async url=>{requests.push(url);const u=new URL(url),params=u.searchParams;
 if(u.pathname.endsWith('/libraries'))return {ok:true,json:async()=>[{project_id:pid||3,name:'Carborough Downs',program:'Exploration',year:2026,filename:'Preview-workbook.xlsx'}]};
 if(u.pathname.endsWith('/export'))return {ok:true,blob:async()=>new w.Blob(['test'])};
 if(noData)return {ok:true,json:async()=>({status:'no_data',message:'No published borehole library.'})};
 const filter=Object.fromEntries(['severity','rule','sheet','search'].map(k=>[k,params.get(k)||'']));
 const matching=findings.filter(f=>(!filter.severity||f.severity===filter.severity)&&(!filter.search||f.borehole.includes(filter.search)));
 const offset=Number(params.get('offset')||0),limit=Number(params.get('limit')||100);
 return {ok:true,json:async()=>({...fixture,filters:filter,findings:matching.slice(offset,offset+limit),total:matching.length,filtered_boreholes:matching.length})};
};
w.eval(fs.readFileSync(path.join(base,'borehole-qaqc.js'),'utf8'));
const el=id=>w.document.getElementById('bq-'+id),wait=()=>new Promise(r=>setTimeout(r,20));
(async()=>{
 pid=0;await w.loadBoreholeQaqc();assert.equal(el('library').value,'3');assert.match(requests.at(-1),/project_id=3/);assert.equal(el('rows').children.length,100);pid=3;
 await w.loadBoreholeQaqc();assert.equal(el('rows').children.length,100);
 assert.equal(el('rows').querySelectorAll('img').length,0);
 await el('next').onclick();await wait();assert.equal(el('rows').children.length,5);
 await el('print').onclick();assert.equal(printed,1);
 assert.equal(w.document.querySelectorAll('#bq-print-document .bq-print-findings tbody tr').length,105);
 assert.match(w.document.getElementById('bq-print-document').textContent,/preview-sha256/);
 w.dispatchEvent(new w.Event('afterprint'));
 el('severity').value='Error';el('severity').dispatchEvent(new w.Event('change'));await wait();
 assert.equal(el('rows').children.length,53);assert.match(el('page').textContent,/1–53/);
 await el('export').onclick();assert.match(requests.at(-1),/severity=Error/);assert.match(requests.at(-1),/import_id=/);
 assert.equal(new URL(requests.at(-1)).searchParams.has('offset'),false);
 // A click must visibly enter the running state, then show a recoverable error.
 const normalFetch=w.fetch;let fail;
 w.fetch=()=>new Promise((resolve,reject)=>{fail=reject;});
 const pending=el('run').onclick();assert.equal(el('run').textContent,'Running QA/QC…');assert.equal(el('run').disabled,true);assert.match(el('message').textContent,/Checking/);
 const abort=new Error('aborted');abort.name='AbortError';fail(abort);await pending;
 assert.match(el('message').textContent,/timed out/);assert.equal(el('run').disabled,false);
 w.fetch=normalFetch;await el('run').onclick();assert.equal(el('report').hidden,false);
 // Optional local fixture output is for visual QA only, not production data.
 if(process.env.QAQC_PREVIEW_DIR){
  const dir=process.env.QAQC_PREVIEW_DIR;fs.mkdirSync(dir,{recursive:true});
  for(const file of ['tracking.css','borehole-qaqc.css'])fs.copyFileSync(path.join(base,file),path.join(dir,file));
  const style='<link rel="stylesheet" href="tracking.css"><link rel="stylesheet" href="borehole-qaqc.css"><style>body{font:14px Arial,sans-serif;padding:28px;background:#f5f7f5;color:#173b36}button{padding:10px 14px;border:1px solid #b5c8be;border-radius:5px;background:white;color:#173b36;cursor:pointer}.btn-primary{background:#275f4b;color:white}a{color:#275f4b}p{line-height:1.5}</style>';
  fs.writeFileSync(path.join(dir,'index.html'),'<!doctype html><html><head><meta charset="utf-8"><title>QA/QC visual test</title>'+style+'</head><body><p>VISUAL TEST — SYNTHETIC RECORDS</p>'+w.document.getElementById('page-borehole-qaqc').outerHTML+'</body></html>');
  fs.writeFileSync(path.join(dir,'print.html'),'<!doctype html><html><head><meta charset="utf-8"><title>QA/QC print layout test</title>'+style+'</head><body>'+w.document.getElementById('bq-print-document').innerHTML+'</body></html>');
 }
 pid=4;noData=true;await w.loadBoreholeQaqc();assert.equal(el('report').hidden,true);assert.equal(el('print').disabled,true);assert.equal(el('export').disabled,true);assert.match(el('message').textContent,/No published/);
 assert.match(requests.at(-1),/project_id=4/);assert.doesNotMatch(requests.at(-1),/import_id=/);
 console.log('QA/QC UI passed: filters, pagination, complete filtered printing, safe source rendering, snapshot-pinned CSV, campaign change and empty state.');
 dom.window.close();
})().catch(error=>{console.error(error);process.exitCode=1;dom.window.close();});
