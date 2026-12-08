import test from 'node:test';
import assert from 'node:assert/strict';
import {canonicalEmptyBlocks} from '../engine/cad-empty-blocks.mjs';
import {verifyCadPatch} from '../engine/cad-collar-patch.mjs';

const record = (kind, pairs) => ['0', kind, ...pairs.flat()].join('\n') + '\n';
const section = (name, content) => '0\nSECTION\n2\n' + name + '\n' + content + '0\nENDSEC\n';
function fixture({ids = ['A10','A11','A12'], name = '*U72', middle = '', extra = '', owner, flags = '1', layer = '0', base = '0.0', definitionExtra = []} = {}) {
  const definition = record('BLOCK_RECORD', [[5,ids[0]],[330,'1'],[100,'AcDbSymbolTableRecord'],[100,'AcDbBlockTableRecord'],[2,name],[340,'0'],[70,'0'],[280,'1'],[281,'0'],...definitionExtra]);
  const start = record('BLOCK', [[5,ids[1]],[330,owner || ids[0]],[100,'AcDbEntity'],[8,layer],[100,'AcDbBlockBegin'],[2,name],[70,flags],[10,base],[20,'0.0'],[30,'0.0'],[3,name],[1,'']]);
  const end = record('ENDBLK', [[5,ids[2]],[330,owner || ids[0]],[100,'AcDbEntity'],[8,'0'],[100,'AcDbBlockEnd']]);
  return section('TABLES',definition) + section('BLOCKS',start + middle + end) + section('ENTITIES',record('POINT',[[5,'B10'],[8,'Collars'],[10,'10'],[20,'20'],[30,'30']])) + extra + '0\nEOF\n';
}
const newer = {ids:['C10','C11','C12']};

test('only isolated empty anonymous container handles are canonicalized', () => {
  const before = fixture(), after = fixture(newer), result = canonicalEmptyBlocks(before, after);
  assert.equal(result.normalizedCount, 1); assert.equal(result.beforeText, before); assert.equal(result.afterText, before);
  assert.deepEqual(result.normalizedBlocks[0], {name:'*U72',beforeHandles:['A10','A11','A12'],afterHandles:['C10','C11','C12']});
  assert.equal(canonicalEmptyBlocks(before, before).normalizedCount, 0);
});

test('POINT handles and named block handles are never normalized', () => {
  const before = fixture({name:'A_NAMED_BLOCK'}), after = fixture({...newer,name:'A_NAMED_BLOCK'}).replace('5\nB10\n','5\nB11\n');
  const result = canonicalEmptyBlocks(before, after); assert.equal(result.normalizedCount,0); assert.equal(result.afterText,after);
  const changedPoint = fixture(newer).replace('5\nB10\n','5\nB11\n');
  assert.match(canonicalEmptyBlocks(fixture(),changedPoint).afterText,/5\nB11\n/);
});

test('geometry, base point, layer, flag and owner changes refuse normalization', () => {
  const geometry = record('LINE',[[5,'D10'],[8,'0'],[10,'1'],[20,'2'],[11,'3'],[21,'4']]);
  for (const change of [{middle:geometry},{base:'1.0'},{layer:'Other'},{flags:'3'},{owner:'ABCD'},{definitionExtra:[[280,'0']]}]) {
    assert.throws(() => canonicalEmptyBlocks(fixture(),fixture({...newer,...change})),/geometry|non-handle|ordinary anonymous|owner/);
  }
  assert.throws(() => canonicalEmptyBlocks(fixture({middle:geometry}),fixture({...newer,middle:geometry})),/contains geometry/);
});

test('all-section pointer, XData and name references prevent normalization', () => {
  for (const code of [320,330,340,350,360,390,480,481,1005]) {
    const oldExtra = section('OBJECTS',record('XRECORD',[[5,'E10'],[code,'A10']]));
    const newExtra = section('OBJECTS',record('XRECORD',[[5,'E10'],[code,'C10']]));
    assert.throws(() => canonicalEmptyBlocks(fixture({extra:oldExtra}),fixture({...newer,extra:newExtra})),/external handle/);
  }
  for (const kind of ['INSERT','DIMENSION','DICTIONARY']) {
    const extra = section('OBJECTS',record(kind,[[5,'E10'],[2,'*U72']]));
    assert.throws(() => canonicalEmptyBlocks(fixture({extra}),fixture({...newer,extra})),/external name/);
  }
  const header = section('HEADER','9\n$DIMBLK\n340\nC10\n');
  assert.throws(() => canonicalEmptyBlocks(fixture(),fixture({...newer,extra:header})),/external handle/);
});

test('duplicate and stale handle reuse is rejected across the whole drawing', () => {
  for (const id of ['A10','A11','A12','C10','C11','C12']) {
    const extra = section('OBJECTS',record('XRECORD',[[5,id],[1,'unrelated']]));
    assert.throws(() => canonicalEmptyBlocks(fixture(),fixture({...newer,extra})),/reused|unique/);
  }
  const after = fixture({...newer,ids:['C10','C10','C12']});
  assert.throws(() => canonicalEmptyBlocks(fixture(),after),/owner/);
});

test('duplicate names and deleted blocks remain visible to strict drawing comparison', () => {
  const before=fixture(), duplicate=fixture(newer).replace('0\nEOF\n',section('BLOCKS',record('BLOCK',[[5,'E10'],[2,'*U72']]))+'0\nEOF\n');
  assert.equal(canonicalEmptyBlocks(before,duplicate).normalizedCount,0);
  const missing = section('ENTITIES',record('POINT',[[5,'B10']]))+'0\nEOF\n';
  assert.equal(canonicalEmptyBlocks(before,missing).normalizedCount,0);
});

test('invalid DXF pair structure cannot receive preservation approval', () => {
  assert.throws(() => canonicalEmptyBlocks(fixture(),fixture()+'10\n'),/incomplete/);
  assert.throws(() => canonicalEmptyBlocks(fixture(),fixture().replace('10\n10\n','invalid\n10\n')),/invalid DXF/);
});

test('integrated CAD comparison preserves POINT identities and all BLOCK_RECORD metadata', () => {
  const before=fixture(),after=fixture(newer),proof=verifyCadPatch(before,after,[]);
  assert.equal(proof.emptyAnonymousContainersNormalized,1);assert.equal(proof.unrelatedEntitiesVerified,true);
  assert.throws(() => verifyCadPatch(before,after.replace('5\nB10\n','5\nB11\n'),[]),/outside/);
  const changedLayout=fixture().replace('340\n0\n','340\nABCD\n');
  assert.throws(() => verifyCadPatch(before,changedLayout,[]),/outside/);
  const namedBefore=fixture({name:'A_NAMED_BLOCK'}),namedAfter=fixture({...newer,name:'A_NAMED_BLOCK'});
  assert.throws(() => verifyCadPatch(namedBefore,namedAfter,[]),/outside/);
});
