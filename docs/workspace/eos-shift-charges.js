/* Charges are attached once to the recorded plod/project/rig/shift, never apportioned by guesswork. */
(function(root){
 'use strict';
 const text=v=>String(v??'').trim();
 const key=row=>JSON.stringify([row.contractor,row.project||'',row.date,row.source_file||'',row.drill_rig||'',row.shift||'']);
 const amount=v=>v==null||text(v)===''||!Number.isFinite(Number(v))?null:Number(v);
 function summarise(rows,consumables=[]){
  const groups=new Map(),dates=new Map(),seen=new Set();
  for(const row of rows){
   const id=row.id==null?null:JSON.stringify([row.contractor,row.id]);if(id&&seen.has(id))continue;if(id)seen.add(id);
   const k=key(row);
   if(!groups.has(k)){
    const g={row,holes:new Set(),programs:new Set(),total:0,activityTotal:0,materialTotal:0,activityPriced:0,materialPriced:0,activityUnpriced:0,materialUnpriced:0,priced:0,unpriced:0,excluded:0,sharedMaterials:0};groups.set(k,g);
    const d=text(row.date);if(!dates.has(d))dates.set(d,[]);dates.get(d).push(g);
   }
   const g=groups.get(k);g.holes.add(text(row.hole_num));g.programs.add(text(row.program));
   if(row.is_cost_source===false||row.is_cost_source==='false'){g.excluded++;continue;}
   const value=amount(row.line_cost);if(value===null){g.unpriced++;g.activityUnpriced++;continue;}
   const allocation=amount(row.allocation_percent),factor=row.contractor==='MCC Group'&&allocation!==null?Math.min(100,Math.max(0,allocation))/100:1;
   g.total+=value*factor;g.activityTotal+=value*factor;g.priced++;g.activityPriced++;
  }
  const seenMaterials=new Set();
  for(const row of consumables){
   const id=row.id==null?null:JSON.stringify([row.contractor,row.id]);if(id&&seenMaterials.has(id))continue;if(id)seenMaterials.add(id);
   const candidates=(dates.get(text(row.date))||[]).filter(g=>{
    const r=g.row;
    return (!row.contractor||row.contractor===r.contractor)&&(!row.project||row.project===r.project)&&(!row.program||g.programs.has(text(row.program)))
     &&(!row.source_file||row.source_file===r.source_file)&&(!row.hole_num||g.holes.has(text(row.hole_num)))
     &&(!row.drill_rig||row.drill_rig===r.drill_rig)&&(!row.shift||row.shift===r.shift);
   });
   if(candidates.length!==1){for(const g of candidates)g.sharedMaterials++;continue;}
   const g=candidates[0],value=amount(row.line_cost);if(value===null){g.unpriced++;g.materialUnpriced++;}else{g.total+=value;g.materialTotal+=value;g.priced++;g.materialPriced++;}
  }
  return groups;
 }
 function periodCost(rows,groups,metres){
  const {total,partial,priced}=periodTotals(rows,groups);
  return {total,partial,perMetre:metres>0&&priced?total/metres:null};
 }
 function periodTotals(rows,groups){
  const result={total:0,activityTotal:0,materialTotal:0,activityPriced:0,materialPriced:0,activityUnpriced:0,materialUnpriced:0,priced:0,unpriced:0,excluded:0,sharedMaterials:0,shifts:0,partial:false};
  for(const k of new Set(rows.map(key))){
   result.shifts++;const g=groups.get(k);if(!g){result.partial=true;continue;}
   for(const field of ['total','activityTotal','materialTotal','activityPriced','materialPriced','activityUnpriced','materialUnpriced','priced','unpriced','excluded','sharedMaterials'])result[field]+=g[field];
   result.partial=result.partial||!!(g.unpriced||g.sharedMaterials||g.excluded);
  }
  return result;
 }
 // Compare like drilling methods using their own priced metre rows. Never allocate
 // standby, travel or materials to a method by guessing from the production mix.
 function methodCosts(rows,production){
  const methods=['core','chip','other'].map(method=>({method,metres:0,pricedMetres:0,charges:0,unpriced:0,excluded:0}));
  for(const row of production.cleanRows(rows).rows){
   const metres=amount(row.total_metres);if(!(metres>0))continue;
   const g=methods.find(g=>g.method===production.method(row));g.metres+=metres;
   if(row.is_cost_source===false||row.is_cost_source==='false'){g.excluded++;continue;}
   const value=amount(row.line_cost);if(value===null){g.unpriced++;continue;}
   const allocation=amount(row.allocation_percent),factor=row.contractor==='MCC Group'&&allocation!==null?Math.min(100,Math.max(0,allocation))/100:1;
   g.charges+=value*factor;g.pricedMetres+=metres;
  }
  const metres=methods.reduce((total,g)=>total+g.metres,0);
  return methods.map(g=>({...g,share:metres>0?g.metres/metres*100:null,partial:!!(g.unpriced||g.excluded),perMetre:g.pricedMetres>0?g.charges/g.pricedMetres:null}));
 }
 const api={key,summarise,periodCost,periodTotals,methodCosts};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.EosShiftCharges=api;
})(typeof globalThis!=='undefined'?globalThis:this);
