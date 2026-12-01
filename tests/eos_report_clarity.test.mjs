import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const require=createRequire(import.meta.url),p=require('../docs/workspace/eos-production-model.js'),a=require('../docs/workspace/eos-rig-availability-model.js');
const row=(extra={})=>({workspace_id:'w',contractor:'DEPCO Drilling',project:'Ironbark',program:'Exploration',hole_num:'IB1',drill_rig:'DR17',date:'2026-11-25',total_time:'1:00',...extra});

test('worked holes include unfinished and zero-metre work, without inventing completion dates',()=>{
 const rows=[row({id:1,total_metres:10}),row({id:2,hole_num:'IB2',total_metres:0}),row({id:3,hole_num:'NA'}),row({id:4,hole_num:''})];
 const confirmed=[row({notes:'User confirmed complete'})],holes=p.workedHoles([...rows,rows[0]],confirmed);
 assert.equal(holes.length,2);assert.equal(holes[0].metres,10);assert.equal(holes[0].completion.date,'');assert.equal(holes[1].completion,null);
 assert.equal(p.summarise(rows).completedHoles,0);
 for(const change of [{workspace_id:'other'},{contractor:'other'},{project:'other'},{program:'other'}])assert.equal(p.workedHoles(rows,[{...confirmed[0],...change}])[0].completion,null);
 const later=row({id:5,date:'2026-11-29',notes:'EOH'});
 assert.equal(p.workedHoles(rows,[],[...rows,later])[0].completion.date,'2026-11-29');
});

test('logger arrival, preliminary checks, underway logging and unspecified standby remain distinct',()=>{
 const logger={code:'DEPCO_A_STANDBY_LOGGER_048'};
 assert.equal(p.standby({...logger,notes:'Waiting on logger to arrive'}),'Waiting for geophysical logger');
 assert.equal(p.standby({...logger,notes:'Waiting on vert check'}),'Waiting for verticality / vent check');
 assert.equal(p.standby({...logger,notes:'Waiting for vent check before logging can commence'}),'Waiting for verticality / vent check');
 assert.equal(p.standby({...logger,notes:'Stand by logger'}),'Logger standby · reason unspecified');
 assert.equal(p.standby({code:'DEPCO_A_STANDBY_LOGGING_049',notes:'Logging through rig'}),'Geophysical logging in progress');
});

test('only the confirmed equipment-failure incident reduces availability; travel is excluded',()=>{
 const incident=row({code:'DEPCO_A_STANDBY_INCIDENTS_047',unit_rate:0,line_cost:0,notes:'Incident investigation'});
 const failure={...incident,id:2,notes:'Standby while awaiting approval.\nRig unavailable: wireline failure. Confirmed for this incident only.'};
 const travel={...failure,id:3,notes:'On-site travel\nRig unavailable: wireline failure.'};
 const s=a.summarise([incident,failure,travel,row({code:'DEPCO_A_VALIDATION_57',total_time:'0:30'})]);
 assert.equal(s.hours,2);assert.equal(s.repairs,1);assert.equal(s.availability,50);assert.equal(a.category(incident),'');assert.equal(a.excluded(travel),true);
 assert.equal(a.category({...failure,code:'DEPCO_A_CORE_HQ_HQ3_037',total_metres:21}),'');
 assert.equal(a.groupedTime(p.summarise([failure])).timeCategories['Repairs / maintenance / rig inspections'],1);
 assert.equal(failure.line_cost,0);
});

test('activity breakdown hides uncoded and free-travel categories and sums only visible hours',()=>{
 const fields={'eos-period-other-chart':{innerHTML:''},'eos-period-other-summary':{textContent:''}};
 const context=vm.createContext({document:{getElementById:id=>fields[id]},esc:v=>v,attr:v=>v});
 vm.runInContext(readFileSync(new URL('../docs/workspace/eos-production.js',import.meta.url),'utf8'),context);
 context.fixture={otherHours:14,otherActivities:[{label:'Uncoded activity',hours:10.5},{label:'Validation 57',hours:2.5},{label:'Tripping rods',hours:1}]};
 vm.runInContext("renderEosOtherActivities('eos-period',fixture)",context);
 assert.doesNotMatch(fields['eos-period-other-chart'].innerHTML,/Uncoded|Validation/);assert.match(fields['eos-period-other-chart'].innerHTML,/Tripping rods/);assert.equal(fields['eos-period-other-summary'].textContent,'1.0 h · displayed activities');
 assert.equal(context.fixture.otherHours,14);
});
