const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const contractor='DEPCO Drilling',project='Ironbark',workspace_id='a7ecd88b-8ba9-4c5f-80c8-872fcc50f34f',program='Exploration';
const common={workspace_id,contractor,project,program,date:'2026-12-01',drill_rig:'DR17',shift:'Day',code:'Drill_Core',total_metres:20,total_time:'2:00',notes:'EOH',source_file:'test.pdf'};
const rows=[
 {...common,id:1,hole_num:'IB672C'},
 {...common,id:2,hole_num:'IB672',notes:'Drilling'},
 {...common,id:3,hole_num:'IB673',notes:'Core run'},
 {...common,id:4,hole_num:'IB674',drill_rig:'DR28',date:'2026-12-02'},
 {...common,id:5,hole_num:'IB675',date:'2026-12-03'},
 {...common,id:6,hole_num:'CD1700',project:'Carborough Downs',date:'2026-12-04'}
];
const points=rows.map((r,i)=>({...r,lat:-21.75133895,lng:148.15754049,site:'Ironbark No.1',source:'Plan'}));
Object.assign(points[3],{lng:148.1668,lat:-21.7572});
Object.assign(points[4],{workspace_id:'other'});
Object.assign(points[5],{site:'Carborough Downs',lat:-21.992,lng:148.26,source:'1Point'});
const api={
 '/mobile/me':{name:'Sample',role:'System Administrator',management_portal_access:true,apps:['eos'],owner:true},
 '/platform/context':{platform_admin:true,workspaces:[{id:workspace_id,name:'Sample company',role:'owner'}],projects:[{id:'p',workspace_id,name:program}],campaigns:[],shares:[]},
 '/contractors':[{name:contractor,category:'Drilling',program}],'/clients':[{id:1,name:'Sample'}],
 '/projects':[project,'Carborough Downs'].map((name,i)=>({id:i+1,client_id:1,name,program})),
 '/activity-report-data':{activities:rows,completed_boreholes:[{...rows[2],notes:'Confirmed complete'}],consumables:[]},
 '/eos/report-map':points
};
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1050}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(({contractor,workspace_id})=>{
   localStorage.setItem('drillops_supabase_session',JSON.stringify({access_token:'test',expires_at:9999999999,user:{id:'test-user'}}));
   localStorage.setItem('drillops_business_scope',JSON.stringify({subject:'test-user',workspace_id,project_id:'',campaign_id:''}));
   sessionStorage.setItem('drillops_contractor',contractor);
  },{contractor,workspace_id});
  const base=process.env.TEST_BASE_URL||'http://localhost:8797';
  let reads=0,fail=false,offline=false;
  const tiles=new Set();
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(['http://localhost:8000','https://api.drillops.com.au'].includes(url.origin)){
    if(url.pathname==='/eos/report-map'){
     reads++;assert.equal(url.searchParams.get('contractor'),contractor);
     if(fail)return route.fulfill({status:503,json:{}});
    }
    return route.fulfill({json:api[url.pathname]||[]});
   }
   if(url.hostname.endsWith('.raspy-credit-4b2a.workers.dev')){
    assert.match(url.href,/^https:\/\/(ironbark|carborough)-20261108\.raspy-credit-4b2a\.workers\.dev\/\d+\/\d+\/\d+\.webp$/);
    tiles.add(url.href);
    if(offline)return route.abort();
    if(process.env.LIVE_TILES)return route.continue();
    return route.fulfill({contentType:'image/svg+xml',headers:{'access-control-allow-origin':'*'},body:'<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#657950"/></svg>'});
   }
   if(url.origin!==base)return route.abort();
   if(process.env.TEST_BASE_URL)return route.continue();
   return route.fulfill({path:path.join(__dirname,'../docs',url.pathname)});
  });
  await page.goto(base+'/eos.html?view=reports');
  await page.waitForFunction(()=>document.querySelector('#page-reports.active')&&!document.getElementById('eos-period-document').hidden);
  await page.locator('#eos-period-preset').selectOption('all');
  const section=page.locator('#eos-map-section'),pins=section.locator('circle'),status=page.locator('#eos-map-status');
  await page.waitForFunction(()=>document.querySelector('#eos-map-plans circle')&&!document.querySelector('#eos-period-print').disabled);
  assert.match(await status.innerText(),/4 of 5 mapped.*IB675/);
  assert.deepEqual(await pins.locator('title').allTextContents(),['CD1700','IB672C','IB673','IB674']);
  assert.deepEqual(await section.locator('img').evaluateAll(imgs=>imgs.map(i=>[i.getAttribute('src'),i.naturalWidth])),[['assets/map-overlays/CD001-overlay.png',4096],['assets/map-overlays/IB001-overlay.png',4096]]);
  const iron=section.locator('figure').last(),img=iron.locator('img'),pin=iron.locator('circle').first();
  const ready=()=>page.waitForFunction(()=>!document.querySelector('#eos-period-print').disabled);
  assert.deepEqual(await section.locator('.eos-map-source').allTextContents(),Array(2).fill('Aerial imagery · 8 Nov 2026'));
  // Tile containing the first collar at each site (Web Mercator XYZ).
  assert.ok(tiles.has('https://ironbark-20261108.raspy-credit-4b2a.workers.dev/17/119478/73652.webp'));
  assert.ok(tiles.has('https://carborough-20261108.raspy-credit-4b2a.workers.dev/17/119515/73747.webp'));
  assert.deepEqual(await section.locator('canvas').evaluateAll(cs=>cs.map(c=>c.getContext('2d').getImageData(c.width/2,c.height/2,1,1).data[3])),[255,255]);
  const cropped=await img.boundingBox();
  await iron.getByRole('button',{name:'Show full plan'}).click();
  await ready();
  const full=await img.boundingBox(),dot=await pin.boundingBox();
  assert.ok(full.width<cropped.width);
  assert.ok(Math.abs((dot.x+dot.width/2-full.x)/full.width-.08031)<.002);
  assert.ok(Math.abs((dot.y+dot.height/2-full.y)/full.height-.1677)<.002);
  await iron.getByRole('button',{name:'Fit boreholes'}).click();
  await ready();
  const capture=process.env.CAPTURE_EOS;
  if(capture)await iron.screenshot({path:path.join(capture,'iron.png')});
  const pdf=await page.pdf({preferCSSPageSize:true,printBackground:true,...(capture?{path:path.join(capture,'report.pdf')}:{})});
  assert.ok(pdf.length>100000);
  const {getDocument}=await import(require('node:url').pathToFileURL(require.resolve('pdfjs-dist/legacy/build/pdf.mjs')).href);
  const doc=await getDocument({data:new Uint8Array(pdf),useSystemFonts:true}).promise;
  const pages=[];
  for(let i=1;i<=doc.numPages;i++){
   const content=await (await doc.getPage(i)).getTextContent();
   pages.push(content.items.map(t=>t.str).join(' '));
  }
  await doc.destroy();
  assert.match(pages.at(-3),/Shift register/);
  assert.match(pages.at(-2),/CD001 mine plan/);
  assert.match(pages.at(-1),/IB001 mine plan/);
  for(const text of pages.slice(-2)){
   assert.equal(text.match(/Aerial imagery/g)?.length,1);
   assert.doesNotMatch(text,/Shift register/);
  }
  offline=true;
  await page.locator('#eos-period-rig').selectOption('DR28');
  await page.waitForFunction(()=>document.querySelectorAll('#eos-map-plans circle').length===1);
  assert.deepEqual(await pins.locator('title').allTextContents(),['IB674']);
  await ready();
  assert.match(await section.locator('.eos-map-source').innerText(),/unavailable/);
  const single=await getDocument({data:new Uint8Array(await page.pdf({preferCSSPageSize:true})),useSystemFonts:true}).promise;
  const last=await (await single.getPage(single.numPages)).getTextContent();
  const text=last.items.map(t=>t.str).join(' ');
  assert.match(text,/IB001 mine plan/);
  assert.doesNotMatch(text,/Shift register/);
  await single.destroy();
  assert.equal(reads,1);
  await page.locator('#eos-period-to').fill('2026-12-01');
  await page.locator('#eos-period-to').dispatchEvent('change');
  assert.equal(await section.isVisible(),false);
  assert.equal(await pins.count(),0);
  await page.locator('#eos-period-rig').selectOption('');
  await page.waitForFunction(()=>document.querySelectorAll('#eos-map-plans circle').length===2);
  assert.deepEqual(await pins.locator('title').allTextContents(),['IB672C','IB673']);
  fail=true;
  await page.locator('#page-reports .eos-period-toolbar').getByText('Refresh').click();
  await page.waitForFunction(()=>document.querySelector('#eos-map-status').textContent.includes('Refresh'));
  assert.equal(await pins.count(),0);
  assert.equal(await page.locator('#eos-period-print').isEnabled(),true);
  assert.deepEqual(errors,[]);
  console.log('PASS scoped completions, map bounds, DXFs over XYZ tiles, separate final PDF pages, offline imagery, rig/date filters and unavailable locations');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
