import fs from 'node:fs/promises';
import path from 'node:path';
import {loadWorkbook, scalar} from './portable-workbook.mjs';

// Ported from the Ironbark AutoCAD Audit script. Source workbooks and drawings are
// read only; the runner supplies independently verified local snapshots.
export const TAIL_FIELDS = Object.freeze([
  {field:'seamRoofRL', label:'Seam roof RL', decimals:2, layer:/leich.*roof.*\(rl\)/i},
  {field:'seamRoofDepth', label:'Seam roof depth', decimals:2, layer:/leich.*overburden/i},
  {field:'thickness', label:'Seam thickness', decimals:2, layer:/seam\s*thickness/i},
  {field:'roofInterceptX', label:'Roof intercept Easting', decimals:3, axis:'x'},
  {field:'roofInterceptY', label:'Roof intercept Northing', decimals:3, axis:'y'},
  {field:'roofInterceptZ', label:'Roof intercept RL', decimals:3, axis:'z'},
]);
const emptyValues = () => Object.fromEntries(TAIL_FIELDS.map(f => [f.field, null]));
// These aliases are present in the Ironbark base map. Keep the match anchored:
// collar POINTs and other seams must never become roof-intercept candidates.
export const isRoofInterceptLayer = layer => /^(?:New\s+)?Borehole\s+(?:Leichhardt|Leichardt)\s+Roof\s+Intercept$/i.test(String(layer ?? '').trim());
function numeric(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const s = String(value ?? '').trim().replaceAll(',', '');
  return /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(s) && Number.isFinite(Number(s)) ? Number(s) : null;
}
const rounded = (n, dp) => n == null ? null : Math.round((n + Number.EPSILON) * 10 ** dp) / 10 ** dp;
export function normalizeTailBore(value) {
  const text = String(value ?? '').trim().toUpperCase().replace(/\s+/g, '');
  if (/^IB-\d{2}-\d{3}[A-Z]{0,3}$/.test(text)) return text;
  return /^IB-?\d{3,5}[A-Z]{0,3}$/.test(text) ? text.replace(/^IB-/, 'IB') : null;
}

export function expectedFromValues(values, seam='LHD') {
  const headers = (values[0] || []).map(v => String(v ?? '').trim());
  const rows = values.slice(1).filter(r => r.some(v => v != null && String(v).trim() !== '')).map((r, i) => ({...Object.fromEntries(headers.map((h,j) => [h,r[j]])), sourceRow:i+2}));
  const bores = [...new Set(rows.map(r => normalizeTailBore(r.Hole)).filter(Boolean))];
  const bore = bores.length === 1 ? bores[0] : null;
  const fail = error => ({bore, expected:emptyValues(), error});
  const required = ['Hole','Seam','From_Depth','To_Depth','True_From_Elevation','True_Easting_From_Depth','True_Northing_From_Depth'];
  if (required.some(h => headers.filter(v => v === h).length !== 1)) return fail('Missing or duplicate required tail workbook columns.');
  if (bores.length !== 1) return fail(bores.length ? 'More than one borehole is present in this tail workbook.' : 'No valid Ironbark borehole ID is recorded in the tail workbook.');
  const selected = rows.filter(r => String(r.Seam ?? '').trim().toUpperCase() === seam.toUpperCase());
  if (!selected.length) return fail(`No ${seam} seam rows are recorded in the tail workbook.`);
  if (selected.some(r => normalizeTailBore(r.Hole) !== bore)) return fail(`${seam} seam rows have blank, invalid or conflicting borehole IDs.`);
  if (selected.some(r => numeric(r.From_Depth) == null || numeric(r.To_Depth) == null || numeric(r.From_Depth) < 0 || numeric(r.To_Depth) < numeric(r.From_Depth))) return fail(`${seam} seam depths are blank, invalid or reversed.`);
  selected.sort((a,b) => numeric(a.From_Depth)-numeric(b.From_Depth));
  if (selected.some((r,i) => i && numeric(r.From_Depth) < numeric(selected[i-1].To_Depth))) return fail(`${seam} seam intervals overlap or are duplicated.`);
  const first=selected[0], last=selected.at(-1);
  if (['True_From_Elevation','True_Easting_From_Depth','True_Northing_From_Depth'].some(k => numeric(first[k]) == null)) return fail(`${seam} roof coordinates contain blank or invalid values.`);
  return {bore, datum:String(first.Datum ?? '').trim(), sourceRows:selected.map(r=>r.sourceRow), expected:{
    seamRoofRL:rounded(numeric(first.True_From_Elevation),2), seamRoofDepth:rounded(numeric(first.From_Depth),2),
    thickness:rounded(numeric(last.To_Depth)-numeric(first.From_Depth),2),
    roofInterceptX:rounded(numeric(first.True_Easting_From_Depth),3), roofInterceptY:rounded(numeric(first.True_Northing_From_Depth),3), roofInterceptZ:rounded(numeric(first.True_From_Elevation),3),
  }};
}

export function parseTailDxf(text) {
  const lines=text.split(/\r?\n/), entities=[]; let section=null,current=null;
  const finish=()=>{
    if (!current || section !== 'ENTITIES' || !['TEXT','MTEXT','ATTRIB','POINT'].includes(current.type)) return;
    const get=code=>current.groups.find(g=>g.code===code)?.value;
    if (get(67) === '1' || (get(410) && get(410).trim().toUpperCase() !== 'MODEL')) return;
    const content=current.groups.filter(g=>g.code===1||g.code===3).map(g=>g.value).join('').replace(/\\P/gi,' ').replace(/\\[A-Za-z][^;]*;/g,'').replace(/[{}]/g,'').trim();
    entities.push({type:current.type,handle:get(5)||'',layer:get(8)||'',text:content,x:numeric(get(10)),y:numeric(get(20)),z:numeric(get(30)),index:entities.length});
  };
  for (let i=0;i+1<lines.length;i+=2) {
    const code=Number(lines[i].trim()),value=lines[i+1];
    if (code===0 && value.trim()==='SECTION') {finish();current=null;section=Number(lines[i+2]?.trim())===2 ? lines[i+3]?.trim() : null;i+=2;continue;}
    if (code===0 && value.trim()==='ENDSEC') {finish();current=null;section=null;continue;}
    if (section!=='ENTITIES') continue;
    if (code===0) {finish();current={type:value.trim().toUpperCase(),groups:[]};}
    else current?.groups.push({code,value});
  }
  finish(); return entities;
}
const distance=(a,b)=>a?.x==null||a?.y==null||b?.x==null||b?.y==null ? Infinity : Math.hypot(a.x-b.x,a.y-b.y);
function nearest(items,target,radius) {
  const candidates=items.map(entity=>({entity,distance:distance(entity,target)})).filter(x=>x.distance<=radius).sort((a,b)=>a.distance-b.distance||a.entity.index-b.entity.index);
  if (!candidates.length) return {entity:null};
  if (candidates[1] && Math.abs(candidates[1].distance-candidates[0].distance)<=0.001) return {entity:null,ambiguous:true};
  return {entity:candidates[0].entity};
}
function checkDetail(spec, expected, entity, anchor, problem, review=false) {
  const number=spec.axis ? entity?.[spec.axis] : numeric(String(entity?.text ?? '').replaceAll(',','').match(/[-+]?(?:\d+(?:\.\d*)?|\.\d+)/)?.[0]);
  const cad=rounded(number ?? null,spec.decimals);
  const issue=problem || (cad==null ? 'CAD value is missing or invalid.' : cad===expected ? '' : `${spec.label} differs from the tail workbook.`);
  return {field:spec.field,label:spec.label,expected,cad,difference:cad==null||expected==null ? null : rounded(cad-expected,spec.decimals),status:review||expected==null?'REVIEW':issue?'FAIL':'PASS',issue,
    cadLayer:entity?.layer??null,cadHandle:entity?.handle??null,cadX:entity?.x??null,cadY:entity?.y??null,anchorHandle:anchor?.handle??null,anchorX:anchor?.x??null,anchorY:anchor?.y??null,decimals:spec.decimals};
}
function refresh(row) {
  row.cad=Object.fromEntries(row.checks.map(c=>[c.field,c.cad]));
  row.status=row.checks.some(c=>c.status==='FAIL')?'FAIL':row.checks.some(c=>c.status==='REVIEW')?'REVIEW':'PASS';
  row.issues=[...new Set(row.checks.filter(c=>c.status!=='PASS').map(c=>c.issue))].map(issue=>({severity:row.status==='FAIL'?'High':'Medium',issue}));
  row.topSeverity=row.issues[0]?.severity||'None';
}
export function compareTails(expectedRows, entities, seam='LHD') {
  const texts=entities.filter(e=>e.type!=='POINT'),points=entities.filter(e=>e.type==='POINT'&&isRoofInterceptLayer(e.layer));
  const rows=[],assignments=new Map();
  for (const source of expectedRows) {
    const anchors=texts.filter(e=>normalizeTailBore(e.text)===source.bore),anchor=anchors.length===1?anchors[0]:null;
    const row={...source,seam,cad:emptyValues(),checks:[],issues:[]};delete row.error;
    const point=nearest(points,{x:source.expected.roofInterceptX,y:source.expected.roofInterceptY},25);
    for (const spec of TAIL_FIELDS) {
      let selected,problem,review=false;
      if (source.error) {problem=source.error;review=true;}
      else if (spec.axis) {selected=point.entity;problem=point.ambiguous?'Ambiguous roof intersection POINTs at the same distance.':!selected?'No roof intersection POINT within 25 m of the expected roof position.':'';review=!!point.ambiguous;}
      else if (!anchor) {problem=anchors.length?'Multiple exact bore-ID labels make the tail annotation ambiguous.':'No exact bore-ID label found in model space.';review=anchors.length>0;}
      else {const match=nearest(texts.filter(e=>spec.layer.test(e.layer)),anchor,50);selected=match.entity;problem=match.ambiguous?'Ambiguous tail annotations at the same distance.':!selected?`No ${spec.label.toLowerCase()} annotation within 50 m of the bore label.`:'';review=!!match.ambiguous;}
      const detail=checkDetail(spec,source.expected[spec.field],selected,anchor,problem,review);row.checks.push(detail);
      if (selected) {const key=`${spec.axis?'point':'text'}:${selected.index}`;if(!assignments.has(key))assignments.set(key,[]);assignments.get(key).push({row,detail});}
    }
    rows.push(row);
  }
  for(const uses of assignments.values()) if(new Set(uses.map(u=>u.row.bore)).size>1) for(const {detail} of uses) {detail.status='REVIEW';detail.issue='The same CAD entity is matched to more than one borehole; association requires review.';}
  for(const row of rows)refresh(row);
  return rows.sort((a,b)=>a.bore.localeCompare(b.bore,undefined,{numeric:true}));
}
export async function auditTails({workbooks,dxf,seam='LHD'}) {
  const workbookErrors=[],grouped=new Map();
  for (const input of workbooks) {
    let result;
    try {
      const workbook=await loadWorkbook(input.path), sheet=workbook.worksheets[0];
      if(!sheet)throw new Error('Workbook has no worksheets.');
      const values=[];
      for(let i=1;i<=sheet.rowCount;i++) {const row=[];for(let j=1;j<=sheet.columnCount;j++){const cell=sheet.getCell(i,j);row.push(scalar(cell.type===6 ? cell.model.result : cell.value,workbook.properties.date1904));}values.push(row);}
      result=expectedFromValues(values,seam);
    } catch(error) {result={error:`Unable to read tail workbook: ${error.message}`,bore:null};}
    const source={sourceRole:input.role,sourceFile:path.resolve(input.path)};
    if(result.error)workbookErrors.push({...source,...(result.bore?{bore:result.bore}:{}),error:result.error});
    if(!result.bore)continue;
    if(!grouped.has(result.bore))grouped.set(result.bore,[]);
    grouped.get(result.bore).push({...result,...source,sourceRoles:[input.role]});
  }
  const expectedRows=[];
  for(const [bore,items] of grouped){
    const selected=items[0];
    if(items.length>1){selected.error='Multiple tail workbooks contain this borehole; select one authoritative workbook.';selected.sourceRoles=items.map(i=>i.sourceRole);for(const item of items)workbookErrors.push({bore,sourceRole:item.sourceRole,sourceFile:item.sourceFile,error:selected.error});}
    expectedRows.push(selected);
  }
  const rows=compareTails(expectedRows,parseTailDxf(await fs.readFile(dxf,'utf8')),seam);
  if(!workbooks.length)workbookErrors.push({sourceRole:null,sourceFile:null,error:'No XLSX tail workbooks were found in the configured folder.'});
  return {supported:true,seam,rows,rowCount:rows.length,workbookErrors,inputWorkbookCount:workbooks.length};
}
