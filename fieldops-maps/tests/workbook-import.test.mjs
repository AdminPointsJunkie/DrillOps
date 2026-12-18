import test from 'node:test';
import assert from 'node:assert/strict';
import XLSX from 'xlsx';
import {JSDOM} from 'jsdom';
import {unzipSync,zipSync,strToU8} from 'fflate';
import {workbookSources,guessPlacement,validateChoice,restoreTable,linkedColumns} from '../src/workbook.js';
import {planJoin} from '../src/workbook-join.js';
import {prepareLayer,rememberDrop} from '../src/workbook-import.js';
import {readSheets} from '../src/spreadsheet-link.js';
import {draftLayers} from '../src/draft-projects.js';

function fixture(){
 const book=XLSX.utils.book_new();
 XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([['Report'],['Other','Hole_ID','Depth'],['Private','H1',12],['Private','H2',16],['Total','',28]]),'Register');
 XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([['ID','Longitude','Latitude'],['P1',150,-26]]),'Pins');
 const files=unzipSync(XLSX.write(book,{bookType:'xlsx',type:'buffer'}));
 files['xl/worksheets/_rels/sheet1.xml.rels']=strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/table" Target="../tables/table1.xml"/></Relationships>');
 files['xl/tables/table1.xml']=strToU8('<table xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" name="Collars" displayName="Collars" ref="B2:C5" totalsRowCount="1"/>');
 return new File([zipSync(files)],'Test.xlsx');
}
test('worksheet picker finds named Excel tables, uses the header offset and omits adjacent cells and totals',async t=>{
 const dom=new JSDOM();
 globalThis.DOMParser=dom.window.DOMParser;t.after(()=>{delete globalThis.DOMParser;dom.window.close();});
 const file=fixture(),sources=await workbookSources(file);
 assert.deepEqual(sources.map(s=>s.label),['Register','Collars','Pins']);
 assert.deepEqual(sources[0].read(2).fields,['Other','Hole_ID','Depth']);
 const data=sources[1].read();
 assert.deepEqual(data.rows,[{Hole_ID:'H1',Depth:12},{Hole_ID:'H2',Depth:16}]);
 assert.deepEqual((await readSheets(file,{sheet:'Register',header:2,table:'Collars'}))[0].rows,data.rows);
 await assert.rejects(readSheets(file,{sheet:'Register',header:2,table:'Removed'}),/missing/);
 assert.equal(guessPlacement(data.fields).mode,'table');
 assert.equal(guessPlacement(sources[2].read().fields).crs,'EPSG:4326');
});
test('plain table survives a draft load with no coordinates and no original file',async()=>{
 const data=(await workbookSources(new File(['ID,Status\nA,busy\nB,clear'],'test.csv')))[0].read();
 const table=await prepareLayer({data,options:{mode:'table',name:'Status'}},[]);
 assert.equal(table.fc.features[0].geometry,null);assert.deepEqual(table.files,[]);
 const {fc,...persisted}=table;
 const db={from:()=>({select(){return this;},eq(){return this;},order(){return {data:[persisted]};}})};
 const [loaded]=await draftLayers(db,{id:'A'},{cache:{generation:0}});
 assert.deepEqual(loaded.fc,fc);
 restoreTable(loaded);assert.deepEqual(loaded.fc,fc);
});
test('join plans updates on the original features and live links only spreadsheet attributes',async()=>{
 const data={fields:['Hole_ID','State'],rows:[{Hole_ID:'A',State:'Done'}]};
 const features=[{id:17,type:'Feature',properties:{ID:'A',notes:'Keep',_fieldmaps_files:[{}]},geometry:{type:'Point',coordinates:[150,-27]}}];
 const layers=[{id:'one',fc:{type:'FeatureCollection',features}}];
 const options={mode:'join',target:'one',rowKey:'Hole_ID',featureKey:'ID',live:true,name:'Status'};
 validateChoice(data,options,layers);
 const result=planJoin(layers[0],data,options);
 assert.equal(result.fc.features[0].properties.State,'Done');
 assert.deepEqual(result.fc.features[0].properties._fieldmaps_files,[{}]);
 assert.equal(result.fc.features[0].id,17);
 assert.equal(features[0].properties.State,undefined);
 assert.deepEqual(result.columns,[['State','State']]);
});
test('ordinary copies accept repeated IDs, live mode rejects them, invalid points need explicit skipping',()=>{
 const data={fields:['ID','X','Y','Status'],rows:[{ID:'A',X:149,Y:-27},{ID:'A',X:'',Y:1}]};
 const options={mode:'table',name:'A',key:'ID'};
 validateChoice(data,options,[]);
 assert.throws(()=>validateChoice(data,{...options,live:true},[]),/unique/);
 const xy={...options,x:'X',y:'Y',mode:'coordinates',crs:'EPSG:4326'};
 assert.throws(()=>validateChoice(data,xy,[]),/invalid coordinate/);
 validateChoice(data,{...xy,skipInvalid:true},[]);
 assert.deepEqual(linkedColumns(data,xy),[['Status','Status']]);
});
test('drop captures file handles during the event, without requiring file access to import a copy',()=>{
 const file=fixture();let requested=false;
 const files=rememberDrop({files:[file],items:[{kind:'file',getAsFileSystemHandle(){requested=true;return Promise.reject(Error('unavailable'));}}]});
 assert.ok(requested);assert.equal(files[0],file);
});
