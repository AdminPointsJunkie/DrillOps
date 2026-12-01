import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

test('expand and collapse all include lazy standby rows and other nested report details',()=>{
 const parent={open:false},completed={open:false},events={open:false},scope={open:false};
 const details=[parent,completed,events],content={hidden:true},attributes={};
 let rowsVisible=false,renders=0;
 const section={classList:{contains:()=>true,toggle:()=>{}},querySelector:s=>s==='#eos-standby-details'?parent:s.includes('content')?content:{setAttribute:(k,v)=>attributes[k]=v},querySelectorAll:()=>details};
 const context={document:{querySelectorAll:()=>[]},renderEosStandbyReasons(){
  assert.equal(parent.open,true);renders++;
  if(details.length===3)details.push({open:false});
 },expandEosStandbyReasons(expanded){rowsVisible=expanded&&details[3].open;}};
 vm.createContext(context);vm.runInContext(fs.readFileSync(new URL('../docs/workspace/eos-sections.js',import.meta.url),'utf8'),context);
 context.setEosSectionsExpanded([section],true);
 assert.ok(details.every(d=>d.open));assert.equal(rowsVisible,true);assert.equal(content.hidden,false);assert.equal(attributes['aria-expanded'],'true');
 assert.equal(scope.open,false,'unrelated filter disclosures are untouched');
 context.setEosSectionsExpanded([section],false);
 assert.ok(details.every(d=>!d.open));assert.equal(rowsVisible,false);assert.equal(content.hidden,true);assert.equal(attributes['aria-expanded'],'false');
 context.setEosSectionsExpanded([section],true);
 assert.ok(details.every(d=>d.open));assert.equal(rowsVisible,true);assert.equal(renders,2);
});
