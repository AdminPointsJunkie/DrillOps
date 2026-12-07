(function(){
 if(!document.getElementById('page-time-register'))return;
 const el=id=>document.getElementById('tr-'+id),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),num=v=>v===null?'—':Number(v).toLocaleString('en-AU',{maximumFractionDigits:2}),date=v=>v?v.slice(8,10)+'/'+v.slice(5,7)+'/'+v.slice(0,4):'Not recorded';
 let rows=[],shown=[],groups=[],limit=200,request=0,loaded=false;
 const project=r=>JSON.stringify([r.project||'',r.program||'']),projectLabel=r=>r.project?[r.project,r.program].filter(Boolean).join(' · '):(r.allocation||'Unallocated');
 function options(id,values,label){const selected=el(id).value;el(id).innerHTML=(label?'<option value="">'+label+'</option>':'')+values.map(([v,t])=>'<option value="'+esc(v)+'">'+esc(t)+'</option>').join('');el(id).value=selected;if(el(id).selectedIndex<0)el(id).value='';}
 function people(){options('person',[...new Set(rows.filter(r=>!el('contractor').value||r.contractor===el('contractor').value).map(r=>r.person))].sort().map(v=>[v,v]),'All people / rigs');}
 function sum(list,key){const known=list.filter(r=>r[key]!==null);return known.length?known.reduce((n,r)=>n+Number(r[key]),0):null;}
 function render(){
  if(!loaded)return;
  const from=el('from').value,to=el('to').value;if(from&&to&&from>to){el('message').textContent='From date must be before To date.';el('content').hidden=true;el('export').disabled=true;return;}
  shown=rows.filter(r=>(!el('contractor').value||r.contractor===el('contractor').value)&&(!el('rig').value||(el('rig').value==='__unassigned__'?!(r.rigs||[]).length:(r.rigs||[]).includes(el('rig').value)))&&(!el('person').value||r.person===el('person').value)&&(!el('project').value||project(r)===el('project').value)&&(!from||(r.date&&r.date>=from))&&(!to||(r.date&&r.date<=to)));
  el('message').textContent=shown.length?'':'No time entries in this selection.';el('content').hidden=false;el('export').disabled=!shown.length;
  const totals=[['People',new Set(shown.filter(r=>r.basis!=='Rig hours').map(r=>r.contractor+'\0'+r.person)).size],['Rig hours',num(sum(shown.filter(r=>r.basis==='Rig hours'),'hours'))],['Dates worked',new Set(shown.map(r=>r.date).filter(Boolean)).size],['Worked day units',num(sum(shown,'days'))]];
  el('totals').innerHTML=totals.map(([label,value])=>'<div><span>'+label+'</span><strong>'+value+'</strong></div>').join('');
  const map=new Map();for(const row of shown){const key=JSON.stringify([row.contractor,row.person,project(row)]);if(!map.has(key))map.set(key,[]);map.get(key).push(row);}groups=[...map.values()].sort((a,b)=>a[0].contractor.localeCompare(b[0].contractor)||a[0].person.localeCompare(b[0].person));
  el('summary').innerHTML=groups.map((list,i)=>{const r=list[0],dates=[...new Set(list.map(r=>r.date).filter(Boolean))].sort();return '<tr><td>'+esc(r.person)+'<small>'+esc(r.contractor)+'</small></td><td>'+esc(projectLabel(r))+'</td><td>'+date(dates[0])+'<small>'+date(dates.at(-1))+'</small></td><td>'+dates.length+'</td><td>'+num(sum(list,'hours'))+'</td><td>'+num(sum(list,'days'))+'</td><td><button class="btn-ghost" data-group="'+i+'">View dates</button></td></tr>';}).join('')||'<tr><td colspan="7">No records</td></tr>';daily();
 }
 function daily(){el('count').textContent=shown.length+' entries';el('rows').innerHTML=shown.slice(0,limit).map(r=>'<tr><td>'+date(r.date)+'</td><td>'+esc(r.contractor)+'</td><td>'+esc(r.person)+'<small>'+esc(r.role)+'</small></td><td>'+esc(projectLabel(r))+'</td><td>'+esc(r.site||'—')+'</td><td>'+esc((r.rigs||[]).join(' / ')||'Unassigned')+'</td><td>'+num(r.hours)+'</td><td>'+num(r.days)+'</td><td>'+esc(r.source)+'<small>'+esc(r.basis)+(r.basis==='Worked days'?' · hours not recorded':'')+'</small></td></tr>').join('')||'<tr><td colspan="9">No records</td></tr>';el('more').hidden=shown.length<=limit;}
 window.loadTimeRegister=async()=>{
  const token=++request,scopeVersion=eosScopeVersion,contractor=activeContractor;
  const current=()=>token===request&&scopeVersion===eosScopeVersion&&contractor===activeContractor;
  loaded=false;rows=[];shown=[];groups=[];el('content').hidden=true;el('export').disabled=true;el('message').textContent='Loading hours…';
  options('contractor',filteredContractors().map(c=>[c.name,c.name]));el('contractor').value=contractor;
  try{
   const response=await fetch(API+'/crew/time-register',{cache:'no-store'});
   if(!response.ok)throw Error('Could not load personnel. Press Refresh to retry.');
   const data=await response.json();if(!current())return;
   if(!Array.isArray(data.rows))throw Error('Personnel data unavailable.');
   rows=filterEosRows(data.rows).filter(r=>r.contractor===contractor);
   options('rig',[...[...new Set(rows.flatMap(r=>r.rigs||[]))].sort().map(r=>[r,r]),['__unassigned__','Unassigned rig']],'All rigs');
   people();options('project',[...new Map(rows.map(r=>[project(r),projectLabel(r)])).entries()].sort((a,b)=>a[1].localeCompare(b[1])),'All projects');
   loaded=true;limit=200;render();
  }catch(e){if(current())el('message').textContent=e.message;}
 };
 el('contractor').onchange=async()=>{await switchContractor(el('contractor').value);el('contractor').value=activeContractor;};
 for(const id of ['rig','person','project','from','to'])el(id).onchange=()=>{limit=200;render();};
 el('reset').onclick=()=>{for(const id of ['rig','person','project','from','to'])el(id).value='';people();limit=200;render();};el('refresh').onclick=loadTimeRegister;el('more').onclick=()=>{limit+=200;daily();};
 el('summary').onclick=e=>{const b=e.target.closest('[data-group]');if(!b)return;const r=groups[Number(b.dataset.group)][0];el('contractor').value=r.contractor;people();el('person').value=r.person;el('project').value=project(r);limit=200;render();el('detail').open=true;el('detail').scrollIntoView({behavior:'smooth',block:'start'});};
 el('export').onclick=()=>{const cell=v=>'"'+String(v??'').replace(/^[=+@-]/,"'$&").replace(/"/g,'""')+'"';const data=[['Date','Contractor','Person / rig','Role','Project','Program','Site','Rig','Hours','Worked day units','Source'],...shown.map(r=>[r.date,r.contractor,r.person,r.role,r.project,r.program,r.site,(r.rigs||[]).join(' / '),r.hours,r.days,r.source])].map(r=>r.map(cell).join(',')).join('\r\n');const url=URL.createObjectURL(new Blob(['\ufeff'+data],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download='EOS-people-hours.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
 const previous=triggerPageLoad;triggerPageLoad=function(page){previous(page);if(page==='time-register')loadTimeRegister();};
})();
