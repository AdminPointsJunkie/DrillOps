import {escapeHTML as esc,toolDialog} from './explore-dialogs.js';

const icon='<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round" aria-hidden="true"><path d="M3 5a1 1 0 0 1 1-1h6l2.5 3H20a1 1 0 0 1 1 1v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M3 10h18"/></svg>';
const count=n=>n===1?'1 map':n+' maps';

export function folderStore(db,local,storage){
 return async(scope,workspace,action='list',folder=null,name=null,maps=[],remove=[])=>{
  if(!local){
   const {data,error}=await db.rpc('fieldmaps_folders',{p_workspace:workspace,p_action:action,p_folder:folder,p_name:name,p_maps:maps,p_remove:remove});
   if(error)throw Error(error.message||'Could not update folders.');
   return data;
  }
  const key='drillops-home-folders:'+scope;
  let rows=JSON.parse(storage.getItem(key)||'[]');
  if(action==='list')return rows;
  if(action==='delete')rows=rows.filter(f=>f.id!==folder);
  else{
   if(action==='create'||action==='edit'){
    if(rows.some(f=>f.id!==folder&&f.name.toLowerCase()===name.toLowerCase()))throw Error('That folder name is already in use in this project.');
    if(action==='create'){folder=crypto.randomUUID();rows.push({id:folder,name,maps:[]});}
    else rows.find(f=>f.id===folder).name=name;
   }
   for(const f of rows){
    f.maps=f.maps.filter(id=>!maps.includes(id)&&!(f.id===folder&&remove.includes(id)));
    if(f.id===folder)f.maps.push(...maps);
   }
  }
  rows.sort((a,b)=>a.name.localeCompare(b.name));
  storage.setItem(key,JSON.stringify(rows));return rows;
 };
}

export function installHomeFolders({root,getState,scope,store,local,paint,navigate}){
 let key='',rows=[],current='',ready=false,loading=false,writing=false,version=0,dragged=null;
 const q=s=>root.querySelector(s);
 const supported=()=>!!getState().user&&!!(local||getState().workspace?.id);
 const admin=()=>supported()&&!!getState().admin;
 const audience=()=>{const s=getState();return [s.workspace?.role,s.workspace?.access,s.admin,s.previewAccess].join(':');};
 let access='';
 const active=()=>rows.find(f=>f.id===current);
 const report=e=>{const out=q('[data-home-error]');if(out)out.textContent=e.message||String(e);};
 function reset(){key='';rows=[];current='';version++;ready=false;loading=false;dragged=null;}
 async function load(refresh=false){
  if(!supported()){reset();return;}
  const next=scope();
  if(key!==next||access!==audience()){reset();key=next;access=audience();}
  if((writing&&ready)||(!refresh&&(loading||ready)))return;
  const epoch=++version;
  loading=true;
  try{
   const result=await store(key,getState().workspace?.id);
   if(epoch!==version||next!==scope())return;
   rows=result;ready=true;if(!active())current='';
  }catch(e){
   if(epoch!==version||next!==scope())return;
   ready=false;rows=[];current='';report(Error('Folders unavailable. Showing all accessible maps. Refresh to retry.'));
  }finally{if(epoch===version){loading=false;paint();}}
 }
 async function save(action,folder,name,maps,removed,expected=key){
  if(!ready||!admin()||expected!==scope()||key!==expected)throw Error('Project or permissions changed. Reopen All maps.');
  if(writing)throw Error('A folder change is still saving.');
  writing=true;
  const epoch=++version;loading=false;
  try{
   const result=await store(expected,getState().workspace?.id,action,folder,name,maps,removed);
   if(epoch!==version||scope()!==expected)return;
   rows=result;if(!active())current='';paint();
  }finally{writing=false;}
 }
 function modal(title,body,submit,operation){
  const d=toolDialog(title,body,{modal:true}),form=d.querySelector('form');
  d.classList.add('home-folder-dialog');
  const primary=d.querySelector('[type=submit]');primary.textContent=submit;
  d.oncancel=e=>{if(form.inert)e.preventDefault();};
  form.onsubmit=async e=>{
   e.preventDefault();if(form.inert)return;
   form.inert=true;
   try{await operation(form);d.close();}
   catch(e){d.querySelector('.error').textContent=e.message||String(e);}
   finally{form.inert=false;}
  };
  return d;
 }
 function edit(folder,include=''){
  const expected=key,projects=[...getState().projects].sort((a,b)=>a.name.localeCompare(b.name));
  const assigned=new Map(rows.flatMap(f=>f.maps.map(id=>[id,f])));
  const original=new Set(folder?.maps||[]);
  const list=projects.map(p=>{
   const other=assigned.get(p.id);
   return `<label><input type="checkbox" name="map" value="${esc(p.id)}" ${original.has(p.id)||include===p.id?'checked':''}><span>${esc(p.name)}${other&&other!==folder?'<small>From '+esc(other.name)+'</small>':''}</span></label>`;
  }).join('');
  const dialog=modal(folder?'Manage folder':'New folder',`
   <label>Folder name<input name="folderName" maxlength="100" placeholder="e.g. Exploration 2027" required value="${esc(folder?.name)}"></label>
   ${list?`<div class="folder-check-title"><strong>Maps in this folder</strong><span data-checked></span></div>
   <input type="search" name="find" placeholder="Find maps…" aria-label="Find maps">
   <div class="folder-checks">${list}</div>`:''}
   <p>Shared across this project. Moving maps keeps their existing access and publication settings.</p>
   ${folder?'<button type="button" data-delete-folder>Delete folder</button>':''}`,folder?'Save changes':'Create folder',async form=>{
    const name=form.elements.folderName.value.trim();if(!name)throw Error('Enter a folder name.');
    const checked=new Set([...form.querySelectorAll('[name=map]:checked')].map(el=>el.value));
    const add=[...checked].filter(id=>!original.has(id)),remove=projects.filter(p=>original.has(p.id)&&!checked.has(p.id)).map(p=>p.id);
    await save(folder?'edit':'create',folder?.id||null,name,add,remove,expected);
   });
  const form=dialog.querySelector('form');
  if(list){
   const update=()=>dialog.querySelector('[data-checked]').textContent=count(form.querySelectorAll('[name=map]:checked').length);
   form.onchange=update;update();
   form.elements.find.oninput=e=>{for(const label of form.querySelectorAll('.folder-checks label'))label.hidden=!label.textContent.toLowerCase().includes(e.target.value.toLowerCase().trim());};
  }
  if(folder)dialog.querySelector('[data-delete-folder]').onclick=()=>{
   dialog.close();
   modal('Delete folder?',`<p>Delete “${esc(folder.name)}”? All its maps will return to All maps. No maps will be deleted.</p>`,'Delete folder',()=>save('delete',folder.id,null,[],[],expected));
  };
  form.elements.folderName.select();
 }
 function move(id){
  const expected=key,p=getState().projects.find(p=>p.id===id);if(!p)return;
  if(!rows.length)return edit(null,id);
  const d=modal('Move map',`<p>${esc(p.name)}</p><label>Destination<select name="destination">
   <option value="">All maps · No folder</option>${rows.map(f=>`<option value="${esc(f.id)}" ${f.maps.includes(id)?'selected':''}>${esc(f.name)}</option>`).join('')}</select></label>
   <button type="button" data-create-here>＋ New folder</button>`,'Move map',form=>save('move',form.elements.destination.value||null,null,[id],[],expected));
  d.querySelector('[data-create-here]').onclick=()=>{d.close();edit(null,id);};
 }
 function layout(section,query,projects){
  if(key&&(key!==scope()||access!==audience()))reset();
  const area=q('[data-folders]'),create=q('[data-create-folder]'),all=section==='all',inside=all&&active();
  const canEdit=admin()&&ready&&key===scope();
  if(create)create.hidden=!canEdit||!all||!!inside;
  const ids=new Set(getState().projects?.map(p=>p.id));
  const locations=new Map();
  for(const f of rows)for(const id of f.maps)locations.set(id,f);
  let cards='';
  if(all&&ready){
   if(inside){
    cards=`<nav class="home-folder-path" aria-label="Map folder"><button data-folder-root>All maps</button><span>›</span>${icon}<strong>${esc(inside.name)}</strong>${canEdit?'<button data-folder-edit="'+esc(inside.id)+'">Manage folder</button>':''}</nav>`;
    projects=projects.filter(p=>locations.get(p.id)===inside);
   }else{
    cards=rows.filter(f=>f.name.toLowerCase().includes(query.toLowerCase())).map(f=>`<article class="home-folder" data-folder-target="${esc(f.id)}">
     <button type="button" data-folder-open="${esc(f.id)}">${icon}<span><strong title="${esc(f.name)}">${esc(f.name)}</strong><small>${count(f.maps.filter(id=>ids.has(id)).length)}</small></span></button>
     ${canEdit?`<button type="button" data-folder-edit="${esc(f.id)}" aria-label="Manage ${esc(f.name)}" title="Manage folder">⋯</button>`:''}</article>`).join('');
    if(cards)cards='<div class="home-folder-grid">'+cards+'</div>';
    if(!query)projects=projects.filter(p=>!locations.has(p.id));
   }
  }
  if(area){area.innerHTML=cards;area.hidden=!cards;}
  const heading=q('.home-topbar h1');if(all&&heading&&getState().user)heading.textContent=inside?'Folder':'All maps';
  const search=q('[data-home-search]');if(search)search.placeholder=inside?'Search this folder…':'Search…';
  const total=all&&!inside&&!query?ids.size:projects.length;
  return {projects,total,inside,hasFolders:!!cards,locations,canEdit};
 }
 function click(button){
  const data=button.dataset;
  if(button.hasAttribute('data-folder-root')||data.folderOpen){
   current=data.folderOpen||'';navigate();return true;
  }
  if(!admin()||!ready)return false;
  if(data.folderEdit){const folder=rows.find(f=>f.id===data.folderEdit);if(folder)edit(folder);return true;}
  if(button.hasAttribute('data-create-folder')){edit(null);return true;}
  if(data.moveMap){move(data.moveMap);return true;}
  return false;
 }
 root.addEventListener('dragstart',event=>{
  const map=event.target.closest('[data-project]');
  if(!map||!admin()||!ready||!event.dataTransfer)return;
  dragged={id:map.dataset.project,key};event.dataTransfer.setData('text/plain',dragged.id);event.dataTransfer.effectAllowed='move';
 });
 const target=e=>e.target.closest('[data-folder-target],[data-folder-root]');
 const clear=()=>{root.querySelectorAll('.folder-drop').forEach(el=>el.classList.remove('folder-drop'));};
 root.addEventListener('dragover',e=>{const el=target(e);if(!dragged||!el)return;e.preventDefault();clear();el.classList.add('folder-drop');e.dataTransfer.dropEffect='move';});
 root.addEventListener('dragleave',e=>{if(target(e)&&!target(e).contains(e.relatedTarget))clear();});
 root.addEventListener('dragend',()=>{dragged=null;clear();});
 root.addEventListener('drop',e=>{
  const el=target(e);if(!dragged||!el)return;e.preventDefault();e.stopPropagation();
  const {id,key:expected}=dragged;dragged=null;clear();
  void save('move',el.dataset.folderTarget||null,null,[id],[],expected).catch(report);
 });
 return {load,reset,click,layout,root:()=>{current='';},destination:()=>admin()&&ready&&active()?{folder:current,scope:key}:null,
  assign:(dest,id)=>save('move',dest.folder,null,[id],[],dest.scope)};
}
export const moveButton=(id,name)=>`<button type="button" class="home-map-settings home-map-move" data-move-map="${esc(id)}" title="Move to folder" aria-label="Move ${esc(name)} to folder">${icon}</button>`;
