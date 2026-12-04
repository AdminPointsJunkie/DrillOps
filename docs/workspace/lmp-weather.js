/* The same fixed regional weather source as drilling; independent of report totals. */
(()=>{
 const cache=new Map();
 const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
 const number=value=>Number(value).toLocaleString('en-AU',{maximumFractionDigits:1});
 const finite=value=>typeof value==='number'&&Number.isFinite(value)?value:null;
 const sources='<span class="lmp-weather-sources"><a href="https://www.longpaddock.qld.gov.au/silo/" target="_blank" rel="noopener">SILO / Queensland Government</a> regional estimates; condition symbols: <a href="https://meteostat.net/" target="_blank" rel="noopener">Meteostat</a> / <a href="https://dev.meteostat.net/providers" target="_blank" rel="noopener">providers</a> (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>).</span>';
 async function load(start,end,retry=false){
  const key=JSON.stringify([start,end]);
  if(retry)cache.delete(key);
  if(!cache.has(key)){
   const pending=(async()=>{
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),20000);
    try{
     const response=await fetch(API+'/eos/weather?'+new URLSearchParams({start,end}),{cache:'no-store',signal:controller.signal});
     if(!response.ok)throw Error('Weather unavailable.');
     const data=await response.json();
     if(!Array.isArray(data.days))throw Error('Weather unavailable.');
     return data;
    }finally{clearTimeout(timeout);}
   })();
   cache.set(key,pending);
   if(cache.size>24)cache.delete(cache.keys().next().value);
   pending.catch(()=>{if(cache.get(key)===pending)cache.delete(key);});
  }
  return cache.get(key);
 }
 function render(dates,weather={}){
  const heading='<div class="lmp-weather-heading"><strong>Weather · Coppabella–Moranbah</strong><span>Fixed Moranbah Airport area</span><span class="lmp-weather-legend"><i style="background:#ae773e"></i>Max °C <i style="background:#5c8798"></i>RH at Tmax %</span></div>';
  const message=(text,retry=false)=>'<div class="lmp-weather-strip">'+heading+'<p class="lmp-weather-status">'+escape(text)+(retry?' <button type="button" class="btn-ghost lmp-weather-retry" data-lmp-weather-retry>Reload weather</button>':'')+'</p></div>';
  if(!dates.length)return message('No dated activity records for weather alignment.');
  if(weather.loading)return message('Loading historical conditions. Activity figures are ready.');
  if(weather.error||weather.data?.available===false)return message('Weather unavailable for these dates. Activity figures are unchanged.',true);
  if(!Array.isArray(weather.data?.days))return message('Historical weather has not loaded.');
  const byDate=new Map(weather.data.days.map(day=>[day.date,day]));
  const points=dates.map(date=>{
   const day=byDate.get(date)||{},high=finite(day.max_c),rh=finite(day.humidity_at_max),rain=finite(day.rain_mm);
   const code=Number.isInteger(day.condition_code)&&eosWeatherLabels[day.condition_code]?day.condition_code:null;
   return {date,high,rh:rh!==null&&rh>=0&&rh<=100?rh:null,rain:rain!==null&&rain>=0?rain:null,code};
  });
  if(!points.some(point=>point.high!==null||point.rh!==null||point.rain!==null||point.code))return message('Weather unavailable for these dates. Activity figures are unchanged.',true);
  const x=index=>54+(index+.5)*932/points.length;
  const temperatures=points.filter(point=>point.high!==null).map(point=>point.high);
  const low=temperatures.length?Math.floor(Math.min(...temperatures)/5)*5:0;
  const high=temperatures.length?Math.max(low+5,Math.ceil(Math.max(...temperatures)/5)*5):40;
  const tempY=value=>79-(value-low)/(high-low)*35,rhY=value=>137-value*.35;
  const storm=point=>[23,25,26].includes(point.code),show=(value,unit)=>value===null?'unavailable':number(value)+unit;
  const selected=new Set(points.map((point,index)=>storm(point)?index:-1).filter(index=>index>=0)),count=Math.min(10,points.length);
  for(let index=0;index<count;index++){
   const position=count===1?0:Math.round(index*(points.length-1)/(count-1));
   if(![...selected].some(existing=>Math.abs(x(existing)-x(position))<45))selected.add(position);
  }
  let svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 150" role="img" aria-label="Regional weather aligned with daily earthworks: maximum temperature, humidity and condition symbols" style="display:block;width:100%;height:auto;font:11px Arial,sans-serif;fill:#63736a"><title>Fixed Coppabella–Moranbah regional weather estimates</title>';
  svg+='<path d="M54 44H986M54 79H986M54 102H986M54 137H986" stroke="#e8ede8" fill="none"/><text x="43" y="47" text-anchor="end">'+high+'°C</text><text x="43" y="82" text-anchor="end">'+low+'°C</text><text x="43" y="105" text-anchor="end">100%</text><text x="43" y="140" text-anchor="end">0%</text>';
  for(const [key,y,colour] of [['high',tempY,'#ae773e'],['rh',rhY,'#5c8798']]){
   let path='',connected=false;
   points.forEach((point,index)=>{if(point[key]===null){connected=false;return;}path+=(connected?'L':'M')+x(index)+' '+y(point[key])+' ';connected=true;});
   svg+='<path data-weather-series="'+key+'" d="'+path+'" fill="none" stroke="'+colour+'" stroke-width="2"/>';
   points.forEach((point,index)=>{
    if(point[key]===null)return;
    const label=key==='high'?show(point.high,'°C'):show(point.rh,'%');
    svg+='<circle data-weather-date="'+escape(point.date)+'" data-weather-field="'+key+'" cx="'+x(index)+'" cy="'+y(point[key])+'" r="2.3" fill="'+colour+'"><title>'+escape(point.date+' · '+(key==='high'?'Maximum temperature ':'Estimated RH at Tmax ')+label)+'</title></circle>';
    if(selected.has(index))svg+='<text x="'+x(index)+'" y="'+(y(point[key])-6)+'" text-anchor="middle" fill="'+colour+'">'+escape(label)+'</text>';
   });
  }
  for(const index of [...selected].sort((a,b)=>a-b)){
   const point=points[index],condition=point.code?eosWeatherLabels[point.code]+' (estimated)':point.rain>0?'Rain recorded; storm conditions unavailable':'Conditions unavailable';
   const title=point.date+' · '+condition+' · '+show(point.high,'°C')+' · '+show(point.rh,'% RH at Tmax')+' · '+show(point.rain,' mm rain');
   svg+='<g data-weather-condition-date="'+escape(point.date)+'" transform="translate('+(x(index)-10)+' 9) scale(.83)" fill="none" stroke="'+(storm(point)?'#94632c':'#627c79')+'" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><title>'+escape(title)+'</title>'+eosWeatherIcon(point.code,point.rain)+'</g>';
  }
  const hasConditions=points.some(point=>point.code),partial=points.some(point=>point.high===null||point.rh===null||point.rain===null);
  const note=(hasConditions?'Symbols are estimated conditions; lightning symbols do not confirm strikes.':'Condition estimates unavailable; rain symbols use recorded rainfall.')+(partial?' Gaps show missing observations.':'');
  return '<div class="lmp-weather-strip">'+heading+svg+'</svg><p class="lmp-weather-status">'+escape(note)+' '+sources+'</p></div>';
 }
 window.LmpWeather={load,render};
})();
