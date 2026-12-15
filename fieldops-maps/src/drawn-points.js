import {attributeFields} from './attribute-style.js';
import {setPinLabel} from './pin-label.js';

const blank=value=>value==null||String(value).trim()==='';
const safe=key=>!key.startsWith('_')&&!['constructor','prototype'].includes(key);

export function pointFields(layer){
 const meta=layer?.metadata||{},settings=meta.import_settings||{};
 const fields=attributeFields(layer?.fc).filter(safe);
 const find=pattern=>fields.find(key=>pattern.test(key.trim()));
 const imported=settings.tableMode!=='join'&&fields.includes(settings.x)&&fields.includes(settings.y)&&settings.x!==settings.y;
 const x=imported?settings.x:find(/^easting$/i),y=imported?settings.y:find(/^northing$/i);
 const crs=layer?.source_crs||settings.crs;
 // Do not guess the grid for metre columns, or reverse a custom calibration as a simple CRS change.
 const custom=meta.control_points||settings.gcps||meta.source_epoch||settings.epoch;
 let coordinates=null;
 if(!custom&&settings.tableMode!=='join'){
  if(x&&y&&crs&&!(crs==='EPSG:4326'&&/^(easting|northing)$/i.test(x.trim()))){
   coordinates={x,y,crs,pipeline:meta.pipeline||settings.pipeline};
  }else if(!imported){
   const lng=find(/^(longitude|lng|lon)$/i),lat=find(/^(latitude|lat)$/i);
   if(lng&&lat)coordinates={x:lng,y:lat,crs:'EPSG:4326'};
  }
 }
 return {fields,coordinates};
}

export function drawnPoint(geometry,text,{fields}){
 const properties=fields.length?Object.fromEntries(fields.map(key=>[key,null])):{name:''};
 return setPinLabel({type:'Feature',geometry,properties},text);
}

// Work on a copy at save time so undo, discarded edits and failed conversions leave the layer alone.
export async function fillPointCoordinates(fc,schema,getEngine){
 const {coordinates}=schema;
 if(!coordinates)return;
 const {x,y,crs,pipeline}=coordinates;
 const points=fc.features.filter(f=>f.geometry?.type==='Point'&&blank(f.properties?.[x])&&blank(f.properties?.[y]));
 if(!points.length)return;
 const positions=points.map(f=>f.geometry.coordinates.slice(0,2));
 const args=pipeline?['-s_srs',crs,'-t_srs','EPSG:4326','-ct',pipeline,'-i','-output_xy']:
  ['-s_srs','EPSG:4326','-t_srs',crs,'-output_xy'];
 const values=crs==='EPSG:4326'&&!pipeline?positions:await (await getEngine()).gdaltransform(positions,args);
 if(values?.length!==points.length||!values.every(pair=>Number.isFinite(pair?.[0])&&Number.isFinite(pair?.[1]))){
  throw Error('Could not calculate point coordinates. Check the layer coordinate system and try again.');
 }
 const precision=crs==='EPSG:4326'||/^(longitude|lon|lng|latitude|lat)$/i.test(x)?8:3;
 points.forEach((f,i)=>{
  const p=f.properties??={};
  p[x]=Number(values[i][0].toFixed(precision));p[y]=Number(values[i][1].toFixed(precision));
 });
}
