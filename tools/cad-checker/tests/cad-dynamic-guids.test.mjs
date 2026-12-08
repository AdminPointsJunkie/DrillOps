import test from 'node:test';
import assert from 'node:assert/strict';
import {canonicalDynamicBlockGuids} from '../engine/cad-dynamic-guids.mjs';

const OLD='{157D8EBF-FEF0-B140-B180-30E59C98A738}',NEW='{5BD8271E-7AE9-4243-B5BB-3DD7E37EF94E}';
const record=(kind,pairs)=>['0',kind,...pairs.flat()].join('\n')+'\n';
const section=(name,text)=>'0\nSECTION\n2\n'+name+'\n'+text+'0\nENDSEC\n';
function fixture({guid=OLD,extra='',name='new block',trueName=name,handle='A10',root='F10',parameter='1.0',extraField=[],app='AcDbDynamicBlockGUID',extraApplication=[],objectExtra='',missingObject=false}={}){
  const definition=record('BLOCK_RECORD',[[5,handle],[102,'{ACAD_XDICTIONARY'],[360,root],[102,'}'],[330,'1'],[100,'AcDbSymbolTableRecord'],[100,'AcDbBlockTableRecord'],[2,name],[340,'0'],[70,'6'],[1001,'AcDbBlockRepETag'],[1070,'1'],[1071,'2'],[1001,'AcDbDynamicBlockTrueName'],[1000,trueName],[1001,app],[1000,guid],...extraField,...extraApplication]);
  const dictionary=record('DICTIONARY',[[5,'F10'],[330,'A10'],[3,'Parameter'],[350,'F11']]);
  const parameterRecord=record('BLOCKROTATIONPARAMETER',[[5,'F11'],[330,'F10'],[40,parameter]]);
  return section('TABLES',definition)+section('OBJECTS',dictionary+(missingObject?'':parameterRecord)+objectExtra)+section('ENTITIES',record('POINT',[[5,'B10'],[8,'Collars'],[10,'10'],[20,'20'],[30,'30']]))+extra+'0\nEOF\n';
}

test('one generated GUID is normalized only with exact identity and definition graph preservation',()=>{
  const before=fixture(),after=fixture({guid:NEW}),proof=canonicalDynamicBlockGuids(before,after);
  assert.equal(proof.beforeText,before);assert.equal(proof.afterText,before);assert.equal(proof.normalizedCount,1);
  assert.deepEqual(proof.normalizedBlocks,[{handle:'A10',name:'new block',definitionObjectsVerified:2}]);
  assert.equal(canonicalDynamicBlockGuids(before,before).normalizedCount,0);
});

test('malformed, duplicated, unrelated and multiple XData fields are not ignored',()=>{
  for(const options of [{guid:'not-a-guid'},{guid:NEW,extraField:[[1000,'extra']]},{guid:NEW,extraApplication:[[1001,'AcDbDynamicBlockGUID'],[1000,NEW]]},{guid:NEW,app:'OtherGUIDApplication'}]){
    assert.throws(()=>canonicalDynamicBlockGuids(fixture(),fixture(options)),/GUID|application/);
  }
  const before=fixture({app:'OtherGUIDApplication'}),after=fixture({app:'OtherGUIDApplication',guid:NEW});
  assert.equal(canonicalDynamicBlockGuids(before,after).afterText,after);
});

test('identity, ownership and non-GUID XData changes remain failures',()=>{
  for(const options of [{handle:'A11'},{name:'other'},{root:'F12'},{trueName:'wrong'}]){
    assert.throws(()=>canonicalDynamicBlockGuids(fixture(),fixture({guid:NEW,...options})),/identity|true name|non-GUID/);
  }
  const changed=fixture({guid:NEW}).replace('1071\n2\n','1071\n3\n');
  assert.throws(()=>canonicalDynamicBlockGuids(fixture(),changed),/non-GUID/);
});

test('dynamic actions, missing objects and duplicate graph handles cannot receive approval',()=>{
  for(const options of [{parameter:'2.0'},{missingObject:true},{objectExtra:record('XRECORD',[[5,'F11'],[1,'duplicate']])}]){
    assert.throws(()=>canonicalDynamicBlockGuids(fixture(),fixture({guid:NEW,...options})),/definition.*changed|missing or ambiguous/);
  }
  const changedOwner=fixture({guid:NEW}).replace('5\nF11\n330\nF10\n','5\nF11\n330\nF12\n');
  assert.throws(()=>canonicalDynamicBlockGuids(fixture(),changedOwner),/definition graph changed/);
});

test('external GUID strings are rejected in every section including stale and embedded references',()=>{
  for(const part of ['HEADER','OBJECTS','ENTITIES','ACDSDATA'])for(const value of [OLD,NEW,'prefix '+NEW.slice(1,-1).toLowerCase()+' suffix']){
    const extra=section(part,record('XRECORD',[[5,'D10'],[1000,value]]));
    assert.throws(()=>canonicalDynamicBlockGuids(fixture(),fixture({guid:NEW,extra})),/referenced outside/);
  }
});

test('binary GUID and split UTF-16 references are rejected',()=>{
  const compact=NEW.slice(1,-1).replaceAll('-',''),reverse=s=>s.match(/../g).reverse().join('');
  const littleEndian=reverse(compact.slice(0,8))+reverse(compact.slice(8,12))+reverse(compact.slice(12,16))+compact.slice(16);
  for(const token of [compact,littleEndian,Buffer.from(NEW.toLowerCase(),'utf16le').toString('hex')]){
    const at=Math.floor(token.length/2),extra=section('OBJECTS',record('ACAD_PROXY_OBJECT',[[5,'D10'],[311,token.slice(0,at)],[311,token.slice(at)]]));
    assert.throws(()=>canonicalDynamicBlockGuids(fixture(),fixture({guid:NEW,extra})),/external binary/);
  }
});

test('POINT handles and coordinates remain untouched by GUID normalization',()=>{
  const after=fixture({guid:NEW}).replace('5\nB10\n','5\nB11\n').replace('10\n10\n','10\n999\n');
  const result=canonicalDynamicBlockGuids(fixture(),after);
  assert.match(result.afterText,/5\nB11\n/);assert.match(result.afterText,/10\n999\n/);
});
