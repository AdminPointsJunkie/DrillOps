import {defineConfig} from 'vite';
import {fileURLToPath} from 'node:url';
// svg2pdf.js 2.9.0 uses an alternation for every character in a data URI.
// Large A3 map images overflow the browser's regexp stack. A single character
// class accepts the same content (including newlines) with constant stack use.
const largeMapImages={
 name:'fieldmaps-svg2pdf-images',enforce:'pre',
 transform(source,id){
  if(!id.split('?')[0].endsWith('/svg2pdf.js/dist/svg2pdf.es.min.js'))return;
  const tail=String.raw`(base64))?,((?:.|\s)*)$/i`;
  if(source.split(tail).length!==2)this.error('Review the svg2pdf image parser after the dependency change.');
  return {code:source.replace(tail,String.raw`(base64))?,([\s\S]*)$/i`),map:null};
 }
};
export default defineConfig({
 plugins:[largeMapImages],
 // Let the development server run the same transform before loading svg2pdf.
 optimizeDeps:{
  exclude:['svg2pdf.js'],
  include:['font-family-papandreou','svgpath','cssesc','specificity'].map(name=>'svg2pdf.js > '+name)
 },
 base:'/maps/',worker:{format:'es'},build:{chunkSizeWarningLimit:650,rollupOptions:{input:{reset:fileURLToPath(new URL('./reset.html',import.meta.url)),operator:fileURLToPath(new URL('./operator.html',import.meta.url)),share:fileURLToPath(new URL('./share.html',import.meta.url)),cloudRedirect:fileURLToPath(new URL('./cloud-redirect.html',import.meta.url)),maps:fileURLToPath(new URL('./index.html',import.meta.url)),setup:fileURLToPath(new URL('./setup.html',import.meta.url))}}}});
