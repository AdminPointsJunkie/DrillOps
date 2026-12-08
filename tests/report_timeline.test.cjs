const {test}=require('node:test');
const assert=require('node:assert/strict');
const model=require('../docs/report-model.js');
const csv='Details\nplod,workshift,notes\nR1,Day,"A note, with a comma"\n\nDrilling Intervals\nhole_name,depth_from,depth_to,duration_hours,type,order\nH1,0,3,0.5,HQ3 Coring,0\n\nTime Breakdown\nid,hole_name,category,duration_hours,notes,order\n12,H1,Flush,0.25,Flush hole,0\n10,H1,Travel,0.75,Travel to site,0\n11,H1,Safety,0.25,Safety meeting,0\n';
const rows=[{id:1,hole_num:'H1',metres_from:0,metres_to:3,total_metres:3,total_time:'0:30',code:'Drill_Core',line_cost:570},{id:2,hole_num:'H1',notes:'Flush hole',total_time:'0:15',line_cost:100},{id:3,hole_num:'H1',notes:'Travel to site',total_time:'0:45',line_cost:150},{id:4,hole_num:'H1',notes:'Safety meeting',total_time:'0:15',line_cost:0}];
test('zero-order CorePlan export restores displayed sequence and calculated clocks without changing stored rows',()=>{
 const before=JSON.stringify(rows),out=model.present(rows,csv);
 assert.deepEqual(out.rows.map(r=>r.id),[3,4,2,1]);
 assert.deepEqual(out.rows.map(r=>[r.time_from,r.time_to]),[['06:00','06:45'],['06:45','07:00'],['07:00','07:15'],['07:15','07:45']]);
 assert.ok(out.rows.every(r=>r._timeCalculated));assert.equal(JSON.stringify(rows),before);
 assert.equal(out.details.notes,'A note, with a comma');assert.equal(out.rows.reduce((n,r)=>n+r.line_cost,0),820);
});
test('recorded clocks are retained; day starts before 06:00 and overnight shifts sort correctly',()=>{
 const out=model.present([{id:2,shift:'Day',time_from:'06:00',time_to:'07:00'},{id:1,shift:'Day',time_from:'05:30',time_to:'06:00'}],'');
 assert.deepEqual(out.rows.map(r=>r.id),[1,2]);assert.ok(!out.calculated);
 const night=model.present([{id:2,shift:'Night',time_from:'00:30',time_to:'01:00'},{id:1,shift:'Night',time_from:'23:00',time_to:'00:30'}],'');
 assert.deepEqual(night.rows.map(r=>r.id),[1,2]);assert.equal(night.rows[0]._timelineEnd,1470);
 const saved=model.present(rows.map(r=>({...r,...(r.id===3?{time_from:'05:15',time_to:'06:00'}:{})})),csv);
 assert.equal(saved.rows[0].time_from,'05:15');assert.ok(!saved.rows[0]._timeCalculated);
});
test('unknown/ambiguous rows receive no invented clocks; explicit global sequence wins',()=>{
 const unknown=model.present([{...rows[2],notes:'Edited unknown note'}],csv);assert.equal(unknown.rows[0].time_from,undefined);
 const ambiguous=model.present(rows,csv.replace(/,0\n/g,',\n'));assert.ok(ambiguous.rows.every(r=>!r.time_from));
 const sequenced=csv.replace('HQ3 Coring,0','HQ3 Coring,2').replace('Flush hole,0','Flush hole,3').replace('Travel to site,0','Travel to site,0').replace('Safety meeting,0','Safety meeting,1');
 assert.deepEqual(model.present(rows,sequenced).rows.map(r=>r.id),[3,4,1,2]);
});
test('report log uses actual import, approval and lock records in reverse date order',()=>{
 const events=model.logEvents([{created_at:'2026-11-16T01:00:00Z'}],{log:[{status:'approved',by:'Client',at:'2026-11-18T01:00:00Z'}]},{locked:true,updated_at:'2026-11-18T01:01:00'});
 assert.deepEqual(events.map(e=>e.status),['locked','approved','imported']);
 assert.ok(events.every(e=>e.origin==='DrillOps'));assert.ok(events.every(e=>!e.action.includes('Submitted')));
});
