import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import XLSX from 'xlsx';
import {layerColumns,planUpdates,linkable,linkStore,readSheets,fingerprint} from '../src/spreadsheet-link.js';
import {createSpreadsheetSync} from '../src/spreadsheet-sync.js';

const layer=()=>({id:'layer1',saved:true,kind:'vector',metadata:{field_types:{depth:'integer'}},
 fc:{type:'FeatureCollection',features:['H1','H2'].map((hole,i)=>({type:'Feature',id:i+1,
  geometry:{type:'Point',coordinates:[151+i,-27]},
  properties:{hole,depth:10,status:'Planned',notes:'Field notes',_fieldmaps_files:[{path:'kept'}]}}))}});
const config={layerKey:'hole',rowKey:'ID',columns:[['State','status'],['Depth','depth']]};
const table=(rows)=>({fields:['ID','State','Depth'],rows});
const csv=(value='Active')=>new File([`ID,State,Depth\nH1,${value},15\nH2,,\n`],'register.csv',{lastModified:100});

test('Excel worksheets join by trimmed ID without moving, deleting or adding features',async()=>{
 const book=XLSX.utils.book_new();
 XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([['title'],['Not a register']]),'Notes');
 XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([['ID','State','Depth'],[' H2 ','Complete',0],['H3','New',1],['H1',null,null]]),'Register');
 const file=new File([XLSX.write(book,{type:'array',bookType:'xlsx'})],'book.xlsx');
 const sheets=await readSheets(file);
 assert.deepEqual(sheets.map(s=>s.sheet),['Notes','Register']);
 const input=layer(),original=structuredClone(input);
 const {fc,matched,changed,skipped}=planUpdates(input,sheets[1],config);
 assert.equal(matched,2);assert.equal(changed,1);assert.equal(skipped,1);
 assert.equal(fc.features.length,2);assert.equal(fc.features[0],input.fc.features[0]);
 assert.deepEqual(fc.features[1],{...original.fc.features[1],properties:{...original.fc.features[1].properties,depth:0,status:'Complete'}});
 assert.deepEqual(input,original);
});

test('protect reserved fields, identifiers and data types and reject ambiguous joins',async()=>{
 const input=layer(),sheet=(await readSheets(csv()))[0];
 assert.equal(linkable(input),true);assert.equal(linkable({...input,saved:false}),false);
 assert.equal(layerColumns(input).includes('_fieldmaps_files'),false);
 assert.equal(planUpdates(input,sheet,config).fc.features[0].properties.depth,15);
 for(const dest of ['hole','_fieldmaps_files','__proto__','constructor','prototype']){
  assert.throws(()=>planUpdates(input,sheet,{...config,columns:[['State',dest]]}));
 }
 assert.throws(()=>planUpdates(input,sheet,{...config,columns:[['State','status'],['Depth','status']]}),/only one/);
 assert.throws(()=>planUpdates(input,table([{ID:'H1',Depth:'abc'}]),config),/field type/);
 assert.throws(()=>planUpdates(input,table([{ID:'H3'}]),config),/No matching/);
 assert.throws(()=>planUpdates(input,table([{ID:'H1'},{ID:' H1'}]),config),/Duplicate/);
 input.fc.features[1].properties.hole='H1';
 assert.throws(()=>planUpdates(input,sheet,config),/Duplicate/);
 await assert.rejects(readSheets(new File(['ID,State\nH1,active,oops'],'register.csv')),/column count/);
});

test('IndexedDB list and unlink use the account, workspace, map and layer scope',async()=>{
 const store=linkStore(),key='alice:workspace:map';
 await store.save(key,'one',{id:'one'});await store.save(key,'two',{id:'two'});
 for(const other of ['bob:workspace:map','alice:other:map','alice:workspace:other']){
  assert.deepEqual(await store.list(other),[]);
  assert.equal(await store.get(other,'one'),undefined);
 }
 assert.equal((await store.list(key)).length,2);
 await store.remove(key,'one');
 assert.deepEqual(await store.list(key),[{id:'two'}]);
});

async function fixture(){
 const input=layer(),file=csv();
 const env={key:'alice:workspace:map',allowed:true,ready:true,granted:true,writes:0,file};
 const handle={queryPermission:async()=>env.granted?'granted':'prompt',getFile:async()=>env.file};
 env.link={...config,handle,id:input.id,sheet:'',digest:await fingerprint(planUpdates(input,(await readSheets(file))[0],config).baseline)};
 const store={list:async()=>[env.link],get:async()=>env.link,save:async(key,id,value)=>{env.link=value;}};
 env.sync=createSpreadsheetSync({scope:()=>env.key,layers:()=>[input],available:()=>env.allowed,idle:()=>env.ready,
  save:async(l,fc)=>{env.writes++;l.fc=fc;},paint:()=>{},store});
 env.layer=input;
 return env;
}
test('only updates changed records, detects mapped edits and does not prompt on open',async()=>{
 const env=await fixture(),{sync,layer}=env;
 env.granted=false;await sync.poll();
 assert.equal(sync.state(layer).label,'Reconnect');assert.equal(env.writes,0);
 env.granted=true;await sync.poll();
 assert.equal(sync.state(layer).label,'Linked');assert.equal(env.writes,1);
 await sync.poll();sync.reset();await sync.poll();assert.equal(env.writes,1);
 layer.fc.features[0].properties.notes='Mobile update';env.file=csv('Complete');await sync.poll();
 assert.equal(env.writes,2);assert.equal(layer.fc.features[0].properties.notes,'Mobile update');
 layer.fc.features[0].properties.status='Mobile override';env.file=csv('Cancelled');await sync.poll();
 assert.equal(sync.state(layer).label,'Check link');assert.equal(env.writes,2);
 assert.equal(layer.fc.features[0].properties.status,'Mobile override');
});
test('a paused link, a busy map, a stale read or a revoked account never updates the draft',async()=>{
 for(const change of [e=>e.sync.reset(),e=>e.allowed=false,e=>e.key='new:company:map',e=>e.ready=false]){
  const env=await fixture();
  env.link.handle.getFile=async()=>{change(env);return env.file;};
  await env.sync.poll();assert.equal(env.writes,0);
 }
 const env=await fixture();
 env.link.paused=true;await env.sync.poll();
 assert.equal(env.sync.state(env.layer).label,'Paused');assert.equal(env.writes,0);
});
