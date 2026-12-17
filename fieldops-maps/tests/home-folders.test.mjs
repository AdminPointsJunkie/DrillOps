import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {installProjectHome} from '../src/project-home.js';

const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
const folder={id:'f',name:'Exploration & survey',maps:['a','b']};
function home(t,rpc){
 const dom=new JSDOM('<div id="app"></div>',{url:'https://example.test/maps/'}),prior=globalThis.document;
 globalThis.document=dom.window.document;
 t.after(()=>{globalThis.document=prior;dom.window.close();});
 dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
 dom.window.HTMLDialogElement.prototype.close=function(){this.dispatchEvent(new dom.window.Event('close'));};
 const state={user:{id:'u'},workspace:{id:'w',name:'Test project',role:'admin'},admin:true,canCreate:true,
  projects:[{id:'a',name:'Holes'},{id:'b',name:'Roads'},{id:'c',name:'Tracks'}]};
 const calls=[],created=[];
 const ui=installProjectHome({getState:()=>state,onResume(){},onNew:dest=>created.push(dest),onRefresh:async()=>{},
  previewDb:{rpc:(name,args)=>{assert.equal(name,'fieldmaps_folders');calls.push(args);return rpc(args);}},
  previews:{load:async()=>new Map()}});
 const q=selector=>document.querySelector(selector);
 const cards=()=>Array.from(document.querySelectorAll('button[data-project]'),el=>el.dataset.project);
 const search=value=>{const input=q('[data-home-search]');input.value=value;input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));};
 const submit=()=>q('dialog form').onsubmit({preventDefault(){}});
 ui.openMaps();
 return {ui,state,q,cards,search,submit,calls,created};
}

test('All maps groups filed maps, searches across folders and passes the destination for new maps',async t=>{
 const {ui,q,cards,search,calls,created}=home(t,async()=>({data:[folder]}));
 await tick();
 assert.equal(calls.length,1);
 assert.deepEqual(cards(),['c']);
 assert.match(q('[data-folder-open]').textContent,/Exploration & survey.*2 maps/);
 assert.equal(q('[data-project-count]').textContent,'3 maps');
 search('holes');
 assert.deepEqual(cards(),['a']);
 assert.match(q('[data-project=a]').textContent,/Exploration & survey/);
 search('');
 q('[data-folder-open]').click();
 assert.deepEqual(cards(),['a','b']);
 search('Tracks');
 assert.deepEqual(cards(),[]);
 q('[data-new]').click();
 await ui.assignFolder(created[0],'new');
 assert.equal(calls.at(-1).p_folder,'f');
 assert.deepEqual(calls.at(-1).p_maps,['new']);
 q('[data-folder-root]').click();
 assert.deepEqual(cards(),['c']);
 q('[data-section=recent]').click();
 assert.deepEqual(cards(),['a','b','c']);
});

test('admin can organise several maps and delete the folder without deleting maps',async t=>{
 const {q,cards,calls,submit}=home(t,async args=>({data:args.p_action==='create'?[folder]:[]}));
 await tick();
 q('[data-create-folder]').click();
 q('[name=folderName]').value='  Exploration & survey  ';
 q('[value=a]').click();q('[value=b]').click();
 await submit();
 assert.deepEqual(calls.at(-1),{p_workspace:'w',p_action:'create',p_folder:null,p_name:folder.name,p_maps:['a','b'],p_remove:[]});
 assert.deepEqual(cards(),['c']);
 q('[data-folder-edit]').click();
 q('[data-delete-folder]').click();
 assert.match(q('dialog').textContent,/No maps will be deleted/);
 await submit();
 assert.equal(calls.at(-1).p_action,'delete');
 assert.equal(calls.at(-1).p_folder,'f');
 assert.deepEqual(cards(),['a','b','c']);
});

test('reducing access clears old folders immediately and viewers can browse without admin controls',async t=>{
 const {ui,state,q,cards}=home(t,async()=>({data:state.admin?[folder]:[{id:'public',name:'Shared',maps:['a']}]}));
 await tick();
 state.admin=state.canCreate=false;state.workspace.role='operator';
 state.projects=state.projects.filter(p=>p.id!=='b');
 ui.refresh();
 assert.equal(q('[data-folder-open]'),null);
 await tick();
 assert.match(q('[data-folder-open]').textContent,/Shared.*1 map/);
 assert.equal(q('[data-move-map],[data-folder-edit],[data-create-folder]'),null);
 q('[data-folder-open]').click();
 assert.deepEqual(cards(),['a']);
 assert.equal(q('[data-project]').draggable,false);
 assert.equal(q('[data-folder-edit]'),null);
});

test('a delayed response cannot restore another project’s folders, and failed reads leave maps accessible',async t=>{
 let respond;
 const {ui,state,q,cards}=home(t,args=>args.p_workspace==='w'?new Promise(resolve=>{respond=resolve;}):{error:{message:'offline'}});
 state.workspace.id='other';ui.refresh();
 await tick();
 respond({data:[folder]});await tick();
 assert.equal(q('[data-folder-open]'),null);
 assert.match(q('[data-home-error]').textContent,/Folders unavailable/);
 assert.deepEqual(cards(),['a','b','c']);
 assert.ok(q('[data-create-folder]').hidden);
});
