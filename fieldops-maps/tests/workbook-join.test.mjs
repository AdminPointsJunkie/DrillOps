import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {inspectJoin,planJoin} from '../src/workbook-join.js';
import {importSelection} from '../src/workbook-import.js';
import {rowsFor,relatedTables} from '../src/related-rows.js';
import {matchesFilter,tableRows,relatedTableRows,featureInfo,legendItems} from '../src/explore-data.js';

const layer=()=>({kind:'vector',id:'points',saved:true,name:'Boreholes',metadata:{style:{color:'red'}},
 fc:{type:'FeatureCollection',features:['A','B','C'].map((ID,i)=>({type:'Feature',id:i+4,properties:{ID,State:'Open',_fieldmaps_files:[{path:'file'}]},geometry:{type:'Point',coordinates:[149+i,-23]}}))}});
const sheet=rows=>({fields:Object.keys(rows[0]),rows});
const data=sheet([{Hole:' A ',Ash:5,Depth:30},{Hole:'A',Ash:20,Depth:90},{Hole:'B',Ash:6,Depth:60},{Hole:'',Ash:3,Depth:85},{Hole:'D',Ash:4,Depth:50}]);
const options={mode:'join',target:'points',rowKey:'Hole',featureKey:'ID',name:'Quality'};
const filter={match:'all',conditions:[{field:'Ash',table:'Quality',op:'lt',value:'10'},{field:'Depth',table:'Quality',op:'gt',value:'50'}]};

test('repeated IDs attach all rows without changing feature IDs, geometry, files or unmatched features',()=>{
 const l=layer(),info=inspectJoin(l,data,options),plan=planJoin(l,data,options);
 assert.equal(info.matched,2);assert.equal(info.matchedRows,3);assert.equal(info.repeated,1);
 assert.equal(plan.fc.features.length,3);
 assert.equal(plan.fc.features[2],l.fc.features[2]);
 for(const [i,f] of plan.fc.features.entries()){
  const original=l.fc.features[i];
  assert.equal(f.id,original.id);assert.equal(f.geometry,original.geometry);
  assert.equal(f.properties._fieldmaps_files,original.properties._fieldmaps_files);
  assert.ok(!original.properties._fieldmaps_joins);
 }
 const saved=JSON.parse(JSON.stringify(plan.fc));
 assert.deepEqual(rowsFor(saved.features[0],'Quality'),data.rows.slice(0,2));
 assert.equal(relatedTables(saved)[0].count,3);
 const dom=new JSDOM(),el=featureInfo({...l,fc:saved},saved.features[0],dom.window.document);
 const choice=el.querySelector('select');
 assert.equal(choice.options.length,2);choice.selectedIndex=1;choice.onchange();
 assert.match(el.querySelector('details table').textContent,/Ash20Depth90/);
 dom.window.close();
});

test('map, legend and table require all conditions on the same sample, including after saving filters',()=>{
 const l=layer();l.fc=planJoin(l,data,options).fc;
 const [a,b,c]=l.fc.features;
 const view=JSON.parse(JSON.stringify({filter}));
 assert.equal(matchesFilter(a,view.filter),false);assert.equal(matchesFilter(b,view.filter),true);
 assert.equal(matchesFilter(c,view.filter),false);
 assert.equal(matchesFilter(a,{...filter,match:'any'}),true);
 assert.equal(matchesFilter(a,{conditions:[{field:'State',op:'eq',value:'Open'},filter.conditions[0]]}),true);
 assert.deepEqual(tableRows(l,view).map(r=>r.index),[1]);
 assert.equal(legendItems(l,view)[0].count,1);
 assert.deepEqual(relatedTableRows(tableRows(l,view),'Quality',view.filter).map(r=>r.record),[data.rows[2]]);
 assert.deepEqual(tableRows(l,{search:'90'}).map(r=>r.index),[0]);
 const single={conditions:[filter.conditions[0]]};
 assert.deepEqual(relatedTableRows(tableRows(l,{filter:single}),'Quality',single).map(r=>r.record),[data.rows[0],data.rows[2]]);
});

test('re-import replaces only matched groups, preserves other tables, and never converts an existing table to columns',()=>{
 const l=layer();l.fc=planJoin(l,data,options).fc;
 l.fc=planJoin(l,data,{...options,name:'Second'}).fc;
 l.fc=planJoin(l,sheet([{Hole:'B',Ash:2}]),options).fc;
 assert.equal(rowsFor(l.fc.features[0],'Quality').length,2);
 assert.deepEqual(rowsFor(l.fc.features[1],'Quality'),[{Hole:'B',Ash:2}]);
 assert.deepEqual(rowsFor(l.fc.features[1],'Second'),[data.rows[2]]);
 assert.equal(l.fc.features[1].properties.Ash,undefined);
 assert.throws(()=>planJoin(l,data,{...options,live:true}),/Live links/);
 assert.throws(()=>planJoin(l,data,{...options,joinMode:'fields'}),/Repeated/);
 assert.throws(()=>planJoin(l,sheet([{Hole:'Unknown'}]),options),/No matching/);
 l.fc.features[2].properties.ID='B';
 assert.throws(()=>planJoin(l,data,options),/unique layer/);
});

test('direct updates select columns, skip blanks, protect keys and carry the right fields into the live link',async()=>{
 const l=layer(),source=sheet([{Hole:'A',ID:'Keep',State:'Done',Grade:14,Private:9},{Hole:'B',ID:'Leave',State:'',Grade:12,Private:5}]);
 const selected=[{data:source,options:{...options,exclude:['Private'],live:true}}];
 let writes=0,link;
 const context={layers:[l],valid:()=>true,linked:async()=>false,update:(layer,fc)=>{writes++;assert.equal(layer,l);layer.fc=fc;},
  add:()=>assert.fail('created a layer'),link:(_,cfg)=>{link=cfg;},finish:(added,warnings,updates)=>{assert.deepEqual(added,[]);assert.deepEqual(warnings,[]);assert.equal(updates.length,1);}};
 await importSelection(selected,new File([],'f.csv'),{},context,()=>{});
 assert.equal(writes,1);assert.deepEqual(link.columns,[['State','State'],['Grade','Grade']]);
 assert.equal(l.fc.features[0].properties.ID,'A');assert.equal(l.fc.features[0].properties.State,'Done');
 assert.equal(l.fc.features[1].properties.State,'Open');assert.equal(l.fc.features[1].properties.Grade,12);
 assert.equal(l.fc.features[0].properties.Private,undefined);
 context.linked=async()=>true;
 await assert.rejects(importSelection(selected,{},null,context,()=>{}),/one live link/);
 assert.equal(writes,1);
});

test('validate every sheet before saving, combine joins, and propagate save errors',async()=>{
 const l=layer(),first={data,options},second={data:sheet([{Hole:'B',Note:'ok'}]),options:{...options,name:'Notes'}};
 let writes=0;
 const run=items=>importSelection(items,{},null,{layers:[l],valid:()=>true,update:(_,fc)=>{
  writes++;assert.equal(rowsFor(fc.features[0],'Quality').length,2);assert.equal(fc.features[1].properties.Note,'ok');
  throw Error('Save conflict');
 }},()=>{});
 await assert.rejects(run([first,first]),/separate names/);assert.equal(writes,0);
 await assert.rejects(run([first,second]),/Save conflict/);assert.equal(writes,1);
 assert.equal(l.fc.features[0].properties._fieldmaps_joins,undefined);
});
