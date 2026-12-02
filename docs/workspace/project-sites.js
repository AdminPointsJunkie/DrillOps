(function(){
 'use strict';
 const sites=['New Burton','Broadlea','Ironbark No.1','Carborough Downs'];
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const options=(value,filter=false)=>(filter?'<option value="">All sites</option>':'')+'<option value="'+(filter?'unassigned':'')+'"'+(value===(filter?'unassigned':'')?' selected':'')+'>Unassigned</option>'+sites.map(s=>'<option'+(value===s?' selected':'')+'>'+esc(s)+'</option>').join('');
 window.ProjectSites={sites,options};
 for(const id of ['bh-site-filter','bl-site']){const select=document.getElementById(id);if(select)select.innerHTML=options(null,true);}
 const add=document.getElementById('add-bh-mine-site');if(add)add.innerHTML=options('');
 const librarySite=document.getElementById('bl-import-site');if(librarySite)librarySite.innerHTML='<option value="">Choose site</option>'+sites.map(s=>'<option>'+esc(s)+'</option>').join('');
 window.setBhSite=async function(select){
  const holeId=select.closest('tr').dataset.hole,bh=bhData.find(b=>b.hole_id===holeId);
  if(!bh)return;
  const value=select.value,previous=bh.site_name||'';select.disabled=true;
  try{
   const response=await fetch(API+'/boreholes/'+encodeURIComponent(holeId),{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({contractor:boreholePlanningContractor(),site_name:value||null})});
   if(!response.ok)throw Error('The site could not be saved. Please retry.');
   bh.site_name=value||null;toast('Site saved');filterBoreholesByProject();
  }catch(error){select.value=previous;toast(error.message,'err');}
  finally{select.disabled=false;}
 };
})();
