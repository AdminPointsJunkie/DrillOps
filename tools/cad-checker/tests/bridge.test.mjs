import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {startBridge} from '../bridge.mjs';

async function bridge(t, options = {}, config = {}) {
  const b = await startBridge(config, {historyLoader: async()=>[], ...options});
  t.after(() => new Promise(resolve => { b.server.closeAllConnections(); b.server.close(resolve); }));
  b.request = (route, opts = {}) => new Promise((resolve, reject) => {
    const body = opts.raw ?? (opts.body ? JSON.stringify(opts.body) : undefined);
    const req = http.request({hostname:'127.0.0.1',port:b.port,path:route,method:opts.method||'GET',headers:{Authorization:`Bearer ${b.key}`,...(body ? {'Content-Type':'application/json'}:{}),...opts.headers}}, res => {
      let data=''; res.on('data', chunk=>data+=chunk); res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,data:data?JSON.parse(data):null}));
    });
    req.on('error',reject); if(body)req.write(body);req.end();
  }); return b;
}
test('requires secret, exact Host, exact origin and fixed route/method', async t => {
  const b=await bridge(t);
  assert.equal((await b.request('/status')).status,200);
  assert.equal((await b.request('/status',{headers:{Authorization:'Bearer wrong'}})).status,401);
  assert.equal((await b.request('/status',{headers:{Authorization:b.key}})).status,401);
  assert.equal((await b.request('/status',{headers:{Host:`localhost:${b.port}`}})).status,403);
  assert.equal((await b.request('/status',{headers:{Origin:'https://evil.example'}})).status,403);
  assert.equal((await b.request('/status',{headers:{Origin:'null'}})).status,403);
  assert.equal((await b.request('/file?path=C:\\secret')).status,404);
  assert.equal((await b.request('/status',{method:'POST',body:{}})).status,405);
  const ok=await b.request('/status',{headers:{Origin:'https://www.drillops.com.au'}});
  assert.equal(ok.headers['access-control-allow-origin'],'https://www.drillops.com.au');
});
test('only exact website origins receive private-network preflight permission',async t=>{
  const b=await bridge(t);
  const request={method:'OPTIONS',headers:{Origin:'https://drillops.com.au','Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'authorization,content-type'}};
  const ok=await b.request('/run',request); assert.equal(ok.status,204);assert.equal(ok.headers['access-control-allow-private-network'],'true');
  assert.equal((await b.request('/run',{...request,headers:{...request.headers,Origin:'https://drillops.com.au.evil.example'}})).status,403);
  assert.equal((await b.request('/run',{...request,headers:{...request.headers,'Access-Control-Request-Headers':'x-arbitrary-command'}})).status,403);
});
test('rejects setting injection, bad JSON, large bodies, unready bundle',async t=>{
  const b=await bridge(t);
  assert.equal((await b.request('/run',{method:'POST',body:{sourceRoot:'C:\\other'}})).status,400);
  assert.equal((await b.request('/run',{method:'POST',raw:'{'})).status,400);
  assert.equal((await b.request('/run',{method:'POST',raw:' '.repeat(2049)})).status,413);
  assert.equal((await b.request('/bundle')).status,409);
});
test('one run at a time, raw bundle and sync outcome flow',async t=>{
  let complete; const b=await bridge(t,{runner:()=>new Promise(resolve=>complete=resolve),bundleReader:async()=>({audit:'{\n "raw":true\n}',metadata:'{}',verification:'{}',manifest:'{}',fingerprints:{master:'ABC'}})});
  assert.equal((await b.request('/run',{method:'POST',body:{}})).status,202);
  assert.equal((await b.request('/run',{method:'POST',body:{}})).status,409);
  complete({runId:'fixture',runPath:'local',summary:{},message:'Complete'});
  await new Promise(resolve=>setImmediate(resolve));
  const bundle=await b.request('/bundle');assert.equal(bundle.data.audit,'{\n "raw":true\n}');
  assert.equal((await b.request('/sync-result',{method:'POST',body:{ok:true,message:'Imported 3 checks'}})).status,200);
  const status=await b.request('/status');assert.equal(status.data.sync.ok,true);assert.equal(status.data.run_id,'fixture');
});
test('expired sessions reject valid old keys',async t=>{
  const b=await bridge(t,{sessionTimeoutMs:1});await new Promise(resolve=>setTimeout(resolve,8));
  assert.equal((await b.request('/status')).status,410);
});

test('sync result is bound to the current completed run and rejects stale receipts',async t=>{
  let sequence=0;
  const b=await bridge(t,{runner:async()=>({runId:`fixture_${++sequence}`,runPath:'local',summary:{},message:'Complete'})});
  await b.request('/run',{method:'POST',body:{}});await new Promise(resolve=>setImmediate(resolve));
  assert.equal((await b.request('/sync-result',{method:'POST',body:{run_id:'fixture_1',ok:true,message:'First imported'}})).status,200);
  await b.request('/run',{method:'POST',body:{}});await new Promise(resolve=>setImmediate(resolve));
  assert.equal((await b.request('/sync-result',{method:'POST',body:{run_id:'fixture_1',ok:true,message:'Late first receipt'}})).status,409);
  assert.equal((await b.request('/status')).data.sync.ok,false);
  for(const run_id of [null,[],{},'', 'a'.repeat(81)])assert.equal((await b.request('/sync-result',{method:'POST',body:{run_id,ok:true,message:'Invalid'}})).status,400);
  assert.equal((await b.request('/sync-result',{method:'POST',body:{run_id:'fixture_2',ok:true,message:'Current imported'}})).status,200);
  const status=(await b.request('/status')).data;assert.equal(status.sync.ok,true);assert.equal(status.sync.run_id,'fixture_2');assert.equal(status.sync.message,'Current imported');
});

test('desktop profile is visible and cannot be changed through a browser request',async t=>{
  const b=await bridge(t,{}, {profile:'carborough'});
  const status=await b.request('/status');assert.equal(status.data.profile,'carborough');assert.equal(status.data.site,'Carborough Downs');
  assert.doesNotMatch(status.data.message,/coal seam/);
  assert.equal((await b.request('/run',{method:'POST',body:{profile:'ironbark'}})).status,400);
});
