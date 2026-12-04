/* The earthworks production document uses reviewed values, never billing estimates. */
(()=>{
 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const number=value=>value!==null&&value!==undefined&&value!==''&&Number.isFinite(Number(value))&&Number(value)>=0;
 const n=value=>Number(value).toLocaleString('en-AU',{maximumFractionDigits:2});
 const money=value=>Number(value).toLocaleString('en-AU',{style:'currency',currency:'AUD'});
 const colours={productive:'#315d49',safety:'#8caf96',travel:'#7c98ad',support:'#8e9b90',standby:'#c5aa70',delay:'#b57b64',break:'#b2bfa7',unclassified:'#aab4ae'};
 const chunks=(rows,size=6)=>Array.from({length:Math.ceil(rows.length/size)},(_,i)=>rows.slice(i*size,(i+1)*size));
 const identity=value=>{const text=String(value||'').trim();return !text||/^(?:ditto|same|n\/?a|unknown|〃)$/i.test(text)||!/[\p{L}\p{N}]/u.test(text)?'':text;};
 function periodKey(row,period){
  const value=row.date;if(!/^\d{4}-\d{2}-\d{2}$/.test(value||''))return 'Undated';
  if(period==='month')return value.slice(0,7);
  if(period==='week'){const date=new Date(value+'T00:00:00Z');date.setUTCDate(date.getUTCDate()-(date.getUTCDay()+6)%7);return date.toISOString().slice(0,10);}
  return value;
 }
 function summarise(rows,keyOf){
  const groups=new Map();
  for(const row of rows){const info=keyOf(row),key=info.key;let group=groups.get(key);if(!group){group={...info,count:0,hours:0,hoursKnown:0,cents:0,costKnown:0,machine:0,machineKnown:0};groups.set(key,group);}
   group.count++;
   if(number(row.activity_hours)){group.hours+=Number(row.activity_hours);group.hoursKnown++;}
   if(number(row.cost)){group.cents+=Math.round(Number(row.cost)*100);group.costKnown++;}
   // A shift meter or a day-rate quantity is never substituted for machine hours.
   if(row.reviewed===true&&number(row.activity_hours)&&number(row.machine_hours)&&Number(row.machine_hours)+Number(row.standby_hours||0)<=Number(row.activity_hours)+0.0001){group.machine+=Number(row.machine_hours);group.machineKnown++;}
  }
  return [...groups.values()];
 }
 function measure(group,type){const field=type==='cost'?'cost':type==='machine'?'machine':'hours';return {value:field==='cost'?group.cents/100:group[field],known:group[field+'Known'],missing:group.count-group[field+'Known']};}
 function bars(groups,{id,title,type='hours',note='',colour}){
  const max=Math.max(0,...groups.map(group=>measure(group,type).value)),format=type==='cost'?money:value=>n(value)+' h';
  if(!groups.length)return ['<figure class="lmp-chart lmp-chart-empty" data-lmp-chart="'+id+'"><figcaption><strong>'+esc(title)+'</strong></figcaption><div class="lmp-empty-diagram" aria-hidden="true"><i></i><i></i><i></i></div><span class="lmp-chart-no-data">No imported activities in this selection</span></figure>'];
  return chunks(groups).map((part,index)=>'<figure class="lmp-chart" data-lmp-chart="'+id+'"><figcaption><strong>'+esc(title)+'</strong>'+(groups.length>6?'<small>'+((index*6)+1)+'-'+(index*6+part.length)+' of '+groups.length+'</small>':'')+'</figcaption>'+(note?'<div class="lmp-chart-note">'+esc(note)+'</div>':'')+'<div class="lmp-chart-bars">'+part.map(group=>{
   const item=measure(group,type),fill=colour||group.colour||colours.productive,width=max>0?Math.max(0,item.value/max*100):0,display=item.known?format(item.value):'Needs review';
   return '<div class="lmp-chart-row" data-label="'+esc(group.label)+'" data-value="'+(item.known?item.value:'')+'" data-known="'+item.known+'" data-missing="'+item.missing+'"><div class="lmp-chart-label"><span>'+esc(group.label)+'</span><strong>'+esc(display)+(item.known&&item.missing?' <span class="lmp-partial">*</span>':'')+'</strong></div><svg class="lmp-bar-svg'+(!item.known?' is-unknown':'')+'" viewBox="0 0 100 9" preserveAspectRatio="none" role="img" aria-label="'+esc(group.label+': '+display+(item.missing?', '+item.missing+' rows need review':''))+'"><rect x="0" y="0" width="100" height="9" rx="1" fill="#edf1ed"/>'+(item.known?'<rect x="0" y="0" width="'+width+'" height="9" rx="1" fill="'+fill+'"/>':'<path d="M0 4.5 H100" fill="none" stroke="#c5aa70" stroke-width="1" stroke-dasharray="2 2"/>')+'</svg><small class="lmp-chart-count">'+item.known+' reviewed '+(item.known===1?'row':'rows')+(item.missing?' · '+item.missing+' needing review':'')+'</small></div>';
  }).join('')+'</div></figure>');
 }
 function pair(left,right=[]){const cards=[];for(let i=0;i<Math.max(left.length,right.length);i++){if(left[i])cards.push(left[i]);if(right[i])cards.push(right[i]);}return '<div class="lmp-chart-pairs">'+chunks(cards,2).map(row=>'<div class="lmp-chart-pair">'+row.join('')+'</div>').join('')+'</div>';}
 const categoryNames={productive:'Active work',safety:'Safety / pre-start',travel:'Travel / mobilisation',support:'Support / servicing',standby:'Standby',delay:'Delay / breakdown',break:'Break',unclassified:'Unclassified'};
 const chartPalette=['#315d49','#8caf96','#7c98ad','#c5aa70','#8e9b90','#b57b64','#b2bfa7','#aab4ae'];
 function donut(groups,{id,title,type='hours',note=''}){
  const parts=groups.length?chunks(groups,8):[[]],format=type==='cost'?money:value=>n(value)+' h';
  return parts.map((part,index)=>{
   const values=part.map(group=>({...group,...measure(group,type)})),total=values.reduce((sum,item)=>sum+item.value,0),known=values.reduce((sum,item)=>sum+item.known,0),missing=values.reduce((sum,item)=>sum+item.missing,0),circ=2*Math.PI*60;let offset=0;
   const segments=values.map((item,i)=>{const length=total?item.value/total*circ:0,colour=item.colour||chartPalette[i%chartPalette.length],circle='<circle data-label="'+esc(item.label)+'" data-value="'+(item.known?item.value:'')+'" cx="90" cy="90" r="60" fill="none" stroke="'+colour+'" stroke-width="22" stroke-dasharray="'+length+' '+(circ-length)+'" stroke-dashoffset="'+(-offset)+'" transform="rotate(-90 90 90)"><title>'+esc(item.label+': '+(item.known?format(item.value):'Needs review'))+'</title></circle>';offset+=length;return circle;}).join('');
   const centre=known?(type==='cost'?money(total):n(total)):groups.length?'Needs review':'No data';
   const legend=values.map((item,i)=>'<div class="lmp-donut-key lmp-chart-row" data-label="'+esc(item.label)+'" data-value="'+(item.known?item.value:'')+'" data-known="'+item.known+'" data-missing="'+item.missing+'"><i style="background:'+(item.colour||chartPalette[i%chartPalette.length])+'"></i><div><span>'+esc(item.label)+'</span><strong>'+(item.known?esc(format(item.value)):'Needs review')+(total&&item.known?' <small>'+n(item.value/total*100)+'%</small>':'')+(item.known&&item.missing?' *':'')+'</strong><small>'+item.known+' reviewed '+(item.known===1?'row':'rows')+(item.missing?' · '+item.missing+' needing review':'')+'</small></div></div>').join('');
   return '<figure class="lmp-chart lmp-donut-chart" data-lmp-chart="'+id+'" data-chart-type="donut"><figcaption><strong>'+esc(title)+'</strong>'+(parts.length>1?'<small>'+(index*8+1)+'-'+(index*8+part.length)+' of '+groups.length+'</small>':'')+'</figcaption><div class="lmp-donut-layout"><svg viewBox="0 0 180 180" role="img" aria-label="'+esc(title+': '+(known?format(total):groups.length?'needs review':'no imported activities'))+'"><circle cx="90" cy="90" r="60" fill="none" stroke="#edf1ed" stroke-width="22"/>'+segments+'<text x="90" y="88" text-anchor="middle" class="lmp-donut-total" style="font-size:'+(centre.length>10?13:type==='cost'?17:22)+'px">'+esc(centre)+'</text><text x="90" y="107" text-anchor="middle" class="lmp-donut-unit">'+(known?(type==='cost'?'reviewed AUD':'confirmed hours'):'')+'</text></svg><div class="lmp-donut-legend">'+legend+'</div></div><div class="lmp-chart-note lmp-donut-note">'+esc(!groups.length?'No imported activities in this selection':note+(parts.length>1?' · Share of this panel subtotal':'')+(missing?' · '+missing+' rows needing review':''))+'</div></figure>';
  });
 }
 function trend(groups,categories,{id,title,type='hours',note=''}){
  const isCost=type==='cost',max=Math.max(0,...groups.map(group=>measure(group,type).value)),top=26,bottom=215,left=64,right=760,w=800,h=304,scale=(bottom-top)/(max||1);
  const format=value=>isCost?money(value):n(value)+' h',y=value=>bottom-value*scale;
  const legend=!isCost?'<div class="lmp-trend-legend">'+categories.map(item=>'<span><i style="background:'+item.colour+'"></i>'+esc(item.label)+'</span>').join('')+'</div>':'';
  return (groups.length?chunks(groups,12):[[]]).map((part,index)=>{
   const step=(right-left)/Math.max(part.length,1),x=i=>left+(i+.5)*step;
   let svg='<svg viewBox="0 0 '+w+' '+h+'" role="img" aria-label="'+esc(title)+'"><title>'+esc(title+'; '+note)+'</title>';
   for(let i=0;i<=4;i++){const value=(max||1)*i/4;svg+='<path d="M'+left+' '+y(value)+'H'+right+'" stroke="#e2e8e2"/><text x="'+(left-9)+'" y="'+(y(value)+4)+'" text-anchor="end" class="lmp-axis-label">'+esc(isCost?'$'+n(value):n(value))+'</text>';}
   let line='',previous=false;
   part.forEach((group,i)=>{const item=measure(group,type),cx=x(i),width=Math.min(42,step*.62),dateLabel=group.label;let content='';
    if(isCost){if(item.known&&group.key!=='Undated'){line+=(previous?'L':'M')+cx+' '+y(item.value)+' ';previous=true;}else previous=false;
     content=item.known?'<circle cx="'+cx+'" cy="'+y(item.value)+'" r="4" fill="'+(group.key==='Undated'?colours.unclassified:colours.productive)+'"/>':'<path d="M'+(cx-5)+' '+(bottom-5)+'l10 10m-10 0l10-10" stroke="#b57b64" stroke-width="2"/>';
    }else{let offset=0;content=categories.map(category=>{const value=group.parts?.[category.key]||0,rect='<rect data-category="'+esc(category.key)+'" data-hours="'+value+'" x="'+(cx-width/2)+'" y="'+y(offset+value)+'" width="'+width+'" height="'+(value*scale)+'" fill="'+category.colour+'"><title>'+esc(dateLabel+' · '+category.label+': '+n(value)+' h')+'</title></rect>';offset+=value;return rect;}).join('');if(!item.known)content+='<path d="M'+(cx-5)+' '+(bottom-5)+'l10 10m-10 0l10-10" stroke="#b57b64" stroke-width="2"/>';}
    svg+='<g class="lmp-chart-row lmp-trend-point" data-label="'+esc(group.label)+'" data-value="'+(item.known?item.value:'')+'" data-known="'+item.known+'" data-missing="'+item.missing+'"><title>'+esc(group.label+': '+(item.known?format(item.value):'Needs review')+(item.missing?' · '+item.missing+' rows need review':''))+'</title>'+content+'<text x="'+cx+'" y="'+(item.known?Math.max(13,y(item.value)-9):bottom-16)+'" text-anchor="middle" class="lmp-point-value">'+esc(item.known?(isCost?'$'+n(item.value):n(item.value))+(item.missing?'*':''):'?')+'</text><text transform="translate('+cx+','+(bottom+18)+') rotate(-48)" text-anchor="end" class="lmp-axis-label">'+esc(dateLabel)+'</text></g>';
   });
   if(isCost&&line)svg+='<path class="lmp-cost-line" d="'+line+'" fill="none" stroke="'+colours.productive+'" stroke-width="2"/>';
   if(!part.length)svg+='<text x="400" y="122" text-anchor="middle" class="lmp-chart-no-data">No imported activities in this selection</text>';
   svg+='</svg>';
   const missing=part.reduce((sum,group)=>sum+measure(group,type).missing,0);
   return '<figure class="lmp-chart lmp-trend-chart" data-lmp-chart="'+id+'" data-chart-type="'+(isCost?'line':'stacked-columns')+'"><figcaption><strong>'+esc(title)+'</strong>'+(groups.length>12?'<small>'+(index*12+1)+'-'+(index*12+part.length)+' of '+groups.length+'</small>':'')+'</figcaption>'+legend+svg+'<div class="lmp-chart-note">'+esc(note+(missing?' · '+missing+' rows needing review':'')+' · ? Unknown; * partial'+(part.some(group=>group.key==='Undated')?' · Undated shown separately':''))+'</div></figure>';
  });
 }
 function dailyWork(rows,category,from,to,weather){
  const recorded=rows.map(row=>row.date).filter(value=>/^\d{4}-\d{2}-\d{2}$/.test(value||'')).sort(),start=from||recorded[0],end=to||recorded.at(-1),dates=[];
  if(start&&end&&start<=end){for(let day=new Date(start+'T00:00:00Z'),last=new Date(end+'T00:00:00Z');day<=last;day.setUTCDate(day.getUTCDate()+1))dates.push(day.toISOString().slice(0,10));}
  const byDate=new Map(summarise(rows,row=>({key:row.date||'Undated',label:row.date||'Undated'})).map(group=>{group.parts={active:0,other:0,unclassified:0};return [group.key,group];}));
  for(const row of rows)if(number(row.activity_hours)){const group=byDate.get(row.date||'Undated'),key=category(row)==='productive'?'active':category(row)==='unclassified'?'unclassified':'other';group.parts[key]+=Number(row.activity_hours);}
  const parts=[{key:'active',label:'Active earthworks',colour:'#315d49'},{key:'other',label:'Other work',colour:'#7c98ad'},{key:'unclassified',label:'Unclassified',colour:'#aab4ae'}],max=Math.max(0,...dates.map(day=>byDate.get(day)?.hours||0)),left=54,right=986,top=28,bottom=232,scale=(bottom-top)/(max||1),y=value=>bottom-value*scale;
  const undated=byDate.get('Undated')?.count||0;
  return (dates.length?chunks(dates,14):[[]]).map((days,index)=>{
   const step=932/Math.max(days.length,1);let missing=0,noEntries=0;
   let svg='<svg class="lmp-daily-work-svg" viewBox="0 0 1000 330" role="img" aria-label="Daily active earthworks and other work in confirmed hours">';
   for(let i=0;i<=4;i++){const value=(max||1)*i/4;svg+='<path d="M'+left+' '+y(value)+'H'+right+'" stroke="#e2e8e2"/><text x="'+(left-9)+'" y="'+(y(value)+4)+'" text-anchor="end" class="lmp-axis-label">'+n(value)+'</text>';}
   for(let i=0;i<days.length;i++){const date=days[i],group=byDate.get(date)||{count:0,hours:0,hoursKnown:0,parts:{}},cx=left+(i+.5)*step,width=Math.min(42,step*.65),unknown=group.count-group.hoursKnown;missing+=unknown;if(!group.count)noEntries++;let offset=0;
    svg+='<g class="lmp-chart-row lmp-daily-work-point" data-label="'+date+'" data-value="'+(group.hoursKnown?group.hours:'')+'" data-known="'+group.hoursKnown+'" data-missing="'+unknown+'" data-count="'+group.count+'"><title>'+esc(date+': '+(group.hoursKnown?n(group.hours)+' h':group.count?'Needs time review':'No imported activities')+(unknown?' · '+unknown+' rows needing review':''))+'</title>';
    for(const part of parts){const value=group.parts[part.key]||0;svg+='<rect data-category="'+part.key+'" data-hours="'+value+'" x="'+(cx-width/2)+'" y="'+y(offset+value)+'" width="'+width+'" height="'+(value*scale)+'" fill="'+part.colour+'"><title>'+esc(date+' · '+part.label+': '+n(value)+' h')+'</title></rect>';offset+=value;}
    if(!group.hoursKnown)svg+=group.count?'<path d="M'+(cx-5)+' '+(bottom-5)+'l10 10m-10 0l10-10" stroke="#b57b64" stroke-width="2"/>':'<circle cx="'+cx+'" cy="'+bottom+'" r="3" fill="#fff" stroke="#aab4ae"/>';
    svg+='<text x="'+cx+'" y="'+(group.hoursKnown?Math.max(14,y(group.hours)-9):bottom-14)+'" text-anchor="middle" class="lmp-point-value">'+(group.hoursKnown?n(group.hours)+(unknown?'*':''):group.count?'?':'—')+'</text><text transform="translate('+cx+','+(bottom+18)+') rotate(-48)" text-anchor="end" class="lmp-axis-label">'+date+'</text></g>';
   }
   if(!days.length)svg+='<text x="500" y="132" text-anchor="middle" class="lmp-chart-no-data">No dated imported activities in this selection</text>';
   svg+='</svg>';
   const weatherPlot=window.LmpWeather?.render(days,weather)||'<div class="lmp-chart-note">Weather unavailable</div>';
   const legend='<div class="lmp-trend-legend">'+parts.map(part=>'<span><i style="background:'+part.colour+'"></i>'+part.label+'</span>').join('')+'<span class="lmp-hours-unit">Confirmed hours / day</span></div>';
   return '<figure class="lmp-chart lmp-daily-work-chart" data-lmp-chart="daily-work" data-chart-type="stacked-columns"><figcaption><strong>Daily active earthworks vs other work</strong>'+(dates.length>14?'<small>'+(index*14+1)+'-'+(index*14+days.length)+' of '+dates.length+' days</small>':'')+'</figcaption>'+weatherPlot+legend+svg+'<div class="lmp-chart-note">'+esc('Active earthworks = productive activities · Other work = safety, travel, support, standby, delays and breaks'+(missing?' · '+missing+' rows need time review':'')+(noEntries?' · '+noEntries+' days have no imported entries':'')+(undated?' · '+undated+' undated rows excluded from the daily chart':'')+' · ? Unknown; — no entries; * partial')+'</div></figure>';
  }).join('');
 }
 function coverage(kind,title,known,total,knownLabel,missingLabel,colour){const missing=total-known;return '<div class="lmp-review-meter" data-kind="'+kind+'" data-known="'+known+'" data-missing="'+missing+'"><div><strong>'+esc(title)+'</strong><span>'+known+' / '+total+'</span></div><svg viewBox="0 0 100 10" preserveAspectRatio="none" role="img" aria-label="'+esc(title+': '+known+' '+knownLabel+', '+missing+' '+missingLabel)+'"><rect width="100" height="10" rx="1" fill="#edf1ed"/>'+(total?'<rect width="'+(known/total*100)+'" height="10" rx="1" fill="'+colour+'"/>':'')+'</svg><small><i style="background:'+colour+'"></i>'+known+' '+esc(knownLabel)+' <i style="background:#edf1ed"></i>'+missing+' '+esc(missingLabel)+'</small></div>';}
 const section=(id,number,title,content)=>'<section id="lmp-report-'+id+'" class="eos-document-section lmp-document-section"><h3><span>'+number+'</span>'+esc(title)+'</h3>'+content+'</section>';
 function render({rows=[],activityCodes=[],from='',to='',period='day',context='',search='',basis='',weather={}}){
  const catalog=new Map(activityCodes.map(item=>[item.code,item]));
  const category=row=>{if(!row.activity_code)return 'unclassified';const value=catalog.get(row.activity_code)?.category||row.activity_category||'unclassified';return categoryNames[value]?value:'unclassified';};
  const activities=summarise(rows,row=>{const code=row.activity_code||'',item=catalog.get(code);return {key:code,label:code?code+' · '+(item?.label||row.activity_label||code):'Unclassified',colour:colours[item?.category||row.activity_category]||colours.unclassified};});
  const order=new Map(activityCodes.map((item,index)=>[item.code,index]));activities.sort((a,b)=>(order.get(a.key)??999)-(order.get(b.key)??999));
  const totals=summarise(rows,()=>({key:'all',label:'All activities'}))[0]||{count:0,hours:0,hoursKnown:0,cents:0,costKnown:0};
  const alloc=field=>summarise(rows,row=>{const label=identity(row[field]),missing='Unallocated '+field;return {key:(label||missing).toLocaleLowerCase('en-AU'),label:label||missing,colour:label?colours.productive:colours.unclassified};}).sort((a,b)=>b.cents-a.cents||a.label.localeCompare(b.label));
  const periods=summarise(rows,row=>({key:periodKey(row,period),label:periodKey(row,period),colour:row.date?colours.productive:colours.unclassified})).sort((a,b)=>a.key.localeCompare(b.key));
  const categories=summarise(rows,row=>({key:category(row),label:categoryNames[category(row)],colour:colours[category(row)]}));
  categories.sort((a,b)=>Object.keys(categoryNames).indexOf(a.key)-Object.keys(categoryNames).indexOf(b.key));
  const periodMap=new Map(periods.map(group=>{group.parts={};return [group.key,group];}));for(const row of rows)if(number(row.activity_hours)){const group=periodMap.get(periodKey(row,period)),key=category(row);group.parts[key]=(group.parts[key]||0)+Number(row.activity_hours);}
  const equipment=summarise(rows,row=>{const name=identity(row.equipment_id);return {key:name?name.replace(/[\s-]+/g,'').toUpperCase():'',label:name||'Equipment not recorded',colour:name?colours.productive:colours.unclassified};}).sort((a,b)=>b.machine-a.machine||a.label.localeCompare(b.label));
  const periodLabel={day:'Daily',week:'Weekly (Monday)',month:'Monthly'}[period]||'Daily';
  const dates=[from||'Earliest',to||'Latest'].join(' to ')+' · '+periodLabel;
  const header=window.DrillOpsReport.header('EOS','Production report · LMP',context,dates);
  const count=rows.length,knownCode=rows.filter(row=>row.activity_code).length,sourceCount=new Set(rows.map(row=>row.report_id).filter(Boolean)).size;
  const metrics='<div class="eos-document-metrics lmp-document-metrics"><div><span>Imported activities</span><strong>'+count+' <small>rows</small></strong></div><div><span>Confirmed activity time</span><strong>'+(totals.hoursKnown?n(totals.hours)+' <small>h'+(totals.hoursKnown<count?' *':'')+'</small>':count?'Needs review':'—')+'</strong></div><div><span>Reviewed base cost</span><strong>'+(totals.costKnown?money(totals.cents/100)+(totals.costKnown<count?' <small>*</small>':''):count?'Needs review':'—')+'</strong></div></div>';
  const review='<div class="lmp-review-coverage">'+coverage('coding','Activity coding',knownCode,count,'coded','unclassified',colours.productive)+coverage('hours','Time review',totals.hoursKnown,count,'confirmed','need review',colours.travel)+coverage('cost','Cost review',totals.costKnown,count,'reviewed','unresolved',colours.safety)+'</div>';
  let body=section('overview','01','Work recorded',metrics+'<div class="lmp-report-key"><span>'+sourceCount+' source '+(sourceCount===1?'page':'pages')+'</span><span>* Partial total</span><span>Hours: reviewed intervals only</span><span>Costs: reviewed base charges</span></div>');
  body+=section('daily','02','Daily earthworks activity',dailyWork(rows,category,from,to,weather));
  body+=section('activity','03','Activity breakdown',review+pair(donut(categories,{id:'activity-hours',title:'Activity time mix',note:'Share of confirmed hours; not fleet utilisation'}),bars(activities,{id:'activity-cost',title:'Reviewed cost by activity',type:'cost'})));
  const workstreams=alloc('workstream').map((group,i)=>({...group,colour:group.label==='Unallocated workstream'?colours.unclassified:chartPalette[i%chartPalette.length]}));
  body+=section('allocation','04','Where costs belong',pair(donut(workstreams,{id:'workstream-cost',title:'Cost allocation by workstream',type:'cost',note:'Share of reviewed base costs'}),bars(alloc('site'),{id:'site-cost',title:'Reviewed cost by site',type:'cost'})));
  body+=section('period','05','Cost through the period',trend(periods,categories,{id:'period-cost',title:periodLabel+' reviewed cost trend',type:'cost',note:'Reviewed base costs (AUD)'+(period==='week'?' · Week commencing Monday':'')}).join(''));
  body+=section('equipment','06','Equipment hours',pair(bars(equipment,{id:'equipment-hours',title:'Reviewed machine hours',type:'machine',note:'Entered machine hours within confirmed intervals; day-rate quantities excluded.'})));
  const prepared=new Date().toLocaleString('en-AU',{dateStyle:'medium',timeStyle:'short',timeZone:'Australia/Brisbane'});
  const footer='<footer class="eos-document-footer lmp-document-footer"><p>'+esc(basis||'Reviewed base charges only. GST, minimums, standby and mobilisation require reconciliation.')+'</p><div><span>Prepared '+esc(prepared)+' AEST</span><span>DrillOps EOS · Operations record</span></div></footer>';
  return '<article id="lmp-report-document" class="eos-operations-document lmp-visual-report" aria-label="LMP Production Report"><table class="eos-print-frame" role="presentation"><thead><tr><td>'+header+'</td></tr></thead><tbody><tr><td class="eos-print-content">'+(search?'<div class="lmp-report-filter">Search: '+esc(search)+'</div>':'')+body+footer+'</td></tr></tbody></table></article>';
 }
 window.LmpReport={render};
})();
