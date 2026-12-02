const assert=require('node:assert/strict');
const fs=require('node:fs');
const {JSDOM}=require('../fieldops-maps/node_modules/jsdom');
const base=__dirname+'/../';
const w=new JSDOM(fs.readFileSync(base+'docs/workspace/panels/boreholes.html','utf8'),{runScripts:'outside-only'}).window;
w.activeProgram='Exploration';w.activeProjectName='Ironbark';w.selectedClientId=()=>0;
w.boreholeMatchesActiveProgram=b=>b.program==='Exploration';
w.bhData=[{hole_id:'H1',project:'Ironbark',program:'Exploration',planned_year:'2026',site_name:'Ironbark No.1'},
 {hole_id:'H2',project:'Ironbark',program:'Exploration',planned_year:'2026'},
 {hole_id:'H3',project:'Other',program:'Exploration',planned_year:'2026',site_name:'Broadlea'}];
w.API='https://example.test';w.boreholePlanningContractor=()=> 'Company';w.toast=()=>{};let saved=0;
w.filterBoreholesByProject=()=>saved++;
w.eval(fs.readFileSync(base+'docs/workspace/project-sites.js','utf8'));
const runtime=fs.readFileSync(base+'docs/workspace/runtime.js','utf8');
w.eval(runtime.slice(runtime.indexOf('function currentFilteredBoreholes()'),runtime.indexOf('function filterBoreholesByProject()')));
const site=w.document.getElementById('bh-site-filter');
assert.equal(site.options.length,6);assert.equal(site.value,'');
assert.equal(w.currentFilteredBoreholes().length,2);
site.value='Ironbark No.1';assert.equal(w.currentFilteredBoreholes()[0].hole_id,'H1');
site.value='unassigned';assert.equal(w.currentFilteredBoreholes()[0].hole_id,'H2');
site.value='Broadlea';assert.equal(w.currentFilteredBoreholes().length,0,'site filter must not cross project scope');
w.document.getElementById('bh-body').innerHTML='<tr data-hole="H2"><td><select>'+w.ProjectSites.options('')+'</select></td></tr>';
const select=w.document.querySelector('#bh-body select');
(async()=>{
 let body;
 w.fetch=async(url,opts)=>{body=JSON.parse(opts.body);return {ok:true};};
 select.value='New Burton';await w.setBhSite(select);
 assert.equal(body.site_name,'New Burton');assert.equal(body.contractor,'Company');assert.equal(w.bhData[1].site_name,'New Burton');assert.equal(saved,1);
 w.fetch=async()=>({ok:false});select.value='Broadlea';await w.setBhSite(select);
 assert.equal(select.value,'New Burton');assert.equal(w.bhData[1].site_name,'New Burton');assert.equal(select.disabled,false);
 w.fetch=async(url,opts)=>{body=JSON.parse(opts.body);return {ok:true};};
 select.value='';await w.setBhSite(select);assert.equal(body.site_name,null);assert.equal(w.bhData[1].site_name,null);
 console.log('PASS planning sites: scoped filtering, assignment, clearing and failed-save recovery');w.close();
})().catch(e=>{console.error(e);process.exitCode=1;w.close();});
