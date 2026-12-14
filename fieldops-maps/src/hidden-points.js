import {featureClass} from './explore-data.js';
import {toolDialog} from './explore-dialogs.js';

export function isPointLayer(layer){
 const features=layer?.fc?.features;
 return layer?.kind==='vector'&&!layer.metadata?.annotation&&!layer.metadata?.cloud_dem&&
  !!features?.length&&features.every(f=>['Point','MultiPoint'].includes(f.geometry?.type));
}

export function hiddenByKML(layer,feature){
 return !!layer.metadata?.style?.useKMLStyle&&feature.properties?._fieldmaps_kml_visible===false;
}

// Layer visibility and viewport bounds never select features for deletion.
export function hiddenPointPlan(layer,view,acceptFeature){
 if(!isPointLayer(layer))throw Error('Choose a point layer first.');
 const hidden=[],filtered=[],classes=new Set(view.hiddenClasses||[]);
 layer.fc.features.forEach((feature,index)=>{
  if(hiddenByKML(layer,feature)||feature.properties?._fieldmaps_group?.visible===false||
   (classes.size&&classes.has(featureClass(layer,feature))))hidden.push(index);
  else if(!acceptFeature(layer,feature))filtered.push(index);
 });
 return {hidden,filtered};
}

const count=n=>n.toLocaleString();
const points=n=>count(n)+' point feature'+(n===1?'':'s');
export function confirmRemoveHiddenPoints(layer,{getPlan,canRemove,remove,notify}){
 const original=layer.fc,total=original.features.length;
 const plan=getPlan();
 if(!plan.hidden.length&&!plan.filtered.length)return notify('No hidden points in this layer. Hide a class or feature group, or apply a filter first.');
 const dialog=toolDialog('Remove hidden points · '+layer.name,
  '<p>'+points(plan.hidden.length)+' hidden by legend, group or KML visibility.</p>'+
  (plan.filtered.length?'<label><input type="checkbox" name="filtered">'+(plan.hidden.length?'Also remove ':'Remove ')+points(plan.filtered.length)+' excluded by filters or search</label>':'')+
  '<p data-summary aria-live="polite"></p><p>To restore removed points, use Select features → Undo delete.</p>',{modal:true});
 const form=dialog.querySelector('form'),include=form.elements.namedItem('filtered'),submit=form.querySelector('[type=submit]');
 const targets=p=>include?.checked?p.hidden.concat(p.filtered):p.hidden;
 function refresh(){
  const n=targets(plan).length;
  submit.disabled=!n;
  submit.textContent=n===total?'Remove layer and all points':'Remove '+points(n);
  form.querySelector('[data-summary]').textContent=n===total?'This will remove all '+points(n)+' and the layer itself from this map.':count(total-n)+' of '+points(total)+' will remain.';
 }
 if(include)include.onchange=refresh;
 refresh();
 form.onsubmit=async event=>{
  event.preventDefault();
  if(submit.disabled)return;
  submit.disabled=true;
  try{
   if(!canRemove()||layer.fc!==original||original.features.length!==total)throw Error('Layer or editing access changed. Open the menu again.');
   const ids=targets(plan),current=targets(getPlan());
   if(ids.length!==current.length||ids.some((id,i)=>id!==current[i]))throw Error('Point visibility changed. Review the hidden points again.');
   dialog.close();
   await remove(ids.map(index=>({layer,index})));
  }catch(error){
   if(dialog.open)dialog.close();
   notify(error.message);
  }
 };
 return dialog;
}
