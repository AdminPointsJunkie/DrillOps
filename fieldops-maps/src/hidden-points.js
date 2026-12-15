import {featureClass,isPointLayer} from './explore-data.js';
import {toolDialog} from './explore-dialogs.js';

export {isPointLayer};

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
 return {hidden,filtered,hiddenClasses:[...classes]};
}

// Only drop a category if every point in it is being removed, or it was
// explicitly hidden and is already empty after an earlier deletion. Range
// indices and their upper-bound semantics must stay intact.
function pointRemoval(layer,plan,includeFiltered=false){
 const ids=includeFiltered?plan.hidden.concat(plan.filtered):plan.hidden;
 const rules=layer.metadata?.style?.rules,features=layer.fc.features;
 if(ids.length===features.length||!['categorized','graduated'].includes(rules?.mode))return {ids};
 const selected=new Set(ids),empty=new Set(plan.hiddenClasses),kept=new Set();
 features.forEach((feature,i)=>{
  const key=featureClass(layer,feature);
  if(selected.has(i))empty.add(key);else kept.add(key);
 });
 for(const key of kept)empty.delete(key);
 const classes=rules.classes||[],remaining=rules.mode==='categorized'?classes.filter(c=>!empty.has(c.key)):classes;
 const count=classes.length-remaining.length;
 if(!count&&!ids.length)return {ids};
 const hiddenClasses=plan.hiddenClasses.filter(key=>!empty.has(key));
 if(!count&&hiddenClasses.length===plan.hiddenClasses.length)return {ids};
 return {ids,legend:{layer,count,before:{rules,hiddenClasses:plan.hiddenClasses},
  after:{rules:count?{...rules,classes:remaining}:rules,hiddenClasses}}};
}

const count=n=>n.toLocaleString();
const entries=n=>count(n)+' empty legend entr'+(n===1?'y':'ies');
const points=n=>count(n)+' point feature'+(n===1?'':'s');
export function confirmRemoveHiddenPoints(layer,{getPlan,canRemove,waitForSave,remove,notify}){
 const original=layer.fc,total=original.features.length;
 const plan=getPlan(),rules=layer.metadata?.style?.rules;
 if(!plan.hidden.length&&!plan.filtered.length&&!pointRemoval(layer,plan).legend)return notify('No hidden points in this layer. Hide a class or feature group, or apply a filter first.');
 const dialog=toolDialog('Remove hidden points · '+layer.name,
  '<p>'+points(plan.hidden.length)+' hidden by legend, group or KML visibility.</p>'+
  (plan.filtered.length?'<label><input type="checkbox" name="filtered">'+(plan.hidden.length?'Also remove ':'Remove ')+points(plan.filtered.length)+' excluded by filters or search</label>':'')+
  '<p data-summary aria-live="polite"></p><p>To restore points and legend entries, use Select features → Undo delete.</p>',{modal:true});
 const form=dialog.querySelector('form'),include=form.elements.namedItem('filtered'),submit=form.querySelector('[type=submit]');
 let reviewed;
 function refresh(){
  reviewed=pointRemoval(layer,plan,include?.checked);
  const n=reviewed.ids.length,removed=reviewed.legend?.count||0;
  submit.disabled=!n&&!removed;
  submit.textContent=n===total?'Remove layer and all points':removed&&!n?'Remove '+entries(removed):'Remove '+points(n);
  const summary=n===total?'This will remove all '+points(n)+' and the layer itself from this map.':
   n?count(total-n)+' of '+points(total)+' will remain.':'No point records will be removed.';
  form.querySelector('[data-summary]').textContent=summary+(removed?' Remove '+entries(removed)+' from the saved style.':'');
 }
 if(include)include.onchange=refresh;
 refresh();
 form.onsubmit=async event=>{
  event.preventDefault();
  if(submit.disabled)return;
  submit.disabled=true;
  try{
   if(waitForSave)await waitForSave();
   if(!canRemove()||layer.metadata?.style?.rules!==rules||layer.fc!==original||original.features.length!==total)throw Error('Layer or editing access changed. Open the menu again.');
   const {ids,legend}=reviewed,latest=getPlan(),current=pointRemoval(layer,latest,include?.checked);
   if(JSON.stringify(plan.hiddenClasses)!==JSON.stringify(latest.hiddenClasses)||
    ids.length!==current.ids.length||ids.some((id,i)=>id!==current.ids[i])||
    JSON.stringify(legend?.after)!==JSON.stringify(current.legend?.after))throw Error('Point visibility changed. Review the hidden points again.');
   dialog.close();
   await remove(ids.map(index=>({layer,index})),legend);
  }catch(error){
   if(dialog.open)dialog.close();
   notify(error.message);
  }
 };
 return dialog;
}
