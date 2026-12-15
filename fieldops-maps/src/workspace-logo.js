import {readPrintLayout,writePrintLayout} from './print-storage.js';
export const logoKey=(userId,workspaceId)=>`logo:${userId||'guest'}:${workspaceId||'personal'}`;
export function isArgoWorkspace({workspaceId,workspaceName}){
 return Boolean(workspaceId)&&workspaceName?.trim().toLowerCase()==='argo nr';
}
export async function workspaceBranding(context){
 const saved=await readPrintLayout(logoKey(context.userId,context.workspaceId)).catch(()=>undefined);
 // Inline the original PNG so saved pages and exported SVGs are self-contained.
 const fallback=isArgoWorkspace(context)?(await import('./assets/argo-nr.png?inline')).default:null;
 return {fallback,logo:saved===undefined?fallback:saved};
}
export async function mountWorkspaceLogo(host,userId,workspaceId,workspaceName){
 const document=host.ownerDocument,key=logoKey(userId,workspaceId),box=document.createElement('section');
 box.innerHTML='<h3>Workspace logo</h3><p>Use this logo in Create Map and Export image. Changes apply to this workspace on this device.</p><img alt="Workspace logo" hidden style="max-width:180px;max-height:90px;object-fit:contain"><label>Upload logo (PNG, JPG or WebP, up to 5 MB)<input type="file" accept="image/png,image/jpeg,image/webp" disabled></label><button type="button" disabled>Remove logo</button><button type="button" data-restore-logo hidden>Restore default logo</button><p role="status"></p>';host.append(box);
 const image=box.querySelector('img'),input=box.querySelector('input'),status=box.querySelector('[role=status]'),remove=box.querySelector('button'),restore=box.querySelector('[data-restore-logo]');
 let fallback;
 const show=src=>{image.hidden=!src;if(src)image.src=src;else image.removeAttribute('src');remove.disabled=!src;restore.hidden=!fallback||src===fallback;};
 try{const branding=await workspaceBranding({userId,workspaceId,workspaceName});fallback=branding.fallback;show(branding.logo);}catch(e){status.textContent=e.message;}
 input.disabled=false;
 input.onchange=async()=>{const file=input.files[0];if(!file)return;input.disabled=true;remove.disabled=true;try{
  if(file.size>5*1024*1024||!['image/png','image/jpeg','image/webp'].includes(file.type))throw Error('Choose a PNG, JPG or WebP logo up to 5 MB.');
  const bitmap=await createImageBitmap(file),scale=Math.min(1,1600/Math.max(bitmap.width,bitmap.height)),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();const src=canvas.toDataURL('image/png');await writePrintLayout(key,src);show(src);status.textContent='Logo saved. Open Create Map or Export image to see it on your map.';
 }catch(e){status.textContent=e.message;remove.disabled=image.hidden;}finally{input.disabled=false;input.value='';}};
 remove.onclick=async()=>{try{await writePrintLayout(key,null);show(null);status.textContent='Logo removed. Existing layouts keep their placed images.';}catch(e){status.textContent=e.message;}};
 restore.onclick=async()=>{try{await writePrintLayout(key,undefined);show(fallback);status.textContent='Default logo restored. Existing layouts keep their placed images.';}catch(e){status.textContent=e.message;}};
}
