import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const html=fs.readFileSync(new URL('../docs/report.html',import.meta.url),'utf8');
const source=html.slice(html.indexOf('async function saveReportActivityEdit('),html.indexOf('function mccAllocationPercent('));
for(const col of ['code','total_time'])test(col+' edit refreshes returned charge and totals using one save',async()=>{
 const row={id:12,line_cost:1000},calls=[],renders=[];
 const tr={dataset:{id:'12'},classList:{add(){},remove(){}}};
 const cell={dataset:{col},textContent:col==='code'?'STANDBY':'03:30',closest:()=>tr};
 const c={API:'api',reportRows:[row],reportConsumables:[],reportCrew:[],activityRowPatch:(key,value)=>({[key]:value}),
 fetch:async(url,options)=>{calls.push({url,body:JSON.parse(options.body)});return {ok:true,json:async()=>({...row,[col]:cell.textContent,unit_rate:600,quantity:3.5,line_cost:2100})};},
 updateCachedActivity:(id,updates)=>Object.assign(row,updates),broadcastActivityUpdate(){},renderReport:()=>renders.push(row.line_cost),alert:message=>assert.fail(message)};
 vm.createContext(c);vm.runInContext(source,c);await c.saveReportActivityEdit(cell);
 assert.equal(calls.length,1);assert.equal(calls[0].body[col],cell.textContent);assert.equal(row.line_cost,2100);assert.deepEqual(renders,[2100]);
});
