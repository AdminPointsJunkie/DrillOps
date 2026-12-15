import Papa from 'papaparse';
import {JSDOM} from 'jsdom';
import test from 'node:test';import assert from 'node:assert/strict';import {exportName,geometryGroups,shapefileFields,exportVector,openLayerExport} from '../src/layer-export.js';
const fc={type:'FeatureCollection',features:[{type:'Feature',properties:{long_field_name:'a',long_field_next:'b',Active:true},geometry:{type:'GeometryCollection',geometries:[{type:'Point',coordinates:[153,-27,5]},{type:'LineString',coordinates:[[153,-27],[154,-28]]}]}}]};
test('mixed Shapefile geometry preserves every component and attributes',()=>{const groups=geometryGroups(fc);assert.equal(groups.points.length,1);assert.equal(groups.lines.length,1);assert.equal(groups.points[0].properties.long_field_name,'a');assert.equal(groups.points[0].geometry.coordinates[2],5);assert.equal(fc.features[0].geometry.type,'GeometryCollection');});
test('DBF fields are unique, short, mapped and reject oversized text',()=>{const result=shapefileFields(fc);const names=Object.values(result.mapping);assert.equal(new Set(names.map(n=>n.toLowerCase())).size,3);assert.ok(names.every(n=>n.length<=10));assert.equal(result.fc.features[0].properties.Active,1);assert.throws(()=>shapefileFields({features:[{properties:{name:'é'.repeat(128)}}]}),/longer/);});
test('invalid geometry and formats fail explicitly; GeoJSON exports original attributes',async()=>{assert.throws(()=>geometryGroups({features:[{geometry:null}]}),/missing/);assert.equal(exportName('../survey/a'), '.._survey_a');const result=await exportVector({name:'Survey',fc},{format:'geojson'});assert.deepEqual(JSON.parse(await result.blob.text()),fc);await assert.rejects(exportVector({name:'Survey',fc},{format:'xyz'}),/supported/);});

test('delimited tables preserve all rows and current columns across geometry types and sparse data',async()=>{
 const note='Zoë, "quoted"\r\nTab\tPipe|Semi; μ';
 const layer={name:'Survey / collars',fc:{features:[
  {...fc.features[0],properties:{'Hole, ID':'0012',Note:note,Active:false,Depth:0,_fieldmaps_pin_label:'internal'}},
  {geometry:null,properties:{'Hole, ID':'0013',Note:null,Extra:{a:[1,2]},Latitude:'-27.125'}},
  {geometry:{type:'Point',coordinates:[153,-27]},properties:null}
 ]}};
 const before=structuredClone(layer);
 for(const [format,delimiter] of [['csv',','],['tsv','\t'],['txt','\t'],['txt',','],['txt',';'],['txt','|']]){
  const result=await exportVector(layer,{format,delimiter},()=>assert.fail('Unexpected geometry processing'));
  assert.equal(result.name,'Survey _ collars.'+format);
  assert.ok(result.blob.type.includes('charset=utf-8'));
  const parsed=Papa.parse(await result.blob.text(),{delimiter});
  assert.deepEqual(parsed.errors,[]);
  assert.deepEqual(parsed.data,[
   ['Hole, ID','Note','Active','Depth','Extra','Latitude'],
   ['0012',note,'false','0','',''],
   ['0013','','','','{"a":[1,2]}','-27.125'],
   ['','','','','','']
  ]);
 }
 assert.deepEqual(layer,before);
});

test('table output quotes formula-like text, retains signed numbers and keeps empty one-field rows',async()=>{
 const values=['=1+1','+SUM(A1)','-3*2',' @note','-27.50','+2.4e-6',-45,'',null];
 const layer={fc:{features:values.map(value=>({properties:{'=Heading':value}}))}};
 const result=await exportVector(layer,{format:'txt'});
 const parsed=Papa.parse(await result.blob.text(),{delimiter:'\t'});
 assert.deepEqual(parsed.data.flat(),["'=Heading","'=1+1","'+SUM(A1)","'-3*2","' @note",'-27.50','+2.4e-6','-45','','']);
 await assert.rejects(exportVector(layer,{format:'txt',delimiter:'\n'}),/delimiter/);
 await assert.rejects(exportVector({fc:{features:[]}},{format:'csv'}),/no features/);
 await assert.rejects(exportVector({fc:{features:[{properties:{_fieldmaps_hidden:1}}]}},{format:'csv'}),/no attribute columns/);
});

test('export dialog offers three table formats, showing the separator only for TXT and CRS only for map conversions',t=>{
 const dom=new JSDOM('<body></body>');
 globalThis.document=dom.window.document;
 t.after(()=>{dom.window.close();delete globalThis.document;});
 dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
 const dialog=openLayerExport({name:'Survey',fc},{catalogue:[{code:'EPSG:7856',name:'MGA zone 56'}]});
 const fields=dialog.querySelector('form').elements;
 assert.equal(fields.format.value,'geojson');
 for(const format of ['shp','csv','txt','tsv','dxf','geojson']){
  fields.format.value=format;fields.format.dispatchEvent(new dom.window.Event('change'));
  assert.equal(fields.format.value,format);
  assert.equal(dialog.querySelector('[data-crs]').hidden,!['shp','dxf'].includes(format));
  assert.equal(dialog.querySelector('[data-delimiter]').hidden,format!=='txt');
 }
 assert.deepEqual([...fields.delimiter.options].map(o=>o.value),['\t',',',';','|']);
});
