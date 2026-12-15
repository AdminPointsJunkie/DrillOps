/* A contractor operations document, independent of Project's budget and planning report. */
let eosPeriodSourceRows=[],eosPeriodConsumables=[],eosPeriodRows=[],eosPeriodRequest=0,eosPeriodLoading=false,eosPeriodError='',eosPeriodSummary=null;
let eosPeriodCompletedBoreholes=[];
loadReportsPage=async function(){
 const request=++eosPeriodRequest,version=eosScopeVersion,contractor=activeContractor;
 eosPeriodLoading=true;eosPeriodError='';eosPeriodRows=[];eosPeriodSourceRows=[];eosPeriodConsumables=[];renderEosPeriodReport();
 try{
  if(!contractor)throw Error('Select a contractor to prepare the report.');
  const response=await fetch(API+'/activity-report-data?contractor='+encodeURIComponent(contractor),{cache:'no-store'});
  if(!response.ok)throw Error('Could not load the operations report. Refresh to retry.');
  const bundle=await response.json();if(!Array.isArray(bundle.activities))throw Error('The operations response could not be read.');
  if(request!==eosPeriodRequest||version!==eosScopeVersion)return;
  const rows=bundle.activities.filter(r=>(!r.contractor||r.contractor===contractor)&&!isMccWeeklyReportRow(r)).map(r=>({...r,contractor:r.contractor||contractor}));
  eosPeriodSourceRows=EosProduction.cleanRows(rows).rows;eosPeriodConsumables=bundle.consumables||[];
  eosPeriodCompletedBoreholes=bundle.completed_boreholes||[];
  rememberEosProjects(rows);eosPeriodRows=EosProduction.cleanRows(rows.filter(r=>EosProduction.scopeMatch(r,eosScope))).rows;
  const select=document.getElementById('eos-period-rig'),previous=select.value;
  select.innerHTML='<option value="">All rigs</option>'+[...new Set(eosPeriodRows.map(r=>String(r.drill_rig||'Not recorded').trim()))].sort().map(r=>'<option value="'+attr(r)+'">'+esc(r)+'</option>').join('');select.value=previous;if(select.selectedIndex<0)select.value='';
  eosPeriodLoading=false;setEosPeriodRange(document.getElementById('eos-period-preset').value);
 }catch(error){if(request!==eosPeriodRequest||version!==eosScopeVersion)return;eosPeriodLoading=false;eosPeriodError=error.message;renderEosPeriodReport();}
};
function setEosPeriodRange(preset,now=new Date()){
 document.getElementById('eos-period-preset').value=preset;
 if(preset!=='custom'){
  let from='',to='';
  if(preset==='all'||preset==='month'){
   const dates=eosPeriodRows.map(r=>EosProduction.date(r.date)).filter(Boolean).sort();
   from=dates.length?(preset==='month'?dates.at(-1).slice(0,7)+'-01':dates[0]):'';to=dates.at(-1)||'';
  }else{
   // Brisbane calendar dates, independent of the viewer's device timezone.
   const parts=new Intl.DateTimeFormat('en-AU',{timeZone:'Australia/Brisbane',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
   const part=type=>Number(parts.find(p=>p.type===type).value),year=part('year'),month=part('month')-1,day=part('day');
   const date=(y,m,d)=>new Date(Date.UTC(y,m,d)).toISOString().slice(0,10);
   to=date(year,month,day);
   if(['7','30','60','90'].includes(preset))from=date(year,month,day-Number(preset)+1);
   else if(preset==='this-month')from=date(year,month,1);
   else if(preset==='last-month'){from=date(year,month-1,1);to=date(year,month,0);}
  }
  document.getElementById('eos-period-from').value=from;
  document.getElementById('eos-period-to').value=to;
 }
 renderEosPeriodReport();
}
function eosPeriodRegister(rows,options){
 const groups=new Map();
 for(const row of rows){
  const key=EosShiftCharges.key(row);
  if(!groups.has(key))groups.set(key,[]);groups.get(key).push(row);
 }
 return [...groups.values()].map(rows=>({row:rows[0],summary:EosProduction.summarise(rows,options),holes:[...new Set(rows.map(r=>r.hole_num).filter(Boolean))].join(', ')})).sort((a,b)=>EosProduction.date(a.row.date).localeCompare(EosProduction.date(b.row.date))||String(a.row.drill_rig||'').localeCompare(String(b.row.drill_rig||''))||String(a.row.shift||'').localeCompare(String(b.row.shift||'')));
}
function renderEosPeriodReport(){
 const from=document.getElementById('eos-period-from').value,to=document.getElementById('eos-period-to').value,rig=document.getElementById('eos-period-rig').value;
 const error=from&&to&&from>to?'The start date must be on or before the end date.':eosPeriodError;
 const unavailable=eosPeriodLoading||error;
 productionSet('eos-period-message',eosPeriodLoading?'Preparing operations report…':error||(!document.getElementById('eos-rig-availability-section')||typeof EosRigAvailability==='undefined'?'Report loaded. Refresh this page to load the latest report sections.':''));
 document.getElementById('eos-period-print').disabled=!!unavailable;
 document.getElementById('eos-period-document').hidden=!!unavailable;
 if(unavailable){eosPeriodSummary=null;renderEosStandbyDetails(null,false);document.getElementById('eos-print-page-style')?.remove();clearEosWeather();return;}
 const rows=eosPeriodRows.filter(r=>{const date=EosProduction.date(r.date);return date&&(!from||date>=from)&&(!to||date<=to)&&(!rig||String(r.drill_rig||'Not recorded').trim()===rig);});
 const options={...eosStandbyOptions(eosPeriodRows),completionEvents:EosProduction.completionEvents(eosPeriodRows)};
 const s=EosProduction.summarise(rows,options);eosPeriodSummary=s;
 const allDates=document.getElementById('eos-period-preset').value==='all';
 const undatedCompletions=EosProduction.undatedCompletionRows(eosPeriodRows.filter(r=>!rig||String(r.drill_rig||'Not recorded').trim()===rig),eosPeriodCompletedBoreholes,options.completionEvents);
 if(allDates){
  s.completedRows=s.completedRows.concat(undatedCompletions);s.completedHoles=s.completedRows.length;
  for(const project of s.projects)project.completedHoles+=undatedCompletions.filter(r=>String(r.project||'Unassigned project').toLowerCase()===project.label.toLowerCase()).length;
 }
 const n=productionNumber,showTables=document.getElementById('eos-period-show-tables').checked,showCharges=document.getElementById('eos-period-show-charges').checked;
 const charges=EosShiftCharges.summarise(eosPeriodSourceRows,eosPeriodConsumables);
 document.querySelectorAll('[data-shift-charge-heading]').forEach(el=>el.hidden=!showCharges);document.getElementById('eos-period-charges-note').hidden=!showCharges;
 productionSet('eos-period-contractor',activeContractor);
 productionSet('eos-period-context',eosScopeLabel());
 productionSet('eos-period-dates',from||to?[from?productionDisplayDate(from,false):'Start',to?productionDisplayDate(to,false):'Latest'].join(' – '):'No dated records');
 productionSet('eos-period-rigs-label',rig||'All rigs');
 updateEosPrintHeader();
 const drilling=contractorCategory(contractorByName(activeContractor))==='Drilling';
 const worked=EosProduction.workedHoles(rows,eosPeriodCompletedBoreholes,eosPeriodRows),completedWorked=worked.filter(h=>h.completion).length;
 if(typeof renderEosReportMap==='function')renderEosReportMap(drilling ? worked.filter(h=>h.completion) : [],eosPeriodRequest,activeContractor);
 productionSet('eos-period-narrative',rows.length?(drilling?n(s.metres)+' m · '+worked.length+' holes · ':n(s.hours)+' h · ')+s.reportCount+' plods · '+s.projects.length+' projects':'No records for these filters.');
 renderEosCostTimeInsights(s,rows,charges,drilling);
 const metrics=drilling?[['Cored',n(s.core),'m'],['Chipped / open hole',n(s.chip),'m'],['Holes worked',worked.length,completedWorked+' completed · '+(worked.length-completedWorked)+' incomplete'],[eosIncludeNonChargeableStandby?'Standby':'Chargeable standby',n(s.standbyHours),'h'],['Drilling time',n(s.drillingHours),'h'],['Source plods',s.reportCount,'']]:[['Recorded activity',n(s.hours),'h'],[eosIncludeNonChargeableStandby?'Standby':'Chargeable standby',n(s.standbyHours),'h'],['Source plods',s.reportCount,'']];
 document.getElementById('eos-period-metrics').innerHTML=metrics.map(([label,value,unit])=>'<div><span>'+label+'</span><strong>'+value+' <small>'+unit+'</small></strong></div>').join('');
 document.getElementById('eos-completed-holes').hidden=!drilling;
 productionSet('eos-completed-holes-count',completedWorked+' completed · '+(worked.length-completedWorked)+' incomplete');
 document.getElementById('eos-completed-holes-body').innerHTML=worked.map(h=>{const r=h.completion;return '<tr><td>'+esc(h.hole_num)+'<small>'+esc(h.project||'Unassigned project')+'</small></td><td>'+(r?'Completed':'Incomplete')+'<small>'+n(h.metres)+' m recorded in selection</small></td><td>'+(r?esc(r.date?productionDisplayDate(r.date,true):'Completion date not recorded')+'<small>'+esc(r.source_file||'Confirmed complete')+'</small>':'No completion recorded')+'</td></tr>';}).join('')||'<tr><td colspan="3">No named holes worked in this selection.</td></tr>';
 document.getElementById('eos-period-production-chart').hidden=!drilling;document.getElementById('eos-period-performance-section').hidden=!drilling;
 renderEosRigAvailability(rows,drilling);
 s.productionByMonth=!!document.getElementById('eos-period-monthly')?.checked;
 prepareEosWeather(s);
 document.getElementById('eos-period-chart').innerHTML=productionChart(s,'eos-period-chart-status');
 for(const [id,rows,keys,unit] of [['eos-period-project-chart',s.projects,drilling?undefined:['hours'],drilling?'m':'h']])document.getElementById(id).innerHTML=eosBarChart(rows,keys,unit);
 document.getElementById('eos-period-time-chart').innerHTML=eosDailyTimeChart(s);
 document.getElementById('eos-period-standby-chart').innerHTML=eosStandbyChart(s);
 renderEosStandbyDetails(s,showCharges);
 document.getElementById('eos-period-performance').innerHTML=eosPerformanceFigures(s);document.getElementById('eos-period-rate-chart').innerHTML=eosRateChart(s);document.getElementById('eos-period-daily').innerHTML=showTables?eosDailyRows(s):'';
 productionSet('eos-period-standby-note',eosStandbyNote(s));renderEosOtherActivities('eos-period',s);
 document.getElementById('eos-period-projects').innerHTML=showTables?productionSummaryRows(s.projects):'';
 productionSet('eos-period-standby-summary',n(s.standbyHours)+' hours'+(s.standbyPercent===null?'':', '+n(s.standbyPercent)+'% of displayed activity time')+'.'+(s.missingStandbyTime?' '+s.missingStandbyTime+' standby entries have no usable duration.':''));
 document.getElementById('eos-period-standby').innerHTML=!showTables?'':s.reasons.map(r=>'<tr><td>'+esc(r.label)+(r.missing?' · '+r.missing+' missing duration':'')+'</td><td class="num">'+n(r.hours)+'</td><td class="num">'+r.rows+'</td></tr>').join('')||'<tr><td colspan="3">No standby recorded.</td></tr>';
 document.getElementById('eos-period-register').innerHTML=eosPeriodRegister(rows,options).map(({row:r,summary:s,holes})=>'<tr><td>'+esc(productionDisplayDate(r.date,true))+'<small>'+esc(r.shift||'Shift not recorded')+'</small></td><td>'+esc(r.project||'Unassigned project')+'<small>'+esc(r.drill_rig||'Rig not recorded')+'</small></td><td>'+esc(r.source_file||'Manual entry')+'<small>'+esc(holes||'Hole not recorded')+'</small></td>'+['core','chip','other','standbyHours','hours'].map(k=>'<td class="num">'+n(s[k])+(k==='hours'&&s.missingTime?' *':'')+'</td>').join('')+(showCharges?eosShiftChargeCells(charges.get(EosShiftCharges.key(r))):'')+'</tr>').join('')||'<tr><td colspan="'+(showCharges?11:8)+'">No shifts recorded.</td></tr>';
 renderEosRegisterTotals(rows,charges,s,showCharges);
 productionSet('eos-period-generated','Prepared '+new Date().toLocaleString('en-AU',{dateStyle:'medium',timeStyle:'short',timeZone:'Australia/Brisbane'})+' AEST');
}
printPeriodReport=function(){if(!eosPeriodSummary)return;prepareEosPrint();window.print();};
let eosPrintScroll=null;
function prepareEosPrint(){if(!document.body.classList.contains('lmp-contractor-active')&&isPageActive('reports')&&eosPeriodSummary){
 const main=document.querySelector('main');
 if(!eosPrintScroll)eosPrintScroll={x:window.scrollX,y:window.scrollY,mainX:main.scrollLeft,mainY:main.scrollTop};
 main.scrollTo(0,0);window.scrollTo(0,0);
 document.body.classList.add('eos-period-print');updateEosPrintHeader();document.getElementById('eos-print-page-style').media='print';
}}
window.addEventListener('beforeprint',prepareEosPrint);
window.addEventListener('afterprint',()=>{document.body.classList.remove('eos-period-print');const style=document.getElementById('eos-print-page-style');if(style)style.media='not all';if(eosPrintScroll){const position=eosPrintScroll;eosPrintScroll=null;document.querySelector('main').scrollTo(position.mainX,position.mainY);window.scrollTo(position.x,position.y);}});

function toggleEosPeriodTables(){renderEosPeriodReport();document.querySelectorAll('#eos-period-document .eos-period-data-table').forEach(el=>el.hidden=!document.getElementById('eos-period-show-tables').checked);}

function eosShiftChargeCell(charge){
 if(!charge)return '<td class="num eos-shift-charge">—</td>';
 const incomplete=charge.unpriced||charge.sharedMaterials||charge.excluded;
 const value=charge.priced?cur(charge.total)+(incomplete?' *':''):'—';
 const notes=[charge.unpriced?charge.unpriced+' unpriced lines':'',charge.sharedMaterials?'Shared materials not allocated':'',charge.excluded?'Weekly-billed lines excluded':''].filter(Boolean);
 return '<td class="num eos-shift-charge">'+value+(notes.length?'<small>'+esc(notes.join(' · '))+'</small>':'')+'</td>';
}
function eosChargeAmount(charge,component){
 if(!charge)return '—';
 const priced=component==='total'?charge.priced:charge[component+'Priced'];
 const incomplete=component==='total'?charge.unpriced||charge.sharedMaterials||charge.excluded:charge[component+'Unpriced']||(component==='activity'?charge.excluded:charge.sharedMaterials);
 const value=component==='total'?charge.total:charge[component+'Total'];
 // An absent supply entry means no recorded supply charge; missing prices stay unknown.
 return (priced||!incomplete?cur(value):'—')+(incomplete?' *':'');
}
function eosShiftChargeCells(charge){
 return '<td class="num">'+eosChargeAmount(charge,'activity')+'</td><td class="num">'+eosChargeAmount(charge,'material')+'</td>'+eosShiftChargeCell(charge);
}
function renderEosRegisterTotals(rows,charges,summary,showCharges){
 const totals=EosShiftCharges.periodTotals(rows,charges),el=document.getElementById('eos-period-charge-totals');el.hidden=!showCharges;
 el.innerHTML=showCharges?['activity','material','total'].map((component,i)=>'<div'+(component==='total'?' class="eos-register-grand-total"':'')+'><span>'+['Activity charges','Supplies','Total charges'][i]+'</span><strong>'+eosChargeAmount(totals,component)+'</strong><small>'+(component==='total'?totals.shifts+' displayed shifts · ex GST':'AUD · ex GST')+'</small></div>').join('')+(totals.partial?'<p class="eos-document-note">Partial total: some charges are unpriced, shared or billed separately. See the marked shifts below.</p>':''):'';
 document.getElementById('eos-period-register-total').innerHTML=rows.length?'<tr><th colspan="3" scope="row">Total · '+totals.shifts+' shifts</th>'+['core','chip','other','standbyHours','hours'].map(k=>'<td class="num">'+productionNumber(summary[k])+(k==='hours'&&summary.missingTime?' *':'')+'</td>').join('')+(showCharges?['activity','material','total'].map(k=>'<td class="num">'+eosChargeAmount(totals,k)+'</td>').join(''):'')+'</tr>':'';
}

// Repeat the actual branded HTML header through the print table's header group.
// Page margins reserve paper space only; the header keeps its screen typography and layout.
function updateEosPrintHeader(){
 let style=document.getElementById('eos-print-page-style');if(!style){style=document.createElement('style');style.id='eos-print-page-style';style.media='not all';document.head.append(style);}
 style.textContent='@page{size:A4 portrait;margin:12mm 12mm 14mm;}';
}

function renderEosCostTimeInsights(s,rows,charges,drilling){
 const el=document.getElementById('eos-cost-time-insights');el.hidden=!drilling;if(!drilling)return;
 const cost=EosShiftCharges.fullCostByMethod(rows,charges,EosProduction),active=s.drillingHours,inactive=Math.max(0,s.displayedHours-active),pct=s.displayedHours>0?active/s.displayedHours*100:null;
 const money=v=>v==null?'—':v.toLocaleString('en-AU',{style:'currency',currency:'AUD'}),n=productionNumber;
 const labels={core:'Coring',chip:'Chipping / open hole',other:'Other / unclassified'},metres=v=>v.toLocaleString('en-AU',{maximumFractionDigits:3});
 const mark=cost.partial?' *':'';
 const costBasis=cost.allocationBasis==='unpriced'?'Charges not yet priced · '+metres(cost.metres)+' m':money(cost.total)+' ÷ '+metres(cost.metres)+' m';
 const methodTable='<table class="eos-method-costs"><caption>Full cost by method · allocated</caption><thead><tr><th>Method / mix</th><th class="num">Metres</th><th class="num">Allocated total</th><th class="num">Full cost $ / m</th></tr></thead><tbody>'+cost.methods.filter(m=>m.method!=='other'||m.metres>0).map(m=>'<tr><th scope="row">'+labels[m.method]+'<small>'+(m.share==null?'No metres':n(m.share)+'% of metres')+'</small></th><td class="num">'+metres(m.metres)+'</td><td class="num">'+money(m.total)+(m.total==null?'':mark)+'</td><td class="num"><strong>'+money(m.perMetre)+(m.perMetre==null?'':mark)+'</strong></td></tr>').join('')+'</tbody></table>';
 const basis=cost.allocationBasis==='missing_drilling_time'?'Method allocation unavailable: drilling time is missing. The period total still includes all recorded charges.':cost.allocationBasis==='single_method'?'All period costs assigned to the only recorded drilling method.':cost.allocationBasis==='drilling_hours'?'Shared costs, including days with no drilling, allocated by recorded drilling hours.':cost.allocationBasis==='no_shared_cost'?'No shared costs to allocate in this selection.':cost.allocationBasis==='unpriced'?'Cost per metre is unavailable until charges are priced.':'No drilling metres recorded for these costs.';
 el.innerHTML='<div class="eos-cost-summary"><div class="eos-cost-per-m"><span>Total cost per metre'+(cost.partial?' · partial':'')+'</span><strong>'+money(cost.perMetre)+' <small>/ m</small></strong></div><div class="eos-cost-basis"><strong>'+costBasis+'</strong><small>Drilling, standby, travel, setup and supplies · ex GST</small></div></div><div class="eos-method-comparison">'+methodTable+'<p class="eos-document-note">'+basis+'</p></div><div class="eos-drilling-time"><div class="eos-time-labels"><strong>Active drilling '+(pct==null?'—':n(pct)+'%')+'</strong><span>Inactive '+(pct==null?'—':n(100-pct)+'%')+'</span></div><div class="eos-utilisation-bar" role="img" aria-label="'+(pct==null?'No recorded activity time':'Active drilling '+n(pct)+' percent; inactive '+n(100-pct)+' percent')+'"><i style="width:'+(pct||0)+'%"></i></div><div class="eos-time-labels"><span>'+n(active)+' h drilling</span><span>'+n(inactive)+' h other included activity</span></div></div>'+(cost.partial?'<p class="eos-document-note">* Partial: unpriced, unmatched or separately billed charges are excluded from these recorded totals.</p>':'');
}

function renderEosRigAvailability(rows,drilling){
 const section=document.getElementById('eos-rig-availability-section');if(!section)return;
 section.hidden=!drilling||typeof EosRigAvailability==='undefined';if(section.hidden)return;
 const s=EosRigAvailability.summarise(rows),n=productionNumber,pct=v=>v===null?'—':n(v)+'%',labels={repairs:'Repairs / breakdown',maintenance:'Maintenance / servicing',inspections:'Rig inspections'};
 document.getElementById('eos-rig-availability-metrics').innerHTML=[['Recorded availability',pct(s.availability),s.missing?'Partial · missing durations':'Of recorded rig hours'],['Repairs / breakdown',n(s.repairs),'h'],['Maintenance / servicing',n(s.maintenance),'h'],['Rig inspections',n(s.inspections),'h']].map(([label,value,unit])=>'<div><span>'+label+'</span><strong>'+value+'</strong><small>'+unit+'</small></div>').join('');
 document.getElementById('eos-rig-availability-body').innerHTML=s.rigs.map(r=>'<tr><td>'+esc(r.rig)+(r.missing?'<small>Partial · '+r.missing+' missing durations</small>':'')+'</td>'+['hours','repairs','maintenance','inspections','downtime'].map(k=>'<td class="num">'+n(r[k])+'</td>').join('')+'<td class="num"><strong>'+pct(r.availability)+'</strong></td></tr>').join('')||'<tr><td colspan="7">No rig activity recorded for these filters.</td></tr>';
 productionSet('eos-rig-events-count','('+s.entries.length+')');
 document.getElementById('eos-rig-events-body').innerHTML=s.entries.sort((a,b)=>EosProduction.date(a.row.date).localeCompare(EosProduction.date(b.row.date))).map(({row:r,category,hours})=>'<tr><td>'+esc(productionDisplayDate(r.date,true))+'<small>'+esc(r.drill_rig||'Rig not recorded')+'</small></td><td>'+esc(labels[category])+': '+esc(r.notes||r.code)+'<small>'+esc(r.code||'Uncoded')+' · '+esc(r.source_file||'Manual entry')+'</small></td><td class="num">'+(hours===null?'Not recorded':n(hours))+'</td></tr>').join('')||'<tr><td colspan="3">No repairs, maintenance or inspections recorded.</td></tr>';
}
