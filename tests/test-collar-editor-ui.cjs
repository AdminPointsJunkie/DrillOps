const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {JSDOM}=require('../fieldops-maps/node_modules/jsdom');
const base=path.join(__dirname,'../docs/workspace'),dom=new JSDOM(fs.readFileSync(path.join(base,'panels/borehole-library.html'),'utf8'),{url:'https://www.drillops.com.au/data.html',runScripts:'outside-only'}),w=dom.window;
w.API='https://api.example';w.AbortSignal=global.AbortSignal;
const columns=['Borehole','Hole category','Site','Campaign','Easting','Checks','Basemap updated'],requests=[];
let fail=false,revision=1;
const token=()=>String(revision).padStart(64,'0');
const records=['IB458','SIS01V'].map((hole,i)=>({fields:{Borehole:hole,'Hole category':i?'SIS':'Exploration',Site:'Ironbark No.1',Campaign:'2026',Easting:100,Checks:'1 field differences'},conflicts:{Easting:[{value:100,source:'1Point'},{value:101,source:'Plan'}]},sources:[],provenance:{Easting:'1Point'},editable_columns:['Easting','Hole category'],cell_tokens:{Easting:token(),'Hole category':token()},writable:true,row_token:token(),saved_columns:{},removed:false}));
records.forEach(r=>{r.editable_columns.push('Basemap updated');r.cell_tokens['Basemap updated']=token();});
w.fetch=async(url,opts={})=>{
 const u=new URL(url);requests.push({url,opts});
 if(opts.method==='PATCH'){
  if(fail)return {ok:false,json:async()=>({detail:'This cell changed. Refresh before saving.'})};
  const body=JSON.parse(opts.body),row=records.find(r=>r.fields.Borehole===body.borehole);revision++;
  if(u.pathname.endsWith('/row'))row.removed=body.removed;
  else {row.fields[body.column]=body.column==='Easting'?Number(body.value):body.value;delete row.conflicts[body.column];row.fields.Checks=Object.keys(row.conflicts).length?'1 field differences':'';row.saved_columns[body.column]={value:body.value,revision};}
  row.row_token=token();Object.keys(row.cell_tokens).forEach(k=>row.cell_tokens[k]=token());
  return {ok:true,json:async()=>({value:body.value,revision,row_token:row.row_token})};
 }
 const p=u.searchParams,rows=records.filter(r=>r.removed===(p.get('removed')==='true')).filter(r=>p.get('category')==='without-sis'?r.fields['Hole category']!=='SIS':!p.get('category')||r.fields['Hole category']===p.get('category')).filter(r=>p.get('differences')!=='true'||r.fields.Checks);
 return {ok:true,json:async()=>JSON.parse(JSON.stringify({rows,columns,field_options:{'Basemap updated':['','Yes','No','Not applicable']},total:rows.length,campaigns:[],summary:{holes:records.filter(r=>!r.removed).length,differences:rows.filter(r=>Object.keys(r.conflicts).length).length,without_header:0}}))};
};
w.eval(fs.readFileSync(path.join(base,'borehole-collars.js'),'utf8'));
const el=id=>w.document.getElementById('mc-'+id),tick=()=>new Promise(r=>setTimeout(r,30));
const change=(id,value)=>{el(id).value=value;el(id).dispatchEvent(new w.Event('change'));};
const cell=col=>el('rows').querySelector('[data-cell="0"][data-column="'+columns.indexOf(col)+'"]');
const open=col=>cell(col).dispatchEvent(new w.MouseEvent('dblclick',{bubbles:true}));
const key=(target,key)=>target.dispatchEvent(new w.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
(async()=>{
 await w.loadMasterCollars();assert.equal(el('rows').querySelectorAll('tr').length,1);assert.match(requests.at(-1).url,/category=without-sis/);
 open('Campaign');assert.equal(el('rows').querySelector('input'),null);
 open('Easting');let input=cell('Easting').querySelector('input');input.value='123';key(input,'Escape');assert.equal(cell('Easting').textContent,'100');assert(!requests.some(r=>r.opts.method==='PATCH'));
 fail=true;open('Easting');input=cell('Easting').querySelector('input');input.value='101';key(input,'Enter');await tick();assert.match(el('save-status').textContent,/cell changed/);assert(cell('Easting').querySelector('input'));key(cell('Easting').querySelector('input'),'Escape');fail=false;
 open('Easting');input=cell('Easting').querySelector('input');input.value='102';key(input,'Enter');await tick();assert.equal(cell('Easting').textContent,'102');assert(!cell('Easting').classList.contains('mc-difference'));assert.match(el('save-status').textContent,/differences and counts refreshed/);assert.equal(el('summary').querySelectorAll('strong')[1].textContent,'0');assert(!requests.at(-1).opts.method);
 open('Basemap updated');const status=cell('Basemap updated').querySelector('select');assert.deepEqual([...status.options].map(o=>o.value),['','Yes','No','Not applicable']);status.value='Yes';key(status,'Tab');await tick();assert.equal(cell('Basemap updated').textContent,'Yes');assert(!requests.at(-1).opts.method);
 // Reconciliation removes a resolved row from a review-only view.
 records[0].conflicts={Easting:[{value:103,source:'Plan'}]};records[0].fields.Checks='1 field differences';el('differences').checked=true;await w.loadMasterCollars();open('Easting');key(cell('Easting').querySelector('input'),'Enter');await tick();assert.match(el('rows').textContent,/No boreholes/);el('differences').checked=false;await w.loadMasterCollars();
 el('rows').querySelector('[data-remove]').click();await tick();assert.match(el('rows').textContent,/No boreholes/);assert.equal(el('undo').hidden,false);assert.equal(records.length,2);el('undo').click();await tick();assert.match(el('rows').textContent,/IB458/);
 el('rows').querySelector('[data-remove]').click();await tick();el('removed').checked=true;await w.loadMasterCollars();assert.match(el('rows').querySelector('[data-remove]').getAttribute('aria-label'),/Restore/);el('rows').querySelector('[data-remove]').click();await tick();assert.match(el('rows').textContent,/No boreholes/);el('removed').checked=false;await w.loadMasterCollars();
 open('Hole category');const select=cell('Hole category').querySelector('select');select.value='SIS';key(select,'Enter');await tick();assert.match(el('rows').textContent,/No boreholes/);change('category','SIS');await tick();assert.equal(el('rows').querySelectorAll('tr').length,2);
 console.log('PASS collar editing: keyboard, cancel, stale-save recovery, refresh, resolved highlights/counts/filter membership, category filter, remove, Undo and restore.');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>dom.window.close());
