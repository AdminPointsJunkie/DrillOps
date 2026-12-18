import {linkable,linkStore,readSheets,planUpdates,fingerprint} from './spreadsheet-link.js';

export function createSpreadsheetSync({scope,layers,available,idle,save,paint,store=linkStore()}){
 let generation=0,running=false;
 const states=new Map();
 function reset(){generation++;states.clear();}
 function show(link,label,detail=''){
  const previous=states.get(link.id);
  if(previous?.label===label&&previous.link.version===link.version&&previous.detail===detail)return;
  states.set(link.id,{link,label,detail});
  paint();
 }
 const state=layer=>states.get(layer.id);
 const current=(layer,key,epoch)=>epoch===generation&&key===scope()&&layers().includes(layer)&&available()&&linkable(layer);
 async function apply(layer,link,plan,stamp,manual){
  const epoch=generation,key=scope(),original=layer.fc;
  if(!manual&&plan.changed&&await fingerprint(plan.baseline)!==link.digest)
   throw Error('Mapped fields changed in FieldMaps. Review the proposed updates before applying them.');
  const digest=await fingerprint(plan.result);
  const stored=await store.get(key,layer.id);
  if(stored?.version!==link.version)throw Error('The link changed in another tab. Reopen the map.');
  if(!current(layer,key,epoch)||layer.fc!==original||!idle(manual))throw Error('Finish other edits and try again.');
  if(plan.changed)await save(layer,plan.fc);
  if(!current(layer,key,epoch))return;
  const updated={...link,digest,stamp,version:crypto.randomUUID(),checked:Date.now(),matched:plan.matched,skipped:plan.skipped};
  await store.save(key,layer.id,updated);
  if(current(layer,key,epoch))show(updated,'Linked');
 }
 async function check(layer,link,epoch,key){
  try{
   if(link.paused){show(link,'Paused');return;}
   if(await link.handle.queryPermission({mode:'read'})!=='granted'){
    if(current(layer,key,epoch))show(link,'Reconnect','Allow read access to continue.');
    return;
   }
   const file=await link.handle.getFile(),stamp=fileStamp(file);
   if(!current(layer,key,epoch))return;
   const last=state(layer);
   if(last?.link.version===link.version&&last?.label==='Linked'&&stamp===link.stamp){
    last.checked=Date.now();return;
   }
   if(!idle(false))return;
   show(link,'Checking…');
   const sheets=await readSheets(file,link);
   if(!current(layer,key,epoch))return;
   const sheet=sheets.find(s=>s.sheet===link.sheet);
   if(!sheet)throw Error('Worksheet missing. Choose a worksheet again.');
   const plan=planUpdates(layer,sheet,link);
   if(!idle(false))return;
   await apply(layer,link,plan,stamp,false);
  }catch(error){
   if(!current(layer,key,epoch))return;
   const lost=['NotAllowedError','NotFoundError'].includes(error.name);
   show(link,lost?'Reconnect':'Check link',lost?'Select the file again or allow access.':error.code==='40001'?'Another editor changed this layer. Reopen the map to review.':error.message||'Could not update this layer.');
  }
 }
 async function poll(){
  if(running||!available()||!idle(false))return;
  const key=scope(),epoch=generation;
  running=true;
  try{
   const links=await store.list(key);
   if(epoch!==generation||scope()!==key||!available())return;
   const ids=new Set(links.map(link=>link.id));
   for(const id of states.keys())if(!ids.has(id)){states.delete(id);paint();}
   for(const link of links){
    const layer=layers().find(l=>l.id===link.id);
    if(layer&&current(layer,key,epoch)&&idle(false))await check(layer,link,epoch,key);
   }
  }finally{running=false;}
 }
 async function manage(layer){
  if(!available()||!layers().includes(layer)||!linkable(layer)||!idle(true))throw Error('Save the layer and finish current edits first.');
  const key=scope(),epoch=generation;
  const {openLinkDialog}=await import('./spreadsheet-dialog.js');
  const link=await store.get(key,layer.id);
  if(!current(layer,key,epoch)||!idle(true))return;
  const assertActive=()=>{if(!current(layer,key,epoch)||!idle(true))throw Error('Map or editing access changed. Reopen the link.');};
  openLinkDialog(layer,link,state(layer),{
   apply:async(options,plan,stamp)=>{
    assertActive();
    await apply(layer,{...options,id:layer.id,version:link?.version},plan,stamp,true);
   },
   pause:async paused=>{
    assertActive();
    const next={...link,paused,version:crypto.randomUUID()};
    await store.save(key,layer.id,next);
    if(current(layer,key,epoch))show(next,paused?'Paused':'Checking…');
    if(!paused)setTimeout(()=>void poll().catch(console.warn),0);
   },
   unlink:async()=>{
    assertActive();
    await store.remove(key,layer.id);
    if(current(layer,key,epoch)){states.delete(layer.id);paint();}
   }
  });
 }
 async function connect(layer,options,data){
  const key=scope(),epoch=generation;
  if(!current(layer,key,epoch))throw Error('Save the layer before linking it.');
  const plan=planUpdates(layer,data,options);
  const link={...options,id:layer.id,checked:Date.now(),matched:plan.matched,skipped:plan.skipped,
   version:crypto.randomUUID(),digest:await fingerprint(plan.baseline)};
  if(!current(layer,key,epoch))return;
  await store.save(key,layer.id,link);
  if(current(layer,key,epoch))show(link,'Linked');
 }
 return {state,reset,poll,manage,connect,linked:async layer=>!!await store.get(scope(),layer.id)};
}

export const fileStamp=file=>[file.name,file.size,file.lastModified].join('|');
