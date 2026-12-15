import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'vite';
import {fileURLToPath} from 'node:url';
import config from '../vite.config.js';

test('bundled PDF converter reads a full-resolution A3 map data URI without overflowing the stack',async()=>{
 const bundle=await build({
  root:fileURLToPath(new URL('../',import.meta.url)),configFile:false,plugins:config.plugins,logLevel:'silent',
  build:{write:false,copyPublicDir:false,minify:false,rollupOptions:{
   input:'svg2pdf.js',preserveEntrySignatures:'strict',
   external:['cssesc','font-family-papandreou','jspdf','svgpath','specificity']
  }}
 });
 const code=bundle.output.find(chunk=>chunk.isEntry).code;
 const start=code.indexOf(String.raw`/^\s*data:`),end=code.indexOf('$/i',start);
 assert.ok(start>=0&&end>start,'Expected the SVG image data URI parser in the production bundle');
 const parser=new RegExp(code.slice(start+1,end+1),'i');
 const body='ABCD'.repeat(9_000_000);
 const match=('data:image/png;base64,'+body).match(parser);
 assert.equal(match[2],'image/png');
 assert.equal(match[4],'base64');
 assert.equal(match[5].length,body.length);
 assert.equal('data:image/jpeg;base64,abcd\nefgh'.match(parser)[5],'abcd\nefgh');
 assert.equal('data:image/svg+xml,%3Csvg%2F%3E'.match(parser)[5],'%3Csvg%2F%3E');
});
