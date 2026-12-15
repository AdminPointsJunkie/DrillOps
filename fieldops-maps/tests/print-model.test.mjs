import test from 'node:test';
import assert from 'node:assert/strict';
import {standardPage,resizePage,exportSize,imageExportSize,tokens,moveItem,placeCompanyLogo,isCompanyLogo,sampleLayouts} from '../src/print-model.js';
import {isArgoWorkspace} from '../src/workspace-logo.js';
const context={title:'Exploration map',description:'Current plan',center:[-27,153],zoom:12,layers:[{id:'one'}]};
test('the built-in logo is scoped to the Argo NR workspace',()=>{
 assert.equal(isArgoWorkspace({workspaceId:'w',workspaceName:' ARGO NR '}),true);
 assert.equal(isArgoWorkspace({workspaceId:'w',workspaceName:'Argo NR test'}),false);
 assert.equal(isArgoWorkspace({workspaceName:'Argo NR'}),false);
});
test('saved pages and sample layouts get one logo, reusing the permit placeholder',()=>{
 for(const page of [standardPage(context),...sampleLayouts(context).map(t=>t.page)]){
  const logo=placeCompanyLogo(page,'saved');
  assert.equal(placeCompanyLogo(page,'updated'),logo);
  assert.equal(logo.src,'updated');
  assert.equal(page.items.filter(isCompanyLogo).length,1);
  assert.equal(page.items.some(i=>i.label==='Company logo placeholder'),false);
  assert.ok(logo.x>=0&&logo.y>=0&&logo.x+logo.w<=page.width&&logo.y+logo.h<=page.height);
  if(page.width===420)assert.deepEqual([logo.x,logo.y,logo.w,logo.h],[350,267,68,28]);
 }
});
test('manual logos and intentional removals survive automatic placement until explicitly replaced',()=>{
 const page=standardPage(context);
 page.items.push({type:'image',label:'Company logo',src:'manual'});
 assert.equal(placeCompanyLogo(page,'default').src,'manual');
 page.items.pop();page.logoRemoved=true;
 assert.equal(placeCompanyLogo(page,'default'),undefined);
 const placed=placeCompanyLogo(page,'default',{explicit:true,quick:true});
 assert.equal(placed.src,'default');assert.ok(placed.x<page.width/2);
 assert.equal(page.logoRemoved,undefined);
});
test('standard layout includes linked map, legend and locator with printable furniture',()=>{const page=standardPage(context),map=page.items.find(i=>i.type==='map');assert.equal(map.north,true);assert.equal(map.scale,true);for(const item of page.items.filter(i=>['legend','locator'].includes(i.type)))assert.equal(item.target,map.id);assert.deepEqual(map.layers,['one']);});
test('changing paper size scales all items; movement and resize stay on page',()=>{const page=standardPage(context),item=page.items[0],before=item.w;resizePage(page,594,420);assert.equal(item.w,before*2);moveItem(item,-1000,-1000,page);assert.equal(item.x,0);assert.equal(item.y,0);moveItem(item,10000,10000,page,true);assert.equal(item.w,page.width);assert.equal(item.h,page.height);});
test('large posters respect pixel and memory ceilings without silently promising requested DPI',()=>{const dimensions=exportSize(2540,2540,600);assert.ok(dimensions.width<=16384);assert.ok(dimensions.width*dimensions.height<=32000000);assert.equal(dimensions.reduced,true);assert.throws(()=>exportSize(2541,300,300));assert.equal(exportSize(210,297,150).reduced,false);});
test('quick export preserves selected aspect ratio and reports resolution limits',()=>{const d=imageExportSize(1920,1080,2);assert.equal(d.width,3840);assert.equal(d.height,2160);assert.equal(d.reduced,false);assert.ok(imageExportSize(9600,9600,4).reduced);assert.throws(()=>imageExportSize(50,1080,2));});
test('text tokens render current map values without interpreting HTML',()=>{assert.equal(tokens('{{ map.title }} — {{ map.description }}',context),'Exploration map — Current plan');assert.equal(tokens('{{ map.title }}',{title:'<script>text</script>'}),'<script>text</script>');});

test('sample layouts keep map frames and all page items inside printable margins',async()=>{
 const {sampleLayouts}=await import('../src/print-model.js');
 const templates=sampleLayouts({center:[-27,153],zoom:12,layers:[{id:'one'}]});
 assert.equal(templates.length,4);
 for(const {page} of templates){for(const item of page.items){assert.ok(item.x>=0&&item.y>=0);assert.ok(item.x+item.w<=page.width);assert.ok(item.y+item.h<=page.height);if(item.type==='map')assert.equal(item.frame,true);}}
});

test('permit frame uses current map and optional workspace logo without copying permit data',async()=>{
 const {permitPage}=await import('../src/print-model.js');
 const page=permitPage({...context,workspaceLogo:'data:image/png;base64,example'}),map=page.items.find(i=>i.type==='map');
 assert.deepEqual([page.width,page.height],[420,297]);
 assert.deepEqual(map.center,context.center);assert.notEqual(map.center,context.center);
 assert.deepEqual(map.layers,['one']);assert.equal(page.items.find(i=>i.type==='legend').target,map.id);
 assert.equal(page.items.find(i=>i.workspaceLogo).src,'data:image/png;base64,example');
 assert.equal(page.items.find(i=>i.label==='Scale').text,'SCALE: NTS');
 assert.equal(page.items.find(i=>i.label==='Drawing title').text,'{{ map.title }}');
 assert.ok(permitPage(context).items.some(i=>i.label==='Company logo placeholder'));
});


test('corner resizing anchors the opposite corner and stays within the page',async()=>{
 const {resizeItem}=await import('../src/print-model.js');const page={width:200,height:100},start={x:20,y:20,w:60,h:40};
 for(const corner of ['nw','ne','sw','se']){const item={...start};resizeItem(item,start,10,5,page,corner);assert.equal(item.x,corner.includes('w')?30:20);assert.equal(item.y,corner.includes('n')?25:20);assert.equal(item.w,corner.includes('w')?50:70);assert.equal(item.h,corner.includes('n')?35:45);}
 const item={...start};resizeItem(item,start,-1000,-1000,page,'nw');assert.deepEqual(item,{x:0,y:0,w:80,h:60});resizeItem(item,start,1000,1000,page,'nw');assert.equal(item.w,5);assert.equal(item.h,5);
 resizeItem(item,start,1000,1000,page,'se');assert.equal(item.x+item.w,200);assert.equal(item.y+item.h,100);
});
test('all box types have consistent safe frame defaults and can opt out',async()=>{
 const {itemFrame}=await import('../src/print-model.js');
 for(const type of ['map','text','legend','locator','image','section'])assert.deepEqual(itemFrame({type}),{enabled:true,color:'#555555',width:1});
 assert.deepEqual(itemFrame({frame:false,frameColor:'#123abc',frameWidth:3}),{enabled:false,color:'#123abc',width:3});
 assert.equal(itemFrame({frameColor:'bad',frameWidth:100}).color,'#555555');assert.equal(itemFrame({frameWidth:100}).width,10);
});

test('print layer ordering preserves hidden positions and ignores removed layers',async()=>{
 const {orderedPrintLayers,reorderPrintLayer}=await import('../src/print-model.js');
 const layers=['a','b','c'].map(id=>({id})),item={layers:['a','c']};
 assert.deepEqual(orderedPrintLayers(item,layers).map(l=>l.id),['a','c']);
 assert.equal(reorderPrintLayer(item,layers,'c',-1),true);
 assert.deepEqual(orderedPrintLayers(item,layers).map(l=>l.id),['c','a']);
 item.layers.push('b');assert.deepEqual(orderedPrintLayers(item,layers).map(l=>l.id),['c','a','b']);
 assert.equal(reorderPrintLayer(item,layers,'c',-1),false);
 assert.deepEqual(orderedPrintLayers(item,layers.slice(1)).map(l=>l.id),['c','b']);
});
