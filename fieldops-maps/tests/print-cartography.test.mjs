import {test} from 'node:test';
import assert from 'node:assert/strict';
import {layerSVG,legendEntries,legendSVG,fittedLegendSVG,geometrySVG,rotatePoint,framePoint,frameLatLng,bearing} from '../src/print-cartography.js';
const layer={id:'holes',name:'Holes',color:'#123456',opacity:1,metadata:{style:{rules:{mode:'categorized',field:'status',classes:[{key:'string:done',label:'Complete',color:'#00ff00',symbol:'square',pointSize:18},{key:'string:todo',label:'Planned',color:'#ff0000',symbol:'triangle',pointSize:10}]}}},fc:{features:[{properties:{status:'done'},geometry:{type:'Point',coordinates:[1,2]}},{properties:{status:null},geometry:{type:'Point',coordinates:[2,3]}}]}};
test('classified legends retain symbols, sizes, zero-count classes and fallback',()=>{const rows=legendEntries(layer);assert.deepEqual(rows.map(r=>[r.label,r.count,r.symbol]),[['Complete',1,'square'],['Planned',0,'triangle'],['Other / missing',1,'circle']]);assert.equal(rows[0].pointSize,18);});
test('collapsed legends show each visible layer once and restore category options on expansion',()=>{
 const layers=[layer,{...layer,id:'hidden',name:'Hidden'},{...layer,id:'roads',name:'Roads',metadata:{}}];
 const item={showCounts:true,hiddenLayers:['hidden'],hiddenEntries:['holes:1'],entryLabels:{'holes:0':'Drilled'}};
 const expanded=legendSVG(layers,item,560,400);
 for(const columns of [1,2]){
  const collapsed=legendSVG(layers,{...item,columns,collapsed:true},560,400);
  assert.equal(collapsed.markup.match(/Holes/g)?.length,1);
  assert.match(collapsed.markup,/Holes \(2\)/);assert.match(collapsed.markup,/Roads \(2\)/);
  assert.doesNotMatch(collapsed.markup,/Drilled|Planned|Other \/ missing|Hidden/);
  assert.ok(collapsed.height<expanded.height);
 }
 assert.deepEqual(legendSVG(layers,{...item,collapsed:false},560,400),expanded);
 assert.match(expanded.markup,/Drilled/);assert.doesNotMatch(expanded.markup,/Planned/);
});
test('numeric ranges include final upper boundary and missing data',()=>{const l=structuredClone(layer);l.metadata.style.rules={mode:'graduated',field:'n',classes:[{min:0,max:10},{min:10,max:20}]};l.fc.features=[0,10,20,null].map(n=>({properties:{n}}));assert.deepEqual(legendEntries(l).map(r=>r.count),[1,2,1]);});
test('legend escapes labels, hides individual entries and reports overflow',()=>{const output=legendSVG([layer],{showCounts:true,entryLabels:{'holes:0':'<script>'},hiddenEntries:['holes:1']},180,25);assert.match(output.markup,/&lt;script&gt;/);assert.doesNotMatch(output.markup,/Planned/);assert.equal(output.overflow,true);});
test('oversized legends fit in the export without changing saved dimensions, categories or labels',()=>{
 for(const columns of [1,2,3]){
  const layers=[layer,{...layer,id:'second',name:'Survey'},{...layer,id:'third',name:'Boundary'}];
  const item={columns,w:150,h:15,hiddenEntries:['holes:1'],entryLabels:{'holes:0':'Drilled'},showCounts:true};
  const before=structuredClone(item);
  assert.equal(legendSVG(layers,item,560,55).overflow,true);
  const fitted=fittedLegendSVG(layers,item,560,55);
  assert.ok(fitted.scale>0&&fitted.scale<1);assert.ok(fitted.height<=55);
  assert.match(fitted.markup,/Drilled \(1\)/);assert.match(fitted.markup,/Boundary/);
  assert.equal(fitted.markup.match(/Planned/g).length,2);
  assert.equal(fitted.markup.match(/Other \/ missing/g).length,3);
  assert.deepEqual(item,before);
 }
});
test('legends that already fit keep the same markup and size, including collapsed legends',()=>{
 for(const collapsed of [false,true]){
  const args=[[layer],{collapsed},320,500];
  assert.deepEqual(fittedLegendSVG(...args),{...legendSVG(...args),scale:1});
 }
});
test('permit columns preserve legend entries and flag crowded sheets',()=>{
 const layers=Array.from({length:12},(_,i)=>({id:'line'+i,name:'Service '+i,color:'#0000ff',metadata:{},fc:{features:[]}}));
 const item={columns:3,fontSize:9,compact:true,title:'Services'};
 const result=legendSVG(layers,item,877,106);
 assert.equal(result.overflow,false);
 for(const l of layers)assert.equal(result.markup.split('>'+l.name+'</text>').length-1,1);
 assert.equal(legendSVG(layers,item,877,30).overflow,true);
 assert.doesNotMatch(legendSVG(layers,{...item,hiddenLayers:['line0']},877,106).markup,/>Service 0</);
});
test('wide permit legends fill columns within a single layer before reducing text',()=>{
 const rehab=structuredClone(layer);
 rehab.name='Rehabilitation';
 rehab.metadata.style.rules.classes=Array.from({length:12},(_,i)=>({key:'string:'+i,label:'Stage '+i}));
 rehab.fc.features=rehab.metadata.style.rules.classes.map((_,i)=>({properties:{status:String(i)},geometry:{type:'Point',coordinates:[1,2]}}));
 const item={columns:1,fontSize:9,compact:true,showCounts:true};
 const before=structuredClone(item);
 const wide=fittedLegendSVG([rehab],item,877,106);
 assert.equal(wide.scale,1);
 assert.ok(wide.columns>=4);
 assert.equal(wide.markup.match(/>Rehabilitation</g).length,1);
 const groups=wide.markup.split('<g transform="translate(').slice(1);
 assert.equal(groups.length,wide.columns);
 assert.ok(parseFloat(groups.at(-1))>=877*.70);
 assert.ok(groups.every(column=>column.includes('<circle')));
 assert.deepEqual([...wide.markup.matchAll(/>Stage (\d+) \(1\)</g)].map(m=>Number(m[1])),Array.from({length:12},(_,i)=>i));
 const narrow=fittedLegendSVG([rehab],item,210,106);
 assert.ok(narrow.columns<wide.columns&&narrow.scale<1);
 const fixed=fittedLegendSVG([rehab],{...item,autoColumns:false},877,106);
 assert.equal(fixed.columns,1);assert.ok(fixed.scale<1);
 assert.deepEqual(item,before);
});

test('automatic column breaks keep mixed layers, symbols and filtered labels in order',()=>{
 const layers=Array.from({length:6},(_,i)=>({...layer,id:'survey'+i,name:'Survey '+i}));
 const item={fontSize:9,compact:true,hiddenLayers:['survey1'],hiddenEntries:['survey2:1'],entryLabels:{'survey0:0':'Closed & checked'}};
 for(const [w,h] of [[877,106],[400,100],[1180,80],[190,500]]){
  const output=fittedLegendSVG(layers,item,w,h);
  assert.ok(output.height<=h&&!output.overflow);
  const labels=output.markup.replaceAll(/<[^>]*>/g,'').replaceAll(' ','');
  assert.doesNotMatch(labels,/Survey1/);
  assert.match(labels,/Survey0Closed&amp;checked/);
  assert.equal(labels.match(/Planned/g).length,4);
  assert.equal(labels.match(/Other\/missing/g).length,5);
  assert.equal(output.markup.match(/<circle /g).length,5);
  assert.equal(output.markup.match(/viewBox="0 0 24 24"/g).length,9);
  for(const column of output.markup.split('<g transform="translate(').slice(1))assert.doesNotMatch(column,/>Survey \d<\/text><\/g>$/);
 }
});
test('fixed columns stay stable as large manual legends scale to both dimensions',()=>{
 const layers=Array.from({length:14},(_,i)=>({...layer,id:'point'+i,name:'Stage '+i+' long'.repeat((8+i)%10),metadata:{style:{pointSize:(288+i)%45+4}}}));
 const result=fittedLegendSVG(layers,{fontSize:24,compact:true,autoColumns:false,columns:9},1244,292);
 assert.equal(result.columns,9);
 assert.ok(result.height<=292&&!result.overflow);
 assert.equal(result.markup.match(/<circle /g).length,14);
});

test('polygon holes stay compound vector paths with even-odd fill',()=>{const svg=geometrySVG({type:'Polygon',coordinates:[[[0,0],[10,0],[10,10],[0,0]],[[2,2],[3,2],[2,3],[2,2]]]},c=>c,{color:'#000000'});assert.match(svg,/fill-rule="evenodd"/);assert.equal((svg.match(/Z/g)||[]).length,2);assert.doesNotMatch(svg,/<image/);});
test('rotation and inverse map footprint agree at 90 degrees',()=>{assert.equal(bearing(-90),270);const map={_printFrame:{width:200,height:100,bearing:90},getSize:()=>({x:300,y:300}),latLngToContainerPoint:p=>({x:p[0],y:p[1]}),containerPointToLatLng:p=>p};const p=framePoint(map,[170,150]);assert.ok(Math.abs(p[0]-100)<1e-8);assert.ok(Math.abs(p[1]-70)<1e-8);assert.deepEqual(frameLatLng(map,...p),[170,150]);assert.ok(Math.abs(rotatePoint(1,0,90)[1]-1)<1e-8);});

test('vector exports preserve highlighter width and text labels without a point symbol',()=>{
 const map={_printFrame:{width:200,height:100,bearing:0},getSize:()=>({x:200,y:100}),latLngToContainerPoint:p=>({x:p[1],y:p[0]})};
 const base={color:'#e4b73c',opacity:1,metadata:{annotation:{type:'highlighter'}},fc:{features:[{properties:{note:'Highlight'},geometry:{type:'LineString',coordinates:[[10,10],[50,50]]}}]}};
 const svg=layerSVG(base,map);assert.match(svg,/stroke-width="12"/);assert.match(svg,/stroke-opacity="0.35"/);
 base.metadata.annotation.type='text';base.fc.features[0].geometry={type:'Point',coordinates:[10,10]};base.fc.features[0].properties.note='Site <label>';
 const text=layerSVG(base,map);assert.match(text,/font-size="20"/);assert.match(text,/Site &lt;label&gt;/);assert.doesNotMatch(text,/<circle/);
});
