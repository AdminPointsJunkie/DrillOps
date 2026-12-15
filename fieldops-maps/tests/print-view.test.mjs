import test from 'node:test';
import assert from 'node:assert/strict';
import {legendLayersInView,legendEntries,legendSVG} from '../src/print-cartography.js';

function frame(bearing=0,offset=0){
 return {_printFrame:{width:100,height:60,bearing},getSize:()=>({x:100,y:60}),
  latLngToContainerPoint:([lat,lng])=>({x:lng-offset,y:lat})};
}
const point=(x,y,status)=>({properties:{status},geometry:{type:'Point',coordinates:[x,y]}});
const classes=['Complete','Planned','Other'].map(label=>({key:'string:'+label,label}));
const sites={name:'Sites',id:'sites',kind:'vector',metadata:{style:{rules:{mode:'categorized',field:'status',classes}}},
 fc:{features:[point(10,20,'Complete'),point(30,30,'Complete'),point(130,30,'Planned'),point(220,45,null)]}};

test('map legends track the linked frame and preserve labels, IDs, counts and visibility',()=>{
 const original=structuredClone(sites);
 const layers=map=>legendLayersInView([sites],map);
 const left=layers(frame()),right=layers(frame(0,100));
 assert.deepEqual(legendEntries(left[0]).map(e=>[e.key,e.count]),[['sites:0',2]]);
 assert.deepEqual(legendEntries(right[0]).map(e=>[e.key,e.count]),[['sites:1',1]]);
 assert.deepEqual(legendEntries(layers(frame(0,200))[0]).map(e=>e.key),['sites:other']);
 const item={showCounts:true,entryLabels:{'sites:1':'Next season'}};
 assert.match(legendSVG(right,item,400,300).markup,/Next season \(1\)/);
 assert.doesNotMatch(legendSVG(right,{...item,hiddenEntries:['sites:1']},400,300).markup,/Sites|Next season/);
 assert.match(legendSVG(left,{...item,collapsed:true},400,300).markup,/Sites \(2\)/);
 assert.equal(layers(frame(0,300)).length,0);
 assert.deepEqual(sites,original);
});

test('rotated map, crossing lines, surrounding polygons, holes, multi-geometries and rasters',()=>{
 const visible=(geometry,map=frame())=>legendLayersInView([{fc:{features:[{geometry}]}}],map).length===1;
 const pointAt=(x,y)=>point(x,y).geometry;
 assert.equal(visible(pointAt(95,2)),true);
 assert.equal(visible(pointAt(95,2),frame(45)),false);
 assert.equal(visible(pointAt(50,30),frame(135)),true);
 assert.equal(visible({type:'LineString',coordinates:[[-20,30],[120,30]]}),true);
 assert.equal(visible({type:'LineString',coordinates:[[-20,10],[5,-20]]}),false);
 const ring=[[-50,-50],[150,-50],[150,110],[-50,110],[-50,-50]];
 const hole=[[-10,-10],[-10,70],[110,70],[110,-10],[-10,-10]];
 assert.equal(visible({type:'Polygon',coordinates:[ring]}),true);
 assert.equal(visible({type:'Polygon',coordinates:[ring,hole]}),false);
 assert.equal(visible({type:'MultiPolygon',coordinates:[[ring]]}),true);
 assert.equal(visible({type:'GeometryCollection',geometries:[pointAt(-1,5),{type:'MultiPoint',coordinates:[[110,22],[0,50]]}]}),true);
 const rasters=[[110,10,120,25],[-30,-10,12,12]].map((bounds,id)=>({id,bounds,kind:'raster'}));
 assert.deepEqual(legendLayersInView(rasters,frame()).map(r=>r.id),[1]);
});
