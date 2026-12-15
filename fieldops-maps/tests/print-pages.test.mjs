import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {renderPageList} from '../src/print-pages.js';
import {installPrintSplitter} from '../src/print-splitter.js';

test('page names commit on Enter or blur and cancel on Escape, even after reordering',()=>{
 const dom=new JSDOM('<aside><div></div></aside>');
 const doc=dom.window.document,host=doc.querySelector('div');
 const pages=['First','Second','Third'].map(name=>({name})),page=pages[1];
 const saved=[];
 const persist=()=>saved.push(pages.map(p=>p.name));
 renderPageList(host,pages,page,{persist,rename(name){page.name=name;persist();}});
 const get=s=>host.querySelector(s);
 const edit=(name,key)=>{
  get('[data-rename]').click();const input=get('input');input.value=name;
  if(key)input.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key}));
  else input.blur();
 };
 edit(' Cancel ','Escape');edit('  ','Enter');
 assert.equal(page.name,'Second');
 edit('  A & B  ','Enter');
 assert.equal(get('[aria-current] .print-page-name').textContent,'A & B');
 get('[data-move="-1"]').click();
 assert.equal(pages[0],page);
 assert.equal(get('[data-move="-1"]').disabled,true);
 edit('Revised');
 get('[data-move="1"]').click();get('[data-move="1"]').click();
 assert.equal(get('[data-move="1"]').disabled,true);
 assert.deepEqual(saved.at(-1),['First','Third','Revised']);
 assert.equal(saved.length,5);
 dom.window.close();
});

test('the two keyboard splitters resize independently, reset and remember width',()=>{
 const dom=new JSDOM('<main><button class="print-pages-toggle"></button><div class="print-body"><div class="print-pages-splitter"></div><div class="print-stage"></div><div class="print-settings-splitter"></div></div></main>',{url:'https://example.com'});
 const root=dom.window.document.querySelector('main'),body=root.querySelector('.print-body');
 Object.defineProperty(body,'clientWidth',{value:1200});
 dom.window.ResizeObserver=class{observe(){}};
 const storage=dom.window.localStorage;
 const left=root.querySelector('.print-pages-splitter'),right=root.querySelector('.print-settings-splitter');
 const width=panel=>Number(panel.getAttribute('aria-valuenow'));
 const press=(panel,key)=>panel.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key}));
 installPrintSplitter(root,()=>{});
 const initial=width(left),settings=width(right);
 press(left,'ArrowRight');assert.equal(width(left),initial+10);assert.equal(width(right),settings);
 press(right,'ArrowLeft');assert.equal(width(right),settings+10);
 assert.equal(storage.getItem('fieldmaps-print-pages-width'),String(initial+10));
 press(left,'Home');assert.equal(width(left),168);
 left.ondblclick();assert.equal(width(left),initial);
 root.querySelector('button').click();assert.equal(body.classList.contains('pages-open'),false);
 dom.window.close();
});
