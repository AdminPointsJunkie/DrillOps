// Real layout regression: DOM-only tests cannot detect inputs clipped by table CSS.
const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');

(async()=>{
 const root=path.resolve(__dirname,'..'),docs=path.join(root,'docs');
 const runtime=fs.readFileSync(process.env.OCR_RUNTIME_FILE||path.join(docs,'workspace/runtime.js'),'utf8');
 const source=runtime.slice(runtime.indexOf('function ocrInput('),runtime.indexOf('async function importReviewedOcrFile('));
 const eos=fs.readFileSync(path.join(docs,'eos.html'),'utf8');
 // Load the same styles, in the same order, as the deployed EOS document.
 const styles=[...eos.matchAll(/<link\b[^>]*href="(\.\/[^"?]+\.css(?:\?[^\"]*)?)"[^>]*>/g)].map(match=>match[0]).join('\n');
 const html='<!doctype html><html><head><meta charset="utf-8">'+styles+'</head><body data-workspace-area="eos"><main><section class="page active" id="page-importer"><div class="chart-card" id="handwritten-import-card"><div id="ocr-preview-panel"></div></div></section></main></body></html>';
 const server=http.createServer((req,res)=>{
  const pathname=new URL(req.url,'http://localhost').pathname;
  if(pathname==='/fixture.html'){res.setHeader('Content-Type','text/html');res.end(html);return;}
  const file=path.resolve(docs,'.'+decodeURIComponent(pathname));
  if(!file.startsWith(docs+path.sep)){res.writeHead(403).end();return;}
  fs.readFile(file,(error,body)=>{if(error){res.writeHead(404).end();return;}
   res.setHeader('Content-Type',path.extname(file)==='.css'?'text/css':'application/octet-stream');res.end(body);});
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
 try{
  const page=await browser.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
  for(const width of [1440,390]){
   await page.setViewportSize({width,height:1000});
   await page.goto('http://127.0.0.1:'+server.address().port+'/fixture.html');
   await page.evaluate(source=>{
    const activity=(comments,source_page,source_log_number)=>({hole_num:'CD1839C',comments,time_from:'05:30',time_to:'06:00',total_time:'0:30',source_page,source_log_number});
    Object.assign(window,{
     ocrCurrentData:{date:'01/12/2026',rig_no:'17',shift:'Day',hole_num:'CD1839C',source_pages:[
      {page:1,date:'1/12/26',rig_no:'17',shift:'Day',log_number:'101799',activity_count:1},
      {page:2,date:'1/12/26',rig_no:'17',shift:'Day',log_number:'101798',activity_count:2}],
      activities:[activity('TRAVEL TO SITE',2,'101798'),activity('Toolbox',2,'101798'),activity('DRILL 99mm PCD — continued drilling after casing',1,'101799')],crew:[],consumables:[]},
     ocrCurrentFile:{name:'08122026064028-0001.pdf'},ocrPreviewContractor:'DEPCO Drilling',
     ocrImportScope:{contractor:'DEPCO Drilling',project:'Carborough Downs',program:'Exploration'},ocrContractRates:[],
     ocrCurrentIntegrityCheck:{warnings:[]},ocrPreviewIndex:0,ocrPendingFiles:[{}],ocrPricingDirty:false,
     esc:value=>String(value??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'),
     attr:value=>String(value??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'),
     importReviewedOcrFile(){},previewNextOcrFile(){},cur:value=>'$'+value,toast(){}
    });
    (0,eval)(source);renderOcrPreview();
   },source);
   const descriptions=page.locator('[data-ocr-activity] [data-ocr-field="comments"]');
   assert.equal(await descriptions.count(),3);
   for(let index=0;index<3;index++){
    const description=descriptions.nth(index);
    await description.scrollIntoViewIfNeeded();
    const geometry=await description.evaluate(element=>{
     const rect=element.getBoundingClientRect(),cell=element.closest('td'),cellRect=cell.getBoundingClientRect();
     const reference=cell.querySelector('[data-ocr-source-reference]').getBoundingClientRect();
     const style=getComputedStyle(element);
     return {left:rect.left,right:rect.right,top:rect.top,bottom:rect.bottom,width:rect.width,height:rect.height,
      cellLeft:cellRect.left,cellRight:cellRect.right,cellTop:cellRect.top,cellBottom:cellRect.bottom,
      referenceBottom:reference.bottom,display:style.display,visibility:style.visibility,
      painted:document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2)===element,value:element.value};
    });
    assert.ok(geometry.width>60&&geometry.height>=20,`${width}px row ${index}: description has a usable box`);
    assert.ok(geometry.left>=geometry.cellLeft&&geometry.right<=geometry.cellRight+1,`${width}px row ${index}: description is fully inside its cell: ${JSON.stringify(geometry)}`);
    assert.ok(geometry.top>=geometry.referenceBottom-1,`${width}px row ${index}: description starts below its source reference: ${JSON.stringify(geometry)}`);
    assert.ok(geometry.bottom<=geometry.cellBottom+1,`${width}px row ${index}: description is not vertically clipped`);
    assert.equal(geometry.painted,true,`${width}px row ${index}: description is painted and pointer-accessible`);
    assert.notEqual(geometry.value,'');
   }
   await descriptions.first().fill('Travel to site — reviewed');
   assert.equal(await page.evaluate(()=>readOcrPreviewData().activities[0].comments),'Travel to site — reviewed');
   assert.deepEqual(await page.evaluate(()=>readOcrPreviewData().activities.map(row=>row.source_page)),[2,2,1]);
   if(process.env.OCR_SCREENSHOT_DIR){
    fs.mkdirSync(process.env.OCR_SCREENSHOT_DIR,{recursive:true});
    await descriptions.first().scrollIntoViewIfNeeded();
    await page.screenshot({path:path.join(process.env.OCR_SCREENSHOT_DIR,`depco-comments-${width}.png`)});
   }
  }
  assert.deepEqual(errors,[]);
  console.log('PASS: DEPCO descriptions stay visible inside their cells below source references at desktop/mobile widths; edits and source references survive review.');
 }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
