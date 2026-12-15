import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {pointFields,drawnPoint,fillPointCoordinates} from '../src/drawn-points.js';
import {editFeatureAttributes} from '../src/feature-attributes.js';

const point=(coordinates,properties)=>({type:'Feature',geometry:{type:'Point',coordinates},properties});
function fixture(){
 return {source_crs:'EPSG:28355',metadata:{import_settings:{x:'Easting',y:'Northing'}},
  fc:{type:'FeatureCollection',features:[
   point([148,-22],{Easting:632879.951,Northing:7565211.708,'Site ID X Y':'CD-26-005'}),
   point([148.1,-22.2],{name:''})
  ]}};
}

test('new pins inherit the columns, keep site IDs blank and fill missing projected pairs in one batch',async()=>{
 const layer=fixture(),schema=pointFields(layer),fc=structuredClone(layer.fc);
 const f=drawnPoint({type:'Point',coordinates:[148.2,-22.3]},'Site visit',schema);
 fc.features.push(f);
 await fillPointCoordinates(fc,schema,async()=>({gdaltransform:async (positions,args)=>{
  assert.deepEqual(args,['-s_srs','EPSG:4326','-t_srs','EPSG:28355','-output_xy']);
  assert.deepEqual(positions,[[148.1,-22.2],[148.2,-22.3]]);
  return [[631992.07,7565387.791],[633374.8001,7564608.89999]];
 }}));
 assert.equal(f.properties['Site ID X Y'],null);
 assert.equal(f.properties._fieldmaps_pin_label,'Site visit');
 assert.equal(f.properties.Easting,633374.8);
 assert.equal(f.properties.Northing,7564608.9);
 assert.deepEqual(fc.features[0],layer.fc.features[0]);
 assert.equal(fc.features[1].properties.Easting,631992.07);
 assert.equal(layer.fc.features[1].properties.Easting,undefined);
});

test('failed projections preserve edits and surveyed fields, including zero',async()=>{
 const layer=fixture(),fc=structuredClone(layer.fc);
 fc.features.push(point([148.3,-22.4],{Easting:0}));
 const before=structuredClone(fc);
 await assert.rejects(fillPointCoordinates(fc,pointFields(layer),async()=>({gdaltransform:async positions=>{
  assert.equal(positions.length,1);return [[Infinity,0]];
 }})),/coordinates/);
 assert.deepEqual(fc,before);
 assert.equal(pointFields({...layer,source_crs:'EPSG:4326'}).coordinates,null);
});

test('geographic fields use original names and longitude first without loading the projection engine',async()=>{
 const layer={fc:{features:[point([1,2],{Lon:1,Lat:2,'Site ID':'A'})]}};
 const schema=pointFields(layer),pin=drawnPoint({type:'Point',coordinates:[148.1234567,-22.1234567]},'',schema);
 await fillPointCoordinates({features:[pin]},schema);
 assert.deepEqual(pin.properties,{Lon:148.1234567,Lat:-22.1234567,'Site ID':null});
});

test('an old pin can be assigned a Site ID in Edit row without changing any other fields',async()=>{
 const dom=new JSDOM('<body></body>');globalThis.document=dom.window.document;
 dom.window.HTMLDialogElement.prototype.show=function(){this.open=true;};
 dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;};
 try{
  const layer=fixture();let updates;
  const dialog=editFeatureAttributes([layer.fc.features[1]],changes=>{updates=changes;},{fields:pointFields(layer).fields});
  const input=dialog.querySelector('[aria-label="Site ID X Y"]');
  assert.equal(input.value,'');
  input.value='CD-26-021';input.dispatchEvent(new dom.window.Event('input'));
  await dialog.querySelector('form').onsubmit({preventDefault(){}});
  assert.deepEqual(updates,{'Site ID X Y':'CD-26-021'});
 }finally{dom.window.close();delete globalThis.document;}
});
