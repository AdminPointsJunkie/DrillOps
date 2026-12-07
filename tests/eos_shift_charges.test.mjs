import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),m=require('../docs/workspace/eos-shift-charges.js');
const production=require('../docs/workspace/eos-production-model.js');
const row=(x={})=>({contractor:'Mitchells Drilling',project:'Alpha',program:'Exploration',date:'2026-10-01',source_file:'plod.pdf',drill_rig:'Rig 1',shift:'Day',hole_num:'A1',...x});
test('shift charges include each activity and uniquely matched material once',()=>{
 const a=row({id:1,line_cost:100}),b=row({id:2,line_cost:0}),material=row({id:1,line_cost:25});
 const c=m.summarise([a,a,b],[material,material]).get(m.key(a));assert.equal(c.total,125);assert.equal(c.priced,3);assert.equal(c.unpriced,0);
});

test('register totals split charges and supplies without rounding individual shifts or duplicating rows',()=>{
 const a=row({id:1,line_cost:2398.131}),b=row({id:2,date:'2026-10-02',line_cost:148.701}),outside=row({id:3,drill_rig:'Rig 2',line_cost:900});
 const groups=m.summarise([a,a,b,outside],[row({id:10,line_cost:148.82}),row({id:11,date:'2026-10-02',line_cost:-10})]);
 const totals=m.periodTotals([a,a,b],groups);
 assert.equal(totals.shifts,2);assert.equal(totals.activityTotal,2546.832);assert.equal(totals.materialTotal,138.82);assert.ok(Math.abs(totals.total-2685.652)<1e-9);assert.equal(totals.partial,false);
 assert.equal(m.periodTotals([b],groups).total,138.701);
});

test('method rates remain comparable when the coring/chipping mix changes',()=>{
 const mix=(core,chip)=>[row({id:1,code:'Drill_Core',total_metres:core,line_cost:core*200}),row({id:2,code:'Drill_Chip_or_Open_hole',total_metres:chip,line_cost:chip*40}),row({id:3,code:'H_Standby_Weather',line_cost:1000})];
 const mostlyChip=mix(30,270),mostlyCore=mix(270,30);
 const a=m.methodCosts(mostlyChip,production),b=m.methodCosts(mostlyCore,production);
 assert.equal(a[0].perMetre,200);assert.equal(b[0].perMetre,200);assert.equal(a[1].perMetre,40);assert.equal(b[1].perMetre,40);
 assert.equal(a[0].share,10);assert.equal(b[0].share,90);
 assert.notEqual(m.periodCost(mostlyChip,m.summarise(mostlyChip),300).perMetre,m.periodCost(mostlyCore,m.summarise(mostlyCore),300).perMetre);
});

test('method rates disclose priced coverage, preserve zero and exclude missing or separately billed charges',()=>{
 const rows=[row({id:1,code:'Drill_Core',total_metres:10,line_cost:2000}),row({id:2,code:'Drill_Core',total_metres:90,line_cost:null}),row({id:3,code:'Drill_Core',total_metres:20,line_cost:1000,is_cost_source:false}),row({id:4,code:'Drill_Chip_or_Open_hole',total_metres:5,line_cost:0}),row({id:5,code:'Unknown',total_metres:2,line_cost:20})];
 const [core,chip,other]=m.methodCosts([...rows,rows[0]],production);
 assert.equal(core.metres,120);assert.equal(core.pricedMetres,10);assert.equal(core.perMetre,200);assert.equal(core.partial,true);
 assert.equal(chip.perMetre,0);assert.equal(other.metres,2);assert.equal(other.perMetre,10);
 assert.equal(m.methodCosts([],production)[0].perMetre,null);
});
test('unknown prices, credits and MCC allocation retain their meaning',()=>{
 const rows=[row({id:1,line_cost:null}),row({id:2,line_cost:-10}),row({id:3,line_cost:'',contractor:'MCC Group'}),row({id:4,line_cost:200,contractor:'MCC Group',allocation_percent:25}),row({id:5,line_cost:700,contractor:'MCC Group',is_cost_source:false})];
 const c=m.summarise(rows);assert.equal(c.get(m.key(rows[0])).total,-10);assert.equal(c.get(m.key(rows[0])).unpriced,1);
 const mcc=c.get(m.key(rows[3]));assert.equal(mcc.total,50);assert.equal(mcc.unpriced,1);assert.equal(mcc.excluded,1);
});
test('materials shared across rigs are flagged instead of duplicated or guessed',()=>{
 const a=row({id:1,line_cost:100}),b=row({id:2,line_cost:200,drill_rig:'Rig 2'}),other=row({id:3,line_cost:300,project:'Beta'});
 const c=m.summarise([a,b,other],[row({id:1,drill_rig:'',line_cost:20}),row({id:2,drill_rig:'Rig 2',line_cost:10})]);
 assert.equal(c.get(m.key(a)).total,100);assert.equal(c.get(m.key(b)).total,210);assert.equal(c.get(m.key(other)).total,300);
 assert.equal(c.get(m.key(a)).sharedMaterials,1);assert.equal(c.get(m.key(other)).sharedMaterials,0);
});

test('period cost counts selected shifts once and handles no metres and partial charges',()=>{
 const a=row({id:1,line_cost:100}),b=row({id:2,line_cost:200}),other=row({id:3,drill_rig:'Rig 2',line_cost:900});
 const groups=m.summarise([a,b,other],[row({id:4,line_cost:50})]);
 assert.deepEqual(m.periodCost([a,b],groups,10),{total:350,partial:false,perMetre:35});
 assert.equal(m.periodCost([a,b],groups,0).perMetre,null);
 assert.equal(m.periodCost([],groups,0).perMetre,null);
 const missing=row({id:5,line_cost:null});assert.equal(m.periodCost([missing],m.summarise([missing]),10).partial,true);
});

test('full method costs allocate standby-only days, travel and supplies by drilling hours, not metres',()=>{
 const rows=[row({id:1,code:'Drill_Core',total_metres:10,total_time:'3:00',line_cost:2000}),row({id:2,code:'Drill_Chip_or_Open_hole',total_metres:100,total_time:'1:00',line_cost:4000}),row({id:3,code:'H_Travel',total_time:'1:00',line_cost:400}),row({id:4,date:'2026-10-02',source_file:'standby.pdf',code:'H_Standby_Weather',total_time:'2:00',line_cost:1000})];
 const supplies=[row({id:10,date:'2026-10-02',source_file:'standby.pdf',line_cost:200})];
 const cost=m.fullCostByMethod([...rows,rows[0]],m.summarise(rows,supplies),production),[core,chip,other]=cost.methods;
 assert.equal(cost.total,7600);assert.equal(cost.metres,110);assert.equal(cost.perMetre,7600/110);assert.equal(cost.sharedCost,1600);
 assert.equal(cost.allocated,true);assert.equal(cost.allocationBasis,'drilling_hours');assert.equal(core.drillingHours,3);assert.equal(chip.drillingHours,1);
 assert.equal(core.sharedCost,1200);assert.equal(chip.sharedCost,400);assert.equal(core.total,3200);assert.equal(chip.total,4400);
 assert.equal(core.perMetre,320);assert.equal(chip.perMetre,44);assert.equal(core.total+chip.total,cost.total);assert.equal(other.perMetre,null);
 const drillingOnly=m.fullCostByMethod(rows.slice(0,3),m.summarise(rows,supplies),production);assert.equal(drillingOnly.total,6400,'filtered-out standby shift and its supplies stay outside the total');
});

test('mixed methods need complete positive drilling times when shared costs exist',()=>{
 const a=row({id:1,code:'Drill_Core',total_metres:10,total_time:'1:00',line_cost:1000}),b=row({id:2,code:'Drill_Chip_or_Open_hole',total_metres:100,total_time:'0:00',line_cost:2000}),standby=row({id:3,line_cost:300});
 const result=m.fullCostByMethod([a,b,standby],m.summarise([a,b,standby]),production);
 assert.equal(result.total,3300);assert.equal(result.perMetre,30);assert.equal(result.allocated,false);assert.equal(result.allocationBasis,'missing_drilling_time');assert.equal(result.missingDrillingTime,1);
 assert.equal(result.methods[0].total,null);assert.equal(result.methods[1].perMetre,null);
 const noShared=m.fullCostByMethod([a,b],m.summarise([a,b]),production);assert.equal(noShared.allocated,true);assert.equal(noShared.allocationBasis,'no_shared_cost');assert.equal(noShared.methods[0].total,1000);assert.equal(noShared.methods[1].total,2000);
 const validClock={...b,total_time:null,time_from:'06:00',time_to:'07:00'};
 assert.equal(m.fullCostByMethod([a,validClock,standby],m.summarise([a,validClock,standby]),production).allocated,true);
});

test('one producing method carries the complete cost even without drilling times, while zero metres have no rate',()=>{
 const core=row({id:1,code:'Drill_Core',total_metres:20,line_cost:4000}),standby=row({id:2,date:'2026-10-02',line_cost:1000});
 const cost=m.fullCostByMethod([core,standby],m.summarise([core,standby]),production);
 assert.equal(cost.total,5000);assert.equal(cost.perMetre,250);assert.equal(cost.methods[0].total,5000);assert.equal(cost.methods[0].perMetre,250);assert.equal(cost.allocationBasis,'single_method');assert.equal(cost.missingDrillingTime,1);
 const noMetres=m.fullCostByMethod([standby],m.summarise([standby]),production);assert.equal(noMetres.total,1000);assert.equal(noMetres.perMetre,null);assert.equal(noMetres.allocationBasis,'no_metres');assert.equal(noMetres.allocated,false);
 const empty=m.fullCostByMethod([],m.summarise([]),production);assert.equal(empty.total,0);assert.equal(empty.perMetre,null);
});

test('full allocation preserves credits, source precision, cost-source exclusions and missing-price status',()=>{
 const rows=[row({id:1,code:'Drill_Core',total_metres:12,total_time:'2:00',line_cost:2398.131}),row({id:2,code:'Drill_Chip_or_Open_hole',total_metres:32.8,total_time:'1:00',line_cost:1336.272}),row({id:3,line_cost:-75.01}),row({id:4,code:'Drill_Core',total_metres:5,total_time:'1:00',line_cost:900,is_cost_source:false})];
 const cost=m.fullCostByMethod(rows,m.summarise(rows,[row({id:10,line_cost:148.82})]),production);
 assert.ok(Math.abs(cost.total-3808.213)<1e-9);assert.ok(Math.abs(cost.sharedCost-73.81)<1e-9);assert.equal(cost.partial,true);assert.equal(cost.methods[0].directCost,2398.131);assert.equal(cost.methods[0].partial,true);assert.equal(cost.methods[1].partial,true);
 assert.ok(Math.abs(cost.methods[0].total+cost.methods[1].total-cost.total)<1e-9);
 assert.ok(Math.abs(cost.methods[0].sharedCost-73.81*.75)<1e-9,'the excluded charge does not remove recorded production hours');
 const unknown=row({id:8,code:'Drill_Core',total_metres:10,total_time:'1:00',line_cost:null}),unpriced=m.fullCostByMethod([unknown],m.summarise([unknown]),production);
 assert.equal(unpriced.partial,true);assert.equal(unpriced.perMetre,null);assert.equal(unpriced.methods[0].total,null);assert.equal(unpriced.allocationBasis,'unpriced');
 const zero={...unknown,line_cost:0},knownZero=m.fullCostByMethod([zero],m.summarise([zero]),production);assert.equal(knownZero.perMetre,0);assert.equal(knownZero.methods[0].perMetre,0);assert.equal(knownZero.partial,false);
});

test('full allocation keeps shared credits negative and retains the MCC allocation factor',()=>{
 const rows=[row({id:1,contractor:'MCC Group',code:'Drill_Core',total_metres:10,total_time:'1:00',line_cost:400,allocation_percent:25}),row({id:2,contractor:'MCC Group',code:'Drill_Chip_or_Open_hole',total_metres:20,total_time:'1:00',line_cost:800,allocation_percent:25}),row({id:3,contractor:'MCC Group',line_cost:-80,allocation_percent:25})];
 const cost=m.fullCostByMethod(rows,m.summarise(rows),production);assert.equal(cost.total,280);assert.equal(cost.sharedCost,-20);assert.equal(cost.methods[0].directCost,100);assert.equal(cost.methods[0].total,90);assert.equal(cost.methods[1].total,190);
});
