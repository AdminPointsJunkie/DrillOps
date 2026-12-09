/* Shared FieldMaps company identity; business projects contain campaigns. */
(()=>{
 const key='drillops_business_scope';let context,selection,settings,tab='projects';
 const originalInitialize=initializePortal;
 if(!document.body.dataset.workspaceLanding)sessionStorage.setItem('business_current_app',WORKSPACE_APP);
 const currentApp=()=>{const app=sessionStorage.getItem('business_current_app')||'eos';return (authenticatedUser?.apps||[]).includes(app==='data'?'project':app)?app:(authenticatedUser?.apps||[])[0];};
 const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const options=(rows,value,all)=>`${all?`<option value="">${all}</option>`:''}`+rows.map(r=>`<option value="${escape(r.id)}" ${r.id===value?'selected':''}>${escape(r.name)}</option>`).join('');
 const workspace=()=>context.workspaces.find(w=>w.id===selection.workspace_id);
 const companyData=WORKSPACE_APP==='data'&&!document.body.dataset.workspaceLanding;
 window.dataCompany=()=>workspace();
 const canManage=()=>context.platform_admin||['owner','admin'].includes(workspace()?.role);
 const appShares=()=>context.shares.filter(s=>s.apps.includes((document.body.dataset.workspaceLanding?currentApp():WORKSPACE_APP)==='data'?'project':(document.body.dataset.workspaceLanding?currentApp():WORKSPACE_APP)));
 const campaigns=()=>context.campaigns.filter(c=>c.workspace_id===selection.workspace_id&&(canManage()||appShares().some(s=>s.project_id===c.project_id||s.campaign_id===c.id)));
 const projects=()=>context.projects.filter(p=>p.workspace_id===selection.workspace_id&&(canManage()||appShares().some(s=>s.project_id===p.id)||campaigns().some(c=>c.project_id===p.id)));
 async function api(path,method='GET',data){
  const response=await fetch(API+'/platform'+path,{method,headers:{'Content-Type':'application/json'},...(data?{body:JSON.stringify(data)}:{})});
  const result=await response.json();if(!response.ok)throw new Error(result.detail||'Could not save workspace settings');return result;
 }
 function persist(){localStorage.setItem(key,JSON.stringify(selection));}
 window.businessScopeLabel=()=>[workspace()?.name,context.projects.find(p=>p.id===selection.project_id)?.name||'All projects',context.campaigns.find(c=>c.id===selection.campaign_id)?.name].filter(Boolean).join(' / ');
 window.businessScopeIsFiltered=()=>!!(selection?.project_id||selection?.campaign_id);
 window.showAllBusinessProjects=()=>{
  if((typeof ocrReviewActive!=='undefined'&&ocrReviewActive)||(typeof reportImportBusy!=='undefined'&&reportImportBusy)){toast('Save your draft edits and finish the current import before changing project','warn');return;}
  selection.project_id='';selection.campaign_id='';persist();
  if(document.body.dataset.workspaceLanding)location.assign('./'+currentApp()+'.html');else location.reload();
 };
 function apply(){
  const campaign=companyData?null:context.campaigns.find(c=>c.id===selection.campaign_id);
  activeProjectName=campaign?.legacy_name||'';activeProgram=companyData?'':campaign?.legacy_program||context.projects.find(p=>p.id===selection.project_id)?.name||'';
  activeClientId=campaign?.client_id||context.campaigns.find(c=>c.workspace_id===selection.workspace_id)?.client_id||null;
  if(typeof eosScope!=='undefined'){eosScope={project:activeProjectName,program:activeProgram};if(activeProjectName)eosKnownProjects.add(activeProjectName);}
  document.getElementById('workspace-gate')?.classList.remove('open');document.body.classList.remove('workspace-locked');return true;
 }
 function render(){
  let bar=document.getElementById('business-context');
  if(!bar){bar=document.createElement('nav');bar.id='business-context';bar.setAttribute('aria-label','Workspace context');document.querySelector('body > header').append(bar);}
  const project=context.projects.find(p=>p.id===selection.project_id),campaign=context.campaigns.find(c=>c.id===selection.campaign_id);
  if(companyData){
   bar.innerHTML=`<a href="./workspace.html">Workspace home</a><label class="data-company-control">Company <select id="business-company">${options(context.workspaces,selection.workspace_id)}</select></label><small class="business-role">${context.platform_admin?'Platform Admin':escape(workspace()?.role||'Member')}</small>`;
   document.getElementById('business-company').onchange=e=>{selection.workspace_id=e.target.value;selection.project_id='';selection.campaign_id='';persist();location.reload();};
   return;
  }
  const landing=!!document.body.dataset.workspaceLanding;
  bar.innerHTML=`<a href="./workspace.html">Workspace home</a><span class="business-breadcrumb"><a href="./workspace.html">${escape(workspace()?.name)}</a>${!landing&&project?` / <a href="./workspace.html?project=${encodeURIComponent(project.id)}">${escape(project.name)}</a>${campaign?' / '+escape(campaign.name):' / All campaigns'}`:!landing?' / All projects':''}</span><small class="business-role">${context.platform_admin?'Platform Admin':escape(workspace()?.role||'Member')}</small>`;
  if(project&&!document.body.dataset.workspaceLanding){
   bar.insertAdjacentHTML('beforeend',`<div class="workspace-campaign-controls"><label>Campaign <select id="business-campaign">${options(campaigns().filter(c=>c.project_id===project.id),selection.campaign_id,'All campaigns')}</select></label></div>`);
   document.getElementById('business-campaign').onchange=e=>{
    if((typeof ocrReviewActive!=='undefined'&&ocrReviewActive)||(typeof reportImportBusy!=='undefined'&&reportImportBusy)){e.target.value=selection.campaign_id;toast('Finish the current import or review before changing campaign','warn');return;}
    const page=document.querySelector('.page.active')?.id?.replace('page-','');
    selection.campaign_id=e.target.value;persist();apply();
    if(WORKSPACE_APP==='eos'&&page==='importer'){
     // Keep the importer, contractor and queued files; only change their destination.
     render();renderEosScopeControls();if(!window.loadLmpContractorPage?.(page))syncReportImporter();return;
    }
    // Refresh the current view without restarting authentication or contractor selection.
    if(typeof eosScopeVersion!=='undefined')eosScopeVersion++;
    activitiesData=[];consumablesData=[];reportConsumablesData=[];crewData=[];dailyReportsData=[];periodReportActivitiesData=[];periodReportConsumablesData=[];bhData=[];
    selectedCostContractId=null;costContractsData=[];costContractRatesData=[];
    const detail=document.getElementById('cost-contract-detail');if(detail)detail.innerHTML='';
    productionRawData=[];productionFilteredData=[];filterOpts={dates:[],holes:[],sites:[],codes:[]};
    for(const id of ['f-dates','f-holes','f-sites','f-codes','f-cost-holes','f-cost-dates'])fillSelect(id,[]);
    render();if(typeof renderEosScopeControls==='function')renderEosScopeControls();syncContractorReportLabels();
    triggerPageLoad(page||'app-home');
   };
   mountCreator(bar.querySelector('.workspace-campaign-controls'),project,()=>location.reload());
   bar.querySelector('.workspace-campaign-controls').insertAdjacentHTML('beforeend','<button type="button" id="business-all-projects">All projects</button>');
   document.getElementById('business-all-projects').onclick=window.showAllBusinessProjects;
  }

 }
 initializePortal=async function(){
  if(portalInitialized)return;
  context=await api('/context');
  const session=DrillOpsSession.load();const subject=session?.user?.id||JSON.parse(atob(session.access_token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).sub;
  try{selection=JSON.parse(localStorage.getItem(key));}catch{}
  if(!selection||selection.subject!==subject)selection={subject,workspace_id:'a7ecd88b-8ba9-4c5f-80c8-872fcc50f34f',project_id:'',campaign_id:''};
  if(!context.workspaces.some(w=>w.id===selection.workspace_id))selection.workspace_id=context.workspaces[0]?.id||'';
  if(!selection.workspace_id)throw new Error('Your account needs membership of a company workspace in FieldMaps.');
  if(!projects().some(p=>p.id===selection.project_id)){selection.project_id='';selection.campaign_id='';}
  if(!campaigns().some(c=>c.id===selection.campaign_id))selection.campaign_id='';
  persist();apply();render();
  if(document.body.dataset.workspaceLanding){
   document.querySelectorAll('#drawer .drawer-section').forEach(n=>n.remove());
   const nav=document.createElement('div');nav.className='drawer-section';nav.innerHTML='<div class="drawer-section-title">Company workspace</div><a class="drawer-nav-item" href="./workspace.html">Projects & campaigns</a><button class="drawer-nav-item" data-page="workspace-settings" onclick="openBusinessWorkspaceSettings()">Workspace settings</button>';
   document.getElementById('drawer').append(nav);document.querySelectorAll('.do-product').forEach(n=>n.textContent='Workspace');
   portalInitialized=true;workspaceStarted=true;openInitialAppPage();return;
  }
  await originalInitialize();apply();
 };
 const originalInitialPage=openInitialAppPage;
 openInitialAppPage=function(){if(document.body.dataset.workspaceLanding&&!(new URLSearchParams(location.search).get('view')))return showWorkspaceHome();return originalInitialPage();};
 function mountCreator(container,project,onSaved){
  if(canManage()){
   container.insertAdjacentHTML('beforeend',`<details class="workspace-create"><summary><span aria-hidden="true">＋</span> New ${project?'campaign':'project'}</summary><form id="workspace-create"><label>${project?'Campaign':'Project'} name<input name="name" required maxlength="120"></label>${project?`<label>Year<input name="year" required pattern="[0-9]{4}" value="${new Date().getFullYear()}"></label>`:''}<button>Create ${project?'campaign':'project'}</button><p role="alert"></p></form></details>`);
   const form=document.getElementById('workspace-create');
   form.onsubmit=async e=>{e.preventDefault();const button=form.querySelector('button');button.disabled=true;form.querySelector('[role=alert]').textContent='';
    try{const data=Object.fromEntries(new FormData(form));if(project)data.project_id=project.id;await api('/workspaces/'+selection.workspace_id+'/'+(project?'campaigns':'projects'),'POST',data);context=await api('/context');onSaved();}
    catch(error){form.querySelector('[role=alert]').textContent=error.message;button.disabled=false;}
   };
  }
 }
 function showWorkspaceHome(){
  let page=document.getElementById('page-workspace-home');if(!page){page=document.createElement('section');page.id='page-workspace-home';page.className='page';document.querySelector('.app-local-nav').parentElement.append(page);}
  document.querySelectorAll('.page').forEach(p=>p.classList.toggle('active',p===page));updateContractorSwitcherVisibility('workspace-settings');
  const requestedProject=new URLSearchParams(location.search).get('project');
  const project=projects().find(p=>p.id===requestedProject);
  if(project){selection.project_id=project.id;selection.campaign_id='';persist();location.replace('./'+currentApp()+'.html');return;}
  const visibleProjects=projects().filter(p=>!(selection.workspace_id==='a7ecd88b-8ba9-4c5f-80c8-872fcc50f34f'&&p.name==='SIS'));
  const campaignCards=project?campaigns().filter(c=>c.project_id===project.id).map(c=>`<article><button class="campaign-open" data-open-campaign="${c.id}" data-project="${project.id}"><span>${escape(c.name)}</span><span aria-hidden="true">→</span></button></article>`).join(''):'';
  page.innerHTML=`<div class="eos-page-heading"><div><p>COMPANY WORKSPACE</p><label>Company <select id="workspace-home-company">${options(context.workspaces,selection.workspace_id)}</select></label><h1>${escape(project?.name||workspace().name)}</h1><p>${project?'Choose a campaign.':'Choose a project.'}</p>${project?'<a href="./workspace.html">All projects</a>':''}</div><div class="workspace-home-actions"><button id="workspace-home-settings">Workspace settings</button></div></div><div class="workspace-projects${project?' workspace-campaigns':''}">${project?(campaignCards||'<p>No campaigns yet.</p>'):visibleProjects.map(p=>`<article><h2>${escape(p.name)}</h2><button data-open-project="${p.id}">Open project</button></article>`).join('')||'<p>No projects are available in this workspace.</p>'}</div>`;
  if(!project){
   page.querySelector('.eos-page-heading h1+p').textContent='Choose a project, or view all projects and unassigned reports.';
   page.querySelector('.workspace-projects').insertAdjacentHTML('afterbegin','<article><h2>All projects</h2><p>View all reports you can access, including reports without a project or campaign assignment.</p><button type="button" id="workspace-open-all-projects">Open all projects</button></article>');
   document.getElementById('workspace-open-all-projects').onclick=window.showAllBusinessProjects;
  }
  page.querySelectorAll('[data-open-project]').forEach(b=>b.onclick=()=>{selection.project_id=b.dataset.openProject;selection.campaign_id='';persist();location.assign('./'+currentApp()+'.html');});
  mountCreator(page.querySelector('.workspace-home-actions'),project,showWorkspaceHome);
  document.getElementById('workspace-home-company').onchange=e=>{selection.workspace_id=e.target.value;selection.project_id='';selection.campaign_id='';persist();location.assign('./workspace.html');};
  document.getElementById('workspace-home-settings').onclick=()=>openBusinessWorkspaceSettings();
  page.querySelectorAll('[data-open-campaign]').forEach(b=>b.onclick=()=>{selection.project_id=b.dataset.project;selection.campaign_id=b.dataset.openCampaign;persist();location.assign('./'+currentApp()+'.html');});
  document.querySelectorAll('.suite-app-links a').forEach(link=>link.removeAttribute('aria-current'));
 }
 window.businessImportDestination=()=>{
  const campaign=context?.campaigns.find(c=>c.id===selection?.campaign_id);
  const project=context?.projects.find(p=>p.id===selection?.project_id);
  if(!campaign||!project)return null;
  return {client:{id:campaign.client_id,name:workspace().name},project:{name:campaign.legacy_name,program:campaign.legacy_program},label:[workspace().name,project.name,campaign.name].join(' / ')};
 };
 selectedImportScope=()=>window.businessImportDestination()||{};
 restoreWorkspaceSelection=apply;
 if(typeof initializeEosScope==='function')initializeEosScope=apply;
 showNewProjectDialog=()=>{tab='projects';open();};
 showNewClientDialog=()=>{tab='people';open();};
 showWorkspaceGate=async()=>{location.assign('./workspace.html');return null;};
 window.addEventListener('storage',event=>{if(event.key===key&&context)location.reload();});
 window.openBusinessWorkspaceSettings=()=>{tab='projects';open();};
 async function open(){
  try{
   settings=canManage()?await api('/workspaces/'+selection.workspace_id+'/settings'):{people:[],shares:[],events:[]};
   let dialog=document.getElementById('business-dialog');if(!dialog){dialog=document.createElement('section');dialog.id='business-dialog';dialog.className='page';document.querySelector('.app-local-nav').parentElement.append(dialog);}
   document.querySelectorAll('.page').forEach(p=>p.classList.toggle('active',p===dialog));
   closeDrawer();updateContractorSwitcherVisibility('workspace-settings');
   const url=new URL(location.href);url.searchParams.set('view','workspace-settings');history.replaceState({},'',url);
   draw();
  }catch(error){toast(error.message,'warn');}
 }
 function draw(){
  const dialog=document.getElementById('business-dialog');
  dialog.innerHTML=`<div class="business-settings-head"><div><small>WORKSPACE SETTINGS</small><h2>${escape(workspace().name)}</h2></div><button id="business-close" type="button">Workspace home</button></div><div class="business-settings-layout"><nav aria-label="Workspace settings">${['projects','contractors','people','sharing','activity'].map(t=>`<button type="button" data-tab="${t}" aria-current="${t===tab?'page':'false'}">${{projects:'Projects & campaigns',contractors:'Contractors',people:'People & permissions',sharing:'Sharing',activity:'Activity'}[t]}</button>`).join('')}</nav><section id="business-settings-body"></section></div><p id="business-error" role="alert"></p>`;
  document.getElementById('business-close').onclick=()=>location.assign('./workspace.html');dialog.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{tab=b.dataset.tab;draw();});
  const body=document.getElementById('business-settings-body');
  if(tab==='projects'){
   body.innerHTML=`<h3>Projects & campaigns</h3><p>Each company workspace contains projects. Each project contains its own campaigns.</p>${projects().map(p=>`<article><h4>${escape(p.name)}</h4><ul>${campaigns().filter(c=>c.project_id===p.id).map(c=>`<li>${escape(c.name)} <small>${escape(c.year)}</small></li>`).join('')||'<li>No campaigns yet</li>'}</ul></article>`).join('')||'<p>No projects are available.</p>'}${canManage()?`<form id="business-add-project"><h4>Add project</h4><label>Project name<input name="name" required maxlength="120" placeholder="Exploration"></label><button>Create project</button></form><form id="business-add-campaign"><h4>Add campaign</h4><label>Project<select name="project_id" required>${options(projects(),'')}</select></label><label>Campaign name<input name="name" required maxlength="120" placeholder="Ironbark No1 2026"></label><label>Year<input name="year" required pattern="[0-9]{4}" value="${new Date().getFullYear()}"></label><button>Create campaign</button></form>`:''}`;
   bindForm('business-add-project','projects');bindForm('business-add-campaign','campaigns');
  }
  if(tab==='contractors'){
   const descriptions={'Drilling':'Drilled metres, core and chip metres, completed holes, drilling hours and charges.','Geophysical Logging':'Logging reports, holes logged, logged interval metres, logging hours and charges.','Earthworks':'Work reports, equipment hours and charges.','Labour':'Work reports, recorded hours and charges.','Geological Support':'Service reports, recorded hours and charges.','Lab Testing':'Service reports and charges; assay and turnaround KPIs require laboratory results.','Misc':'Service reports, recorded hours and charges.'};
   const listingOptions=c=>`<fieldset class="contractor-eos-options"><legend>Show in EOS</legend><label><input type="checkbox" name="eos_imports_enabled" aria-label="${escape(c.name||'New contractor')}: report imports and activity reports" ${c.eos_imports_enabled?'checked':''}>Report imports & activity reports</label><label><input type="checkbox" name="eos_reports_enabled" aria-label="${escape(c.name||'New contractor')}: production reports and overview" ${c.eos_reports_enabled?'checked':''}>Production reports & overview</label><label><input type="checkbox" name="eos_day_rates_enabled" aria-label="${escape(c.name||'New contractor')}: day-rate contractor" ${c.eos_day_rates_enabled?'checked':''}>Day-rate contractor</label></fieldset>`;
   const configured=(settings.contractors||[]).slice().sort((a,b)=>Number(!!(b.eos_imports_enabled||b.eos_reports_enabled||b.eos_day_rates_enabled))-Number(!!(a.eos_imports_enabled||a.eos_reports_enabled||a.eos_day_rates_enabled))||a.name.localeCompare(b.name));
   body.innerHTML='<h3>Contractor management</h3><p>Choose where each contractor appears in EOS. Each option is independent and can be changed at any time. Contractor type selects the report layout and KPIs. These listing choices do not remove reports or change Account suppliers.</p>'+(canManage()?'<label>Find a contractor<input id="business-contractor-search" type="search" placeholder="Search contractors"></label><p id="business-contractor-count" role="status"></p>'+configured.map(c=>`<form data-contractor="${escape(c.name)}"><h4>${escape(c.name)}${c.active===false?' · Inactive':''}</h4><label>Contractor type<select name="category">${(settings.contractor_types||[]).map(t=>`<option ${t===c.category?'selected':''}>${escape(t)}</option>`).join('')}</select></label>${listingOptions(c)}<button>Save contractor</button><p class="contractor-type-description">${escape(descriptions[c.category]||descriptions.Misc)}</p></form>`).join(''):'<p>A workspace admin can configure contractor listings and types.</p>');
   if(canManage()){
    const search=document.getElementById('business-contractor-search');
    const filter=()=>{let count=0;body.querySelectorAll('[data-contractor]').forEach(f=>{f.hidden=!f.dataset.contractor.toLowerCase().includes(search.value.trim().toLowerCase());if(!f.hidden)count++;});document.getElementById('business-contractor-count').textContent=count+' contractors · '+configured.filter(c=>c.active!==false&&c.name!=='Company'&&(c.eos_imports_enabled||c.eos_reports_enabled||c.eos_day_rates_enabled)).length+' listed in EOS';};search.oninput=filter;filter();
    body.insertAdjacentHTML('beforeend',`<form id="business-add-contractor"><h4>Add company contractor</h4><label>Name<input name="name" required maxlength="120"></label><label>Contractor type<select name="category">${(settings.contractor_types||[]).map(t=>`<option>${escape(t)}</option>`).join('')}</select></label>${listingOptions({})}<button>Add contractor</button></form>`);
    const add=document.getElementById('business-add-contractor');add.onsubmit=async e=>{e.preventDefault();await save('contractors','POST',{name:add.elements.name.value,category:add.elements.category.value,eos_imports_enabled:add.elements.eos_imports_enabled.checked,eos_reports_enabled:add.elements.eos_reports_enabled.checked,eos_day_rates_enabled:add.elements.eos_day_rates_enabled.checked});};
   }
   body.querySelectorAll('[data-contractor]').forEach(f=>{
    f.elements.category.onchange=()=>{f.querySelector('.contractor-type-description').textContent=descriptions[f.elements.category.value]||descriptions.Misc;};
    f.onsubmit=async e=>{e.preventDefault();await save('contractors/'+encodeURIComponent(f.dataset.contractor),'PATCH',{category:f.elements.category.value,eos_imports_enabled:f.elements.eos_imports_enabled.checked,eos_reports_enabled:f.elements.eos_reports_enabled.checked,eos_day_rates_enabled:f.elements.eos_day_rates_enabled.checked});};
   });
  }
  if(tab==='people')body.innerHTML=`<h3>People & permissions</h3><p>Accounts, workspace membership and invitations are shared with FieldMaps. Platform Admins retain all permissions. Workspace owners and admins manage projects, campaigns and sharing.</p><a href="/maps/" target="_blank" rel="noopener">Open FieldMaps account and workspace settings ↗</a>${canManage()?`<table><thead><tr><th>Member</th><th>Workspace role</th><th>App access</th></tr></thead><tbody>${settings.people.map(p=>`<tr><td>${escape(p.name||p.email)}<br><small>${escape(p.status)}</small></td><td>${p.platform_admin?'Platform Admin':escape(p.role)}</td><td>${escape((p.apps||[]).join(', '))}</td></tr>`).join('')}</tbody></table>`:'<p>Your workspace admin can manage membership and sharing.</p>'}`;
  if(tab==='sharing'){
   const people=settings.people.filter(p=>p.status==='active'&&!p.platform_admin&&!['owner','admin'].includes(p.role));
   const shares=canManage()?settings.shares:context.shares.filter(s=>s.workspace_id===selection.workspace_id);
   body.innerHTML=`<h3>Project & campaign sharing</h3><p>Project access includes its campaigns. Campaign access is limited to that campaign. Sharing only applies to apps already enabled on the member’s account.</p>${canManage()?`<form id="business-share"><label>Member<select name="user_id" required>${options(people.map(p=>({...p,name:p.name||p.email})), '')}</select></label><label>Share<select name="target" required>${projects().map(p=>`<option value="project:${p.id}">Project · ${escape(p.name)}</option>`).join('')}${campaigns().map(c=>`<option value="campaign:${c.id}">Campaign · ${escape(c.name)}</option>`).join('')}</select></label><label>Permission<select name="role"><option value="viewer">Viewer · read only</option><option value="editor">Editor · read and edit</option></select></label><fieldset><legend>Apps</legend>${['eos','account','project'].map(a=>`<label><input type="checkbox" name="apps" value="${a}" checked>${{eos:'EOS',account:'Account',project:'Project & Data'}[a]}</label>`).join('')}</fieldset><button ${people.length?'':'disabled'}>Save sharing</button></form>`:''}<table><thead><tr><th>Member</th><th>Shared access</th><th>Permission</th><th></th></tr></thead><tbody>${shares.map(s=>`<tr><td>${escape(settings.people.find(p=>p.id===s.user_id)?.name||settings.people.find(p=>p.id===s.user_id)?.email||'Your account')}</td><td>${escape(context.projects.find(p=>p.id===s.project_id)?.name||context.campaigns.find(c=>c.id===s.campaign_id)?.name)}<br><small>${escape(s.apps.join(', '))}</small></td><td>${escape(s.role)}</td><td>${canManage()?`<button type="button" data-revoke="${s.id}">Revoke</button>`:''}</td></tr>`).join('')||'<tr><td colspan="4">No additional sharing. Workspace owners, admins and Platform Admins retain their existing access.</td></tr>'}</tbody></table>`;
   const form=document.getElementById('business-share');
   if(form){const syncApps=()=>{const person=people.find(p=>p.id===form.elements.user_id.value);form.querySelectorAll('[name=apps]').forEach(input=>{input.disabled=!(person?.apps||[]).includes(input.value);input.checked=!input.disabled;});};form.elements.user_id.onchange=syncApps;syncApps();}
   if(form)form.onsubmit=async e=>{e.preventDefault();const values=new FormData(form),[kind,id]=values.get('target').split(':');await save('shares','POST',{user_id:values.get('user_id'),[kind+'_id']:id,role:values.get('role'),apps:values.getAll('apps')});};
   body.querySelectorAll('[data-revoke]').forEach(b=>b.onclick=()=>save('shares/'+b.dataset.revoke,'DELETE'));
  }
  if(tab==='activity')body.innerHTML=`<h3>Workspace activity</h3>${settings.events.map(e=>`<article><strong>${escape(e.action.replaceAll('.',' '))}</strong><p>${escape(e.detail.name||e.detail.role||'Sharing updated')} · ${escape(new Date(e.created_at).toLocaleString())}</p></article>`).join('')||'<p>No workspace changes recorded yet.</p>'}`;
 }
 function bindForm(id,path){const f=document.getElementById(id);if(f)f.onsubmit=async e=>{e.preventDefault();await save(path,'POST',Object.fromEntries(new FormData(f)));};}
 async function save(path,method,data){
  const dialog=document.getElementById('business-dialog');dialog.querySelectorAll('button').forEach(b=>b.disabled=true);
  try{await api('/workspaces/'+selection.workspace_id+'/'+path,method,data);if(path.startsWith('contractors')){window.invalidateEosReads?.();await fetchContractors();}context=await api('/context');settings=await api('/workspaces/'+selection.workspace_id+'/settings');render();draw();if(path.startsWith('contractors'))toast('Contractor settings saved','success');}
  catch(error){document.getElementById('business-error').textContent=error.message;dialog.querySelectorAll('button').forEach(b=>b.disabled=false);}
 }
})();
