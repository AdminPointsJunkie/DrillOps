/* Source-backed daily report presentation. Calculated clocks never alter saved rows. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DrillReportModel=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
  const number=v=>Number.parseFloat(v)||0;
  const hours=v=>String(v??'').includes(':')?String(v).split(':').reduce((n,x,i)=>n+number(x)/(i?60:1),0):number(v);
  const clock=v=>{const m=String(v||'').match(/(?:^|T|\s)(\d{1,2}):(\d{2})/);return m&&+m[1]<24&&+m[2]<60?+m[1]*60 + +m[2]:null;};
  const hhmm=v=>{v=((Math.round(v)%1440)+1440)%1440;return String(Math.floor(v/60)).padStart(2,'0')+':'+String(v%60).padStart(2,'0');};
  const duration=v=>{const m=Math.round(hours(v)*60);return String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');};
  const normal=v=>String(v??'').trim().replace(/\s+/g,' ').toLowerCase();
  function csvRows(text){
    const rows=[];let row=[],value='',quoted=false;
    text=String(text||'').replace(/^\uFEFF/,'');
    for(let i=0;i<text.length;i++){
      const ch=text[i];
      if(ch==='"'){if(quoted&&text[i+1]==='"'){value+='"';i++;}else quoted=!quoted;}
      else if(ch===','&&!quoted){row.push(value);value='';}
      else if((ch==='\n'||ch==='\r')&&!quoted){if(ch==='\r'&&text[i+1]==='\n')i++;row.push(value);rows.push(row);row=[];value='';}
      else value+=ch;
    }
    if(value||row.length){row.push(value);rows.push(row);}return rows;
  }
  function sections(text){
    const result={};let name='',header=null;
    const names=new Set(['Details','Drilling Intervals','Drilling Events','Down Hole Activities','Survey','Bit Wear Clause','Time Breakdown','Consumables','Equipment','Miscellaneous','People','Checklist','Minimum Drilling Costs']);
    for(const row of csvRows(text)){
      if(!row.some(x=>x.trim()))continue;
      if(row.length===1&&names.has(row[0].trim())){name=row[0].trim();result[name]=[];header=null;continue;}
      if(!name)continue;if(!header){header=row.map(x=>x.trim());continue;}
      result[name].push(Object.fromEntries(header.map((k,i)=>[k,row[i]??''])));
    }
    return result;
  }
  function firstClock(row,fields){for(const key of fields){const n=clock(row[key]);if(n!=null)return n;}return null;}
  function sequence(row){for(const k of ['order','sequence','activity_order','activity_sequence','sort_order','position'])if(row[k]!=null&&String(row[k]).trim()!==''&&Number.isFinite(+row[k]))return +row[k];return null;}
  function sourceTimeline(data){
    const details=(data.Details||[])[0]||{};
    const startFields=['time_from','start_time','started_at','start_at','from_time','start','shift_start'];
    const endFields=['time_to','end_time','ended_at','end_at','to_time','end'];
    const anchor=firstClock(details,startFields)??(/night/i.test(details.workshift)?1080:/afternoon/i.test(details.workshift)?720:360);
    let entries=[];
    for(const [kind,key] of [['time','Time Breakdown'],['drilling','Drilling Intervals']])
      (data[key]||[]).forEach((raw,index)=>entries.push({kind,raw,index,sequence:sequence(raw),minutes:Math.round(number(raw.duration_hours)*60),start:firstClock(raw,startFields),end:firstClock(raw,endFields)}));
    const timed=entries.filter(e=>e.minutes>0);
    const explicit=timed.length&&timed.every(e=>e.start!=null);
    const unique=timed.length&&timed.every(e=>e.sequence!=null)&&new Set(timed.map(e=>e.sequence)).size===timed.length;
    // CorePlan's zero-order CSV exports list Time Breakdown alphabetically.
    // Its displayed timeline uses time-row numeric IDs, then drilling intervals.
    // Only use this convention for that recognisable export; never infer from duration.
    const timeRows=timed.filter(e=>e.kind==='time');
    const zeroOrder=timed.length&&timed.every(e=>e.sequence===0)&&timeRows.every(e=>/^\d+$/.test(e.raw.id||''))&&new Set(timeRows.map(e=>e.raw.id)).size===timeRows.length;
    const relative=n=>n<anchor?n+1440:n;
    if(explicit)entries.sort((a,b)=>(a.start==null?Infinity:relative(a.start))-(b.start==null?Infinity:relative(b.start)));
    else if(unique)entries.sort((a,b)=>(a.sequence??Infinity)-(b.sequence??Infinity));
    else if(zeroOrder)entries.sort((a,b)=>(a.kind==='time'?0:1)-(b.kind==='time'?0:1)||(a.kind==='time'?number(a.raw.id)-number(b.raw.id):a.index-b.index));
    let cursor=anchor;
    entries=entries.map((e,index)=>{
      let start=e.start,end=e.end,calculated=false;
      if(e.minutes>0&&start==null&&(unique||zeroOrder)){start=cursor;end=start+e.minutes;calculated=true;}
      else if(start!=null){start=relative(start);end=end==null?start+e.minutes:relative(end);if(end<start)end+=1440;}
      if(end!=null)cursor=end;
      return {...e,start,end,calculated,sourceOrder:index,label:e.kind==='drilling'?(e.raw.type||'Drilling')+' Drilling ('+e.raw.depth_from+'–'+e.raw.depth_to+' m)':e.raw.category||'Activity'};
    });
    return {details,entries,anchor};
  }
  function matches(row,e){
    if(normal(row.hole_num||row.site_name)!==normal(e.raw.hole_name))return false;
    if(Math.abs(hours(row.total_time)*60-e.minutes)>.1)return false;
    if(e.kind==='drilling')return row.metres_from!=null&&row.metres_to!=null&&Math.abs(number(row.metres_from)-number(e.raw.depth_from))<.001&&Math.abs(number(row.metres_to)-number(e.raw.depth_to))<.001;
    return normal(row.notes)===normal(e.raw.notes||e.raw.category)&&!number(row.total_metres);
  }
  function present(rows,text){
    const parsed=sections(text),timeline=sourceTimeline(parsed),used=new Set();
    const anchor=/night/i.test(timeline.details.workshift||rows[0]?.shift||'')?1080:0;
    const result=rows.map(row=>{
      const candidates=timeline.entries.filter(e=>!used.has(e)&&matches(row,e));
      const e=candidates.length===1?candidates[0]:null;
      if(e)used.add(e);
      const out={...row,_sourceLabel:e?.label||'',_sourceOrder:e?.sourceOrder??Infinity};
      let start=clock(row.time_from),end=clock(row.time_to);
      if(start==null&&end==null&&e?.start!=null){start=e.start;end=e.end;out.time_from=hhmm(start);out.time_to=hhmm(end);out._timeCalculated=e.calculated;}
      if(start!=null){if(start<anchor)start+=1440;if(end==null)end=start+hours(row.total_time)*60;else if(end<start)end+=1440;}
      out._timelineStart=start;out._timelineEnd=end;return out;
    });
    result.sort((a,b)=>(a._timelineStart??Infinity)-(b._timelineStart??Infinity)||a._sourceOrder-b._sourceOrder||number(a.id)-number(b.id));
    return {rows:result,details:timeline.details,people:parsed.People||[],calculated:result.some(r=>r._timeCalculated)};
  }
  function label(row){return row._sourceLabel||String(row.code||'Uncoded activity').replace(/^H_|^D_|^E_/,'').replace(/_/g,' ');}
  function logEvents(rows,approval,lock){
    const events=(approval?.log||[]).map(e=>({...e,action:({approved:'Approved the report.',query:'Queried the report.',rejected:'Rejected the report.'})[e.status]||e.status,origin:'DrillOps'}));
    const imported=rows.map(r=>r.created_at).filter(Boolean).sort()[0];
    if(imported)events.push({at:imported,by:'DrillOps',status:'imported',action:'Imported the report.',origin:'DrillOps'});
    if(lock?.updated_at)events.push({at:/Z$|[+-]\d\d:\d\d$/.test(lock.updated_at)?lock.updated_at:lock.updated_at+'Z',by:'DrillOps',status:lock.locked?'locked':'unlocked',action:lock.locked?'Locked the report.':'Unlocked the report.',reason:lock.reason||'',origin:'DrillOps'});
    return events.sort((a,b)=>new Date(b.at)-new Date(a.at));
  }
  return {csvRows,sections,sourceTimeline,present,label,logEvents,clock,hours,hhmm,duration};
});
