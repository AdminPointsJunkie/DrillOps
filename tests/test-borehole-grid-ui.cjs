const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {JSDOM}=require(process.env.DRILLOPS_JSDOM_PATH||'../fieldops-maps/node_modules/jsdom');
const base=path.join(__dirname,'../docs/workspace');
const dom=new JSDOM(fs.readFileSync(path.join(base,'panels/borehole-library.html'),'utf8')+fs.readFileSync(path.join(base,'panels/data-imports.html'),'utf8'),{runScripts:'outside-only',url:'https://www.drillops.com.au/project.html'});
const w=dom.window;w.API='https://api.drillops.com.au';w.triggerPageLoad=()=>{};w.drawerNav=()=>w.loadDataImports();
w.HTMLDialogElement.prototype.showModal=function(){this.open=true};w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'))};
const record={import_id:'00000000-0000-4000-a000-000000000001',source_row:2,fields:{Borehole:'CD1',HoleSize:96,Comments:'<script>bad</script>',Blank:null},revisions:{}};
let requests=[],conflict=false,exportFailure=false,downloads=[],exportGate=null;
w.URL.createObjectURL=()=> 'blob:test';w.URL.revokeObjectURL=()=>{};
w.HTMLAnchorElement.prototype.click=function(){downloads.push(this.download)};
w.fetch=async(url,options={})=>{requests.push({url,options});
 if(new URL(url).pathname.endsWith('/imports'))return {ok:true,json:async()=>[]};
 if(new URL(url).pathname.endsWith('/values'))return {ok:true,json:async()=>({values:[{value:'',count:2},{value:'96',count:15}],total:2,source:'existing_library_values'})};
 if(new URL(url).pathname.endsWith('/export-workbook')){if(exportGate)await exportGate;return exportFailure?{ok:false,json:async()=>({detail:'Export denied'})}:{ok:true,blob:async()=>new w.Blob(['Borehole,HoleSize\r\nCD1,96']),headers:{get:()=>"attachment; filename*=UTF-8''CDOWNS%20-%20DrillOps.xlsx"}};}
 if(new URL(url).pathname.endsWith('/cells')){if(conflict)return {ok:false,json:async()=>({detail:'Nothing pasted. This cell changed.'})};return {ok:true,json:async()=>({saved:JSON.parse(options.body).cells.length})};}
 if(options.method==='PATCH'){const b=JSON.parse(options.body);if(conflict)return {ok:false,json:async()=>({detail:'This cell changed. Refresh before editing again.'})};record.fields[b.column]=b.value;record.revisions[b.column]=(record.revisions[b.column]||0)+1;return {ok:true,json:async()=>({value:b.value,revision:record.revisions[b.column]})};}
 return {ok:true,json:async()=>({columns:['Borehole','HoleSize','Comments','Blank'],rows:[{...structuredClone(record),source_row:2+Number(new URL(url).searchParams.get("offset")||0)}],total:150,writable_imports:[record.import_id],counts:{'Borehole Header':150,Drilling:90}})};
};
w.eval(fs.readFileSync(path.join(base,'project-sites.js'),'utf8'));
w.eval(fs.readFileSync(path.join(base,'borehole-library.js'),'utf8'));
const el=id=>w.document.getElementById('bl-'+id),wait=()=>new Promise(r=>setTimeout(r,25));
(async()=>{
 await w.loadBoreholeLibrary();assert.equal(el('sheet-tabs').querySelectorAll('button').length,10);
 assert.equal(el('grid-head').querySelectorAll('input').length,4);assert.equal(el('rows').querySelectorAll('td').length,4);assert.equal(el('rows').querySelectorAll('script').length,0);
 assert.equal(el('rows').querySelectorAll('[data-hole]').length,0);
 el('grid-head').querySelector('[data-sort="1"]').click();await wait();assert.match(requests.at(-1).url,/sort=HoleSize/);assert.match(requests.at(-1).url,/direction=asc/);
 const filter=el('grid-head').querySelector('[data-filter="2"]');filter.value='needle';filter.dispatchEvent(new w.Event('input',{bubbles:true}));await new Promise(r=>setTimeout(r,350));assert.equal(JSON.parse(new URL(requests.at(-1).url).searchParams.get('filters')).Comments,'needle');
 let cell=el('rows').querySelector('[data-col="1"]');cell.dispatchEvent(new w.MouseEvent('dblclick',{bubbles:true}));await wait();let input=cell.querySelector('input');assert.ok(input);input.value='101.6';input.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));await wait();assert.equal(cell.textContent,'101.6');assert.equal(JSON.parse(requests.at(-1).options.body).expected_revision,0);
 cell.dispatchEvent(new w.MouseEvent('dblclick',{bubbles:true}));await wait();input=cell.querySelector('input');input.value='999';input.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));await wait();assert.equal(cell.textContent,'101.6');
 cell.dispatchEvent(new w.MouseEvent('dblclick',{bubbles:true}));await wait();input=cell.querySelector('input');input.value='150';conflict=true;input.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));await wait();assert.match(el('message').textContent,/cell changed/);assert.ok(cell.querySelector('input'));assert.equal(input.disabled,false);input.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));conflict=false;
 el('sheet-tabs').querySelector('[data-sheet="Drilling"]').click();await wait();assert.equal(new URL(requests.at(-1).url).searchParams.get('sheet'),'Drilling');assert.equal(new URL(requests.at(-1).url).searchParams.get('filters'),'{}');
 await el('next').onclick();await wait();assert.equal(new URL(requests.at(-1).url).searchParams.get('offset'),'100');
 assert.equal(el('site').options.length,6);el('site').value='Carborough Downs';el('site').dispatchEvent(new w.Event('change'));await wait();assert.equal(new URL(requests.at(-1).url).searchParams.get('site'),'Carborough Downs');assert.equal(new URL(requests.at(-1).url).searchParams.has('project_id'),false);
 el('manage').click();await wait();assert.equal(el('import-dialog').tagName,'SECTION');assert.equal(el('import-site').value,'Carborough Downs');assert.equal(el('file').closest('.page').id,'page-data-imports');
 let releaseExport;exportGate=new Promise(resolve=>releaseExport=resolve);const exporting=el('export').onclick();assert.equal(el('export').textContent,'Exporting…');assert.equal(el('export').disabled,true);assert.equal(el('export').getAttribute('aria-busy'),'true');assert.equal(el('export-feedback').hidden,false);await wait();const beforeDuplicate=requests.length;await el('export').onclick();assert.equal(requests.length,beforeDuplicate);releaseExport();await exporting;exportGate=null;assert.match(el('export-status').textContent,/Download started/);assert.equal(el('export').textContent,'Export 1Point workbook');assert.equal(el('export').hasAttribute('aria-busy'),false);assert.equal(downloads.at(-1),'CDOWNS - DrillOps.xlsx');let exportQuery=new URL(requests.at(-1).url).searchParams;assert.equal(exportQuery.has('sheet'),false);assert.equal(exportQuery.get('site'),'Carborough Downs');assert.equal(exportQuery.has('offset'),false);assert.equal(exportQuery.has('filters'),false);assert.equal(el('export').disabled,false);
 exportFailure=true;await el('export').onclick();assert.match(el('message').textContent,/Export denied/);assert.match(el('export-status').textContent,/Export denied/);assert.equal(downloads.length,1);assert.equal(el('export').disabled,false);exportFailure=false;
 const paste=async(raw,col=1)=>{const target=el('rows').querySelector('[data-col="'+col+'"]'),event=new w.Event('paste',{bubbles:true,cancelable:true});Object.defineProperty(event,'clipboardData',{value:{getData:()=>raw}});target.dispatchEvent(event);await wait();};
 const batches=()=>requests.filter(r=>new URL(r.url).pathname.endsWith('/cells'));
 await paste('96\t"Line one\nLine two with ""quotes"""\t\r\n100\tsecond\tlast\r\n');
 let batch=JSON.parse(batches().at(-1).options.body).cells;assert.equal(batch.length,6);assert.equal(batch[1].value,'Line one\nLine two with "quotes"');assert.equal(batch[2].value,'');assert.equal(batch[3].value,'100');assert.equal(batch[3].source_row,3);assert.match(el('message').textContent,/Pasted 6 cells/);
 let n=batches().length;
 await paste('96\ttoo\twide\textra');assert.equal(batches().length,n);assert.match(el('message').textContent,/last column/);
 await paste('CD2',0);assert.equal(batches().length,n);assert.match(el('message').textContent,/read-only identity/);
 await paste('1\t2\n3');assert.equal(batches().length,n);assert.match(el('message').textContent,/rectangular/);
 await paste('1\n'.repeat(2001));assert.equal(batches().length,n);assert.match(el('message').textContent,/2,000/);
 await paste('1\n'.repeat(151));assert.equal(batches().length,n);assert.match(el('message').textContent,/last matching row/);
 conflict=true;await paste('97');assert.match(el('message').textContent,/Nothing pasted/);assert.equal(w.document.getElementById('page-borehole-library').inert,false);conflict=false;
 await paste('98');assert.match(el('message').textContent,/Pasted 1 cells/);
 el('value-column').value='HoleSize';el('value-column').dispatchEvent(new w.Event('change'));await wait();assert.equal(el('value-filter').disabled,false);assert.equal(el('value-filter').options.length,3);
 el('value-filter').value=JSON.stringify('96');el('value-filter').dispatchEvent(new w.Event('change'));await wait();
 const gridRequest=requests.filter(r=>new URL(r.url).pathname.endsWith('/grid')).at(-1);assert.deepEqual(JSON.parse(new URL(gridRequest.url).searchParams.get('filters')).HoleSize,{equals:'96'});
 let key=new w.KeyboardEvent('keydown',{key:'r',ctrlKey:true,bubbles:true,cancelable:true});el('rows').querySelector('[data-col="1"]').dispatchEvent(key);await wait();assert.equal(key.defaultPrevented,true);assert.equal(el('choice-dialog').open,true);assert.equal(el('choice-save').disabled,true);
 el('choice-values').selectedIndex=1;el('choice-values').dispatchEvent(new w.Event('change'));await el('choice-save').onclick();await wait();assert.equal(el('choice-dialog').open,false);assert.equal(record.fields.HoleSize,'96');
 key=new w.KeyboardEvent('keydown',{key:'r',ctrlKey:true,bubbles:true,cancelable:true});el('search').dispatchEvent(key);assert.equal(key.defaultPrevented,false);
 key=new w.KeyboardEvent('keydown',{key:'r',ctrlKey:true,bubbles:true,cancelable:true});el('rows').querySelector('[data-col="0"]').dispatchEvent(key);await wait();assert.equal(el('choice-dialog').open,false);assert.match(el('message').textContent,/read-only/);
 el('rows').querySelector('[data-col="1"]').dispatchEvent(new w.KeyboardEvent('keydown',{key:'r',ctrlKey:true,bubbles:true,cancelable:true}));await wait();conflict=true;el('choice-values').selectedIndex=1;el('choice-values').dispatchEvent(new w.Event('change'));await el('choice-save').onclick();assert.equal(el('choice-dialog').open,true);assert.match(el('choice-message').textContent,/cell changed/);conflict=false;el('choice-close').click();
 if(process.env.GRID_PREVIEW_DIR){fs.mkdirSync(process.env.GRID_PREVIEW_DIR,{recursive:true});fs.writeFileSync(path.join(process.env.GRID_PREVIEW_DIR,'index.html'),'<!doctype html><meta charset="utf-8"><style>body{font:12px Arial;margin:12px}'+fs.readFileSync(path.join(base,'tracking.css'),'utf8')+fs.readFileSync(path.join(base,'borehole-library.css'),'utf8')+'</style>'+w.document.body.innerHTML);}
 console.log('Spreadsheet UI passed: all tabs/columns, search/filter/sort, double-click edit, save, Escape, conflict recovery and pagination.');dom.window.close();
})().catch(e=>{console.error(e);dom.window.close();process.exitCode=1});
