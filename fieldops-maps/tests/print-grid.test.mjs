import test from 'node:test';
import assert from 'node:assert/strict';
import {mapGrid} from '../src/print-grid.js';

function fixture(bearing=0,scale=10000,lng=153){
 return {
  _printFrame:{width:600,height:400,bearing},
  getSize:()=>({x:800,y:800}),
  latLngToContainerPoint:([lat,lon])=>({x:400+(lon-lng)*scale,y:400-(lat+27)*scale}),
  containerPointToLatLng:([x,y])=>({lat:-27+(400-y)/scale,lng:lng+(x-400)/scale})
 };
}
test('grids are opt-in and edge ticks stop inside the map frame',()=>{
 const map=fixture();
 assert.equal(mapGrid(map,{}).markup,'');
 const {markup}=mapGrid(map,{grid:'ticks',gridDegrees:.01});
 assert.match(markup,/M300 400v-10/);
 assert.match(markup,/M0 200h10/);
 assert.match(markup,/153.00°E/);
 assert.match(markup,/27.00°S/);
 assert.doesNotMatch(markup,/L\d/);
});
test('rotation clips lines to the frame and can hide all coordinate labels',()=>{
 const {markup}=mapGrid(fixture(45),{grid:'lines',gridDegrees:.01,gridLabels:false});
 assert.match(markup,/M100 400L500 0/);
 assert.doesNotMatch(markup,/text|NaN|Infinity/);
 for(const [,x,y] of markup.matchAll(/[ML]([\d.-]+) ([\d.-]+)/g)){
  assert.ok(Number(x)>=0&&Number(x)<=600&&Number(y)>=0&&Number(y)<=400);
 }
});
test('local UTM grid uses centre zone and correct false easting, including rotated frames',()=>{
 for(const angle of [0,35,90,180]){
  const grid=mapGrid(fixture(angle),{grid:'lines',gridMetres:1000,gridSystem:'utm'});
  assert.match(grid.info,/UTM 56S .*1000 m/);
  assert.match(grid.markup,/500000 E/);
  assert.doesNotMatch(grid.markup,/NaN|Infinity/);
 }
 assert.match(mapGrid(fixture(0,5),{grid:'lines',gridSystem:'utm'}).info,/Zoom in/);
});
test('spacing adjusts for scale, handles wrapped longitude and caps excessive detail',()=>{
 const normal=mapGrid(fixture(0,10000,181),{grid:'lines'});
 assert.match(normal.markup,/179.\d+°W/);
 const dense=mapGrid(fixture(0,100),{grid:'lines',gridDegrees:.0001});
 assert.match(dense.info,/automatic/);
 assert.ok(dense.markup.length<20000);
});
