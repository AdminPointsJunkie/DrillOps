/* App boundaries and navigation. Authentication and project selection stay shared. */
const WORKSPACE_APP = document.body.dataset.workspaceArea || 'eos';
// Data retains existing Project access grants; page ownership is independent.
const WORKSPACE_PERMISSION_APP = WORKSPACE_APP==='data'?'project':WORKSPACE_APP;
let eosRawLogsEnabled=false;
function eosContractorListing(page){
 if(page==='day-rates')return 'day-rates';
 return ['importer','activities','report-calendar'].includes(page)?'imports':['app-home','reports','production'].includes(page)?'reports':'any';
}
function contractorsForApp(rows, field='name',listing='any'){
 const list=Array.isArray(rows)?rows:[];
 return WORKSPACE_APP==='eos'?list.filter(row=>{
  if(row.active===false||row[field]==='Company')return false;
  const imports=row.eos_imports_enabled!==false,reports=row.eos_reports_enabled!==false,dayRates=row.eos_day_rates_enabled===true;
  return listing==='imports'?imports:listing==='reports'?reports:listing==='day-rates'?dayRates:imports||reports||dayRates;
 }):list;
}
function eosPageAvailable(page,contractor=contractorByName(activeContractor)){
 const listing=eosContractorListing(page);
 return listing==='any'||contractorsForApp([contractor],'name',listing).some(c=>c.name===activeContractor);
}
function eosDefaultPage(){return ['app-home','day-rates','activities','settings'].find(page=>eosPageAvailable(page));}
function syncEosContractorNavigation(){
 if(WORKSPACE_APP!=='eos')return;
 syncContractorReportLabels();
 document.querySelectorAll('.drawer-nav-item,.app-local-nav a').forEach(el=>{
  const page=el.dataset.page||(el.getAttribute('href')?new URL(el.href).searchParams.get('view')||'app-home':'');
  if(page)el.hidden=!eosPageAvailable(page);
 });
}
const WORKSPACE_PAGES = {
 eos:['workspace-settings','reports','activities','report-calendar','time-register','day-rates','costing','rates','cost-contracts','importer','settings'],
 account:['workspace-settings','accounts-overview','invoices','accruals','reconciliation','claim-reconciliation','purchase-orders','contractors','importer'],
 project:['workspace-settings','project-dashboard','project-budgets','budget','boreholes','drilling-schedule','reports','admin'],
 data:['workspace-settings','borehole-library','data-imports','qaqc-dashboard','borehole-qaqc','project-registers','labs']
};
// Preserve bookmarks for the pages moved out of Project.
if(WORKSPACE_APP==='project'&&WORKSPACE_PAGES.data.includes(new URLSearchParams(location.search).get('view'))&&new URLSearchParams(location.search).get('view')!=='workspace-settings'){
 const target=new URL('./data.html',location.href);target.search=location.search;target.hash=location.hash;location.replace(target.href);
}
function workspacePageStorageKey(){return 'drillops_'+WORKSPACE_APP+'_page';}
function routeWorkspacePage(page){
 if(page==='production'){if(WORKSPACE_APP==='eos')drawerNav(document.querySelector('.drawer-nav-item[data-page="reports"]'));else window.location.assign('./eos.html?view=reports');return true;}
 if(WORKSPACE_APP==='eos'&&!eosPageAvailable(page)){
  const target=eosDefaultPage();
  if(target==='app-home')showAppHome();else drawerNav(document.querySelector('.drawer-nav-item[data-page="'+target+'"]'));
  return true;
 }
 if(page==='app-home'||WORKSPACE_PAGES[WORKSPACE_APP].includes(page))return false;
 const owner=Object.keys(WORKSPACE_PAGES).find(app=>WORKSPACE_PAGES[app].includes(page));
 if(owner){window.location.assign('./'+owner+'.html?view='+encodeURIComponent(page));return true;}
 return false;
}
function showAppHome(){
 if(routeWorkspacePage('app-home'))return;
 document.querySelectorAll('.page').forEach(node=>node.classList.toggle('active',node.id==='page-app-home'));
 document.getElementById('workspace-gate').classList.remove('open');
 document.body.classList.remove('workspace-locked');
 updateContractorSwitcherVisibility('app-home');
 if(WORKSPACE_APP==='eos'){syncEosRoute('app-home');triggerPageLoad('app-home');}
}
function openInitialAppPage(){
 let requested=new URLSearchParams(location.search).get('view');
 if(WORKSPACE_APP==='eos'&&requested==='lmp'){
  const contractor=CONTRACTORS.find(c=>window.isLmpContractor?.(c)&&c.active!==false&&c.eos_reports_enabled!==false);
  if(contractor){activeContractor=contractor.name;sessionStorage.setItem('drillops_contractor',activeContractor);}
  requested='reports';syncEosRoute('reports',true);
 }
 if(WORKSPACE_APP==='eos'&&requested==='production'){requested='reports';syncEosRoute('reports',true);}
 const page=WORKSPACE_PAGES[WORKSPACE_APP].includes(requested)?requested:({account:'accounts-overview',project:'project-dashboard',data:'borehole-library'}[WORKSPACE_APP]||'');
 if(page&&WORKSPACE_PAGES[WORKSPACE_APP].includes(page)){
  const button=document.querySelector('.drawer-nav-item[data-page="'+page+'"]');
  if(button)drawerNav(button);
 }else showAppHome();
}

function syncEosRoute(page,replace=false){
 if(WORKSPACE_APP!=='eos')return;
 const url=new URL('./eos.html',location.href);if(page!=='app-home')url.searchParams.set('view',page);
 if(url.pathname+url.search!==location.pathname+location.search)history[replace?'replaceState':'pushState']({},'',url);
 document.querySelectorAll('.app-local-nav a,.drawer-nav-item').forEach(el=>{
  const target=el.dataset.page||(el.href?new URL(el.href).searchParams.get('view')||'app-home':'');
  el.classList.toggle('active',target===page);if(target===page)el.setAttribute('aria-current','page');else el.removeAttribute('aria-current');
 });
}
document.addEventListener('click',event=>{
 if(WORKSPACE_APP!=='eos'||document.body.dataset.workspaceLanding||event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
 const link=event.target.closest('a[href]');if(!link||link.target||link.hasAttribute('download')||document.getElementById('login-screen').style.display!=='none')return;
 const url=new URL(link.href);if(url.origin!==location.origin||!url.pathname.endsWith('/eos.html'))return;
 let view=url.searchParams.get('view')||'app-home';if(view==='production')view='reports';if(view!=='app-home'&&!WORKSPACE_PAGES.eos.includes(view))return;
 event.preventDefault();
 if(view==='app-home'){syncEosRoute(view);showAppHome();closeDrawer();}
 else drawerNav(document.querySelector('.drawer-nav-item[data-page="'+view+'"]'));
});
window.addEventListener('popstate',()=>{if(WORKSPACE_APP==='eos'&&document.getElementById('login-screen').style.display==='none')openInitialAppPage();});

function syncDataRoute(page,replace=false){
 if(WORKSPACE_APP!=='data'||!WORKSPACE_PAGES.data.includes(page))return;
 const url=new URL('./data.html',location.href);url.searchParams.set('view',page);
 if(url.pathname+url.search!==location.pathname+location.search)history[replace?'replaceState':'pushState']({},'',url);
}
window.addEventListener('popstate',()=>{if(WORKSPACE_APP==='data'&&document.getElementById('login-screen').style.display==='none')openInitialAppPage();});
