(function(){
 'use strict';
 const el=id=>document.getElementById('ib-'+id);if(!el('refresh'))return;
 let config=null,busy=false;
 const message=s=>{el('message').textContent=s;};
 const cadMessage=s=>{el('cad-message').textContent=s;};
 async function request(path,options={}){const r=await fetch(API+path,{cache:'no-store',...options});const data=await r.json();if(!r.ok)throw Error(typeof data.detail==='string'?data.detail:'Source refresh failed ('+r.status+').');return data;}
 async function storage(write,value){return new Promise((resolve,reject)=>{const open=indexedDB.open('drillops-source-folders',1);open.onupgradeneeded=()=>open.result.createObjectStore('handles');open.onerror=()=>reject(open.error);open.onsuccess=()=>{const db=open.result,tx=db.transaction('handles',write?'readwrite':'readonly'),store=tx.objectStore('handles'),r=write?store.put(value,'ironbark-tech-services'):store.get('ironbark-tech-services');let out;r.onsuccess=()=>out=r.result;tx.oncomplete=()=>{db.close();resolve(out);};tx.onerror=()=>{db.close();reject(tx.error);};};});}
 async function load(){try{config=await request('/project-registers/ironbark-sources');const old=el('destination').value;el('destination').replaceChildren();if(config.destinations.length!==1)el('destination').add(new Option('Choose register destination',''));for(const p of config.destinations)el('destination').add(new Option(p.name+' · '+p.program+' · '+p.year,p.id));if(config.destinations.some(p=>String(p.id)===old))el('destination').value=old;el('files').textContent=config.sources.map(s=>s.path).join('\n');if(!config.destinations.length)message('No accessible Ironbark register destination in this workspace selection.');}catch(e){config=null;message(e.message);}}
 async function readFiles(handle){const files=[];for(const source of config.sources){const parts=source.path.split('/');let dir=handle;for(const part of parts.slice(0,-1))dir=await dir.getDirectoryHandle(part);const fh=await dir.getFileHandle(parts.at(-1));const file=await fh.getFile();if(file.size>20*1024*1024)throw Error(file.name+' exceeds 20 MB. Nothing imported.');files.push(file);}return files;}
 el('connect').onclick=async()=>{if(busy)return;try{if(!window.showDirectoryPicker)throw Error('Use Microsoft Edge or Chrome to connect a source folder, or select the six files below.');const handle=await window.showDirectoryPicker({id:'ironbark-sources',mode:'read'});if(!config)await load();if(!config) return;await readFiles(handle);await storage(true,handle);message('Source folder connected. Press Refresh Ironbark source files to import changes.');}catch(e){if(e.name!=='AbortError')message(e.name==='NotFoundError'?'Select the 7. Tech Services folder containing 12. Exploration and 1. Gas Drainage.':e.message);}};
 async function importFiles(files){const destination=el('destination').value;if(!destination)throw Error('Choose the Ironbark register destination first.');const body=new FormData();body.append('project_id',destination);for(const file of files)body.append('files',file,file.name);message('Checking six workbooks and importing changed records…');const result=await request('/project-registers/refresh-ironbark',{method:'POST',body});message(result.files.map(f=>f.filename+': '+f.state+' ('+f.records+' records)').join('\n')+'\nAlignment check: '+result.alignment.count+' findings to review.'+'\nGas samples added to the 1Point-format export: '+result.samples.added+'; already present: '+result.samples.already_present+'.'+(result.samples.findings.length?'\nSample matches needing review:\n'+result.samples.findings.map(f=>[f.hole,f.sample,f.detail,f.source].filter(Boolean).join(' · ')).join('\n'):''));await window.loadMasterCollars?.();}
 async function run(fn,report=message){if(busy)return;busy=true;const buttons=['refresh','connect','select','cad-refresh','cad-select'].map(el);buttons.forEach(b=>b.disabled=true);try{await fn();}catch(e){if(e.name!=='AbortError')report(e.name==='NotFoundError'?'A source file is missing or renamed. Nothing imported. Reconnect the source folder.':e.message);}finally{busy=false;buttons.forEach(b=>b.disabled=false);}}
 el('refresh').onclick=()=>run(async()=>{if(!config)throw Error('Source configuration is not available. Refresh this page.');if(!el('destination').value)throw Error('Choose the Ironbark register destination first.');const handle=await storage(false);if(!handle)throw Error('Connect the 7. Tech Services source folder first.');if(await handle.queryPermission({mode:'read'})!=='granted'&&await handle.requestPermission({mode:'read'})!=='granted')throw Error('Read access is needed to refresh these files.');await importFiles(await readFiles(handle));});
 el('select').onclick=()=>el('upload').click();el('upload').onchange=()=>run(()=>importFiles([...el('upload').files]));
 async function directory(root,path){for(const part of path.split('/')){if(!part||part==='.'||part==='..')throw Error('Invalid source path.');root=await root.getDirectoryHandle(part);}return root;}
 async function sourceFingerprints(root){
  const hashes={};for(const [role,path] of Object.entries(config.cad.sources)){
   const parts=path.split('/'),dir=await directory(root,parts.slice(0,-1).join('/')),handle=await dir.getFileHandle(parts.at(-1)),file=await handle.getFile();
   if(file.size>100*1024*1024)throw Error(file.name+' exceeds the 100 MB source-check limit.');
   hashes[role]=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer()))).map(v=>v.toString(16).padStart(2,'0')).join('');
   const after=await handle.getFile();if(after.size!==file.size||after.lastModified!==file.lastModified)throw Error(file.name+' changed during the check. Retry when the file is saved.');
  }return hashes;
 }
 async function importCad(files,root){
  const names=['combined-audit.json','run-metadata.json','verification.json'],selected=names.map(name=>files.find(f=>f.name===name));
  const manifest=files.find(f=>f.name==='manifest.json');
  if(selected.some(f=>!f)||files.length!==(manifest?4:3))throw Error('Select combined-audit.json, run-metadata.json, verification.json and manifest.json from the same completed run.');
  if(selected.some(f=>f.size>15*1024*1024))throw Error('An audit file exceeds 15 MB.');
  const auditSite=JSON.parse((await selected[0].text()).replace(/^\uFEFF/,'' )).site;
  // This browser folder handle belongs to Ironbark. The native checker rechecks
  // Carborough sources directly; never compare them with files in the IB share.
  if(auditSite!=='ironbark')root=null;
  cadMessage('Checking the audit and current drawing / spreadsheet checksums…');
  const hashes=root?await sourceFingerprints(root):{},body=new FormData();
  ['audit','metadata','verification'].forEach((key,i)=>body.append(key,selected[i],selected[i].name));body.append('fingerprints',JSON.stringify(hashes));
  if(manifest)body.append('manifest',manifest,manifest.name);
  const result=await request('/project-registers/cad-audit',{method:'POST',body});
  const counts={};for(const status of Object.values(result.source_checks||{}))counts[status]=(counts[status]||0)+1;
  cadMessage((result.site||'Ironbark No.1')+' CAD audit '+result.state+' · '+result.records+' checks · audited '+new Date(result.audit_date).toLocaleString('en-AU')+'\nSources: '+Object.entries(counts).map(([status,count])=>count+' '+status.toLowerCase()).join(' · ')+(result.warnings?.length?'\n'+result.warnings.join('\n'):''));
  await window.loadMasterCollars?.();
 }
 el('cad-refresh').onclick=()=>run(async()=>{
  if(!config?.cad)throw Error('Refresh this page to load the CAD source configuration.');
  const root=await storage(false);if(!root)throw Error('Connect the 7. Tech Services source folder above first.');
  if(await root.queryPermission({mode:'read'})!=='granted'&&await root.requestPermission({mode:'read'})!=='granted')throw Error('Read access is needed to check the CAD audit sources.');
  cadMessage('Finding the latest completed Ironbark CAD audit…');
  const runs=await directory(root,config.cad.run_path),completed=[];
  for await(const [name,dir] of runs.entries()){
   if(dir.kind!=='directory')continue;
   try{const file=await(await dir.getFileHandle('run-metadata.json')).getFile();const meta=JSON.parse((await file.text()).replace(/^\uFEFF/,''));
    if(meta.allAnalysisUsedLocalCopies&&meta.sourceFilesUnchanged&&meta.generatedAt&&meta.sources?.some(s=>s.Source?.includes('IB6006 Ironbark')))completed.push({dir,at:Date.parse(meta.generatedAt)});
   }catch(e){if(e.name!=='NotFoundError')throw e;}
  }
  completed.sort((a,b)=>b.at-a.at);if(!completed.length)throw Error('No completed Ironbark audit found. Run Run-IronbarkAudit.cmd in the AutoCAD Audit folder first.');
  const files=[];for(const name of ['combined-audit.json','run-metadata.json','verification.json'])files.push(await(await completed[0].dir.getFileHandle(name)).getFile());
  try{files.push(await(await completed[0].dir.getFileHandle('manifest.json')).getFile());}catch(e){if(e.name!=='NotFoundError')throw e;}
  await importCad(files,root);
 },cadMessage);
 el('cad-select').onclick=()=>el('cad-upload').click();el('cad-upload').onchange=()=>run(async()=>{
  if(!config?.cad)throw Error('Refresh this page to load the CAD source configuration.');
  let root=await storage(false);if(root&&await root.queryPermission({mode:'read'})!=='granted')root=null;
  await importCad([...el('cad-upload').files],root);
 },cadMessage);
 const previous=window.loadDataImports;window.loadDataImports=async()=>{await load();return previous?.();};
})();
