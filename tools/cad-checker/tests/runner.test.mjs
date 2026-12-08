import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {Readable} from 'node:stream';
import {runAudit, readBundle, summarize, sha256, SOURCES, execute} from '../runner.mjs';
import {PROFILES} from '../profiles.mjs';

async function fixture(t, profile = 'ironbark') {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'drillops-cad-test-'));
  t.after(async () => { await fs.rm(temp, {recursive: true, force: true}); });
  const sourceRoot = path.join(temp, 'sources');
  for (const [role, relative] of Object.entries(PROFILES[profile].sources)) { const p = path.join(sourceRoot, relative); await fs.mkdir(path.dirname(p), {recursive: true}); await fs.writeFile(p, `fixture original ${role}`); }
  if(PROFILES[profile].tails){const folder=path.join(sourceRoot,PROFILES[profile].tails.folder);await fs.mkdir(folder,{recursive:true});await fs.writeFile(path.join(folder,'IB600C.xlsx'),'tail workbook bytes');}
  const autoCadPath = path.join(temp, 'accoreconsole.exe'); await fs.writeFile(autoCadPath, 'stub executable');
  const converterPath = path.join(temp, 'DrillOps CAD QAQC.exe'); await fs.writeFile(converterPath, 'fixture converter');
  return {temp, config: {profile, sourceRoot, autoCadPath, outputRoot: path.join(temp, 'exports')}, options: {workRoot: path.join(temp, 'runs'), runId: '20261204_fixture', converterPath}};
}
function stubExecutor(hook) {
  return async (command, args, options) => {
    const value = flag => args[args.indexOf(flag) + 1];
    if (args[0] === '--convert-xls') await fs.writeFile(args[2], 'fixture converted master XLSX bytes');
    else if (command.endsWith('accoreconsole.exe')) {
      const script = await fs.readFile(value('/s'), 'utf8');
      const dxf = script.split('\r\n').find(s => s.startsWith('"')).slice(1, -1);
      await fs.writeFile(dxf, '0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n');
    } else if (args[0].endsWith('audit_combined.mjs')) {
      const inputs = {};
      for (const [role, flag] of Object.entries({master: '--master', survey: '--survey', gasRegister: '--gas-register', baseDxf: '--base-dxf', gasDxf: '--gas-dxf'})) inputs[role] = {path: value(flag), sha256: await sha256(value(flag))};
      const rows = [{bore: 'IB458', status: 'PASS', issues: []}, {bore: 'IB459', status: 'FAIL', issues: [{severity: 'High', issue: 'Coordinate mismatch'}]}, {bore: 'IB460', status: 'PASS', issues: [{severity: 'Medium', issue: 'Ambiguous match'}]}];
      let tailWorkbookSet,tails={supported:false,seam:null,reason:'Coal seam tail workbooks are not configured for Carborough Downs.',rows:[],rowCount:0,workbookErrors:[],inputWorkbookCount:0};
      if(args.includes('--tail-inputs')){const descriptor=JSON.parse(await fs.readFile(value('--tail-inputs'),'utf8'));tailWorkbookSet=descriptor.tailWorkbookSet;for(const input of descriptor.workbooks)inputs[input.role]={path:input.path,sha256:await sha256(input.path)};tails={supported:true,seam:'LHD',rows:[],rowCount:0,inputWorkbookCount:descriptor.workbooks.length,workbookErrors:descriptor.workbooks.map(input=>({sourceRole:input.role,sourceFile:input.path,error:'Fixture workbook has no data.'}))};}
      await fs.writeFile(value('--out'), JSON.stringify({site: value('--site'), inputs, ...(tailWorkbookSet?{tailWorkbookSet}:{}),tails,collar: {rowCount: 3, passed: 2, failed: 1, rows}, gas: {rowCount: 3, passed: 2, failed: 1, rows}}, null, 2));
    } else if (args[0].endsWith('build_combined_audit_report.mjs')) await fs.writeFile(value('--output'), 'verified report fixture');
    else if (args[0].endsWith('verify_audit_report.mjs')) await fs.writeFile(args[3], JSON.stringify({workbook: args[1], allCellsVerified: true, tablesAndMergesVerified: true, formulaErrors: []}));
    if (hook) await hook(command, args, options);
    return {code: 0};
  };
}
test('complete run binds unchanged originals, input copies, DXFs, engine and raw file bytes', async t => {
  const f = await fixture(t), progress = [];
  const result = await runAudit(f.config, update => progress.push(update), {...f.options, executor: stubExecutor()});
  assert.equal(progress.at(-1).progress, 96);
  assert.deepEqual(result.summary.collar, {total: 3, passed: 1, exceptions: 1, review: 1});
  const bundle = await readBundle(result.runPath), manifest = JSON.parse(bundle.manifest), metadata = JSON.parse(bundle.metadata);
  assert.equal(manifest.run_id, metadata.runId);
  assert.equal(manifest.generated_at, metadata.generatedAt);
  assert.equal(manifest.inputs.length, 6);
  assert.equal(manifest.tail_workbook_set.files.length,1);
  assert.equal(result.summary.tails.workbook_errors,1);
  assert.equal(manifest.completed, true);
  assert.ok(manifest.engine.files.length >= 4);
  for (const key of ['audit', 'metadata', 'verification']) { assert.equal(typeof bundle[key], 'string'); assert.equal(manifest.files[key].sha256, await sha256(path.join(result.runPath, manifest.files[key].name))); }
  for (const input of manifest.inputs) { assert.equal(input.sha256, input.copy_sha256); assert.equal(path.basename(input.path), path.basename(input.copy_path)); assert.equal(bundle.fingerprints[input.role], input.sha256); }
  assert.equal(JSON.parse(bundle.verification).workbook, metadata.report);
  assert.ok((await fs.stat(path.join(f.config.outputRoot, result.runId, 'manifest.json'))).isFile());
});
test('source mutation during analysis cannot produce a completed manifest', async t => {
  const f = await fixture(t);
  const executor = stubExecutor(async (_, args) => { if (args[0]?.endsWith('audit_combined.mjs')) await fs.appendFile(path.join(f.config.sourceRoot, SOURCES.master), 'changed'); });
  await assert.rejects(runAudit(f.config, () => {}, {...f.options, executor}), /Source changed during the audit/);
  await assert.rejects(fs.access(path.join(f.options.workRoot, f.options.runId, 'manifest.json')));
});
test('local input mutation cannot produce a completed manifest', async t => {
  const f = await fixture(t);
  const executor = stubExecutor(async (_, args) => { if (args[0]?.endsWith('verify_audit_report.mjs')) await fs.appendFile(path.join(f.options.workRoot, f.options.runId, 'source-copies', path.basename(SOURCES.baseDwg)), 'modified'); });
  await assert.rejects(runAudit(f.config, () => {}, {...f.options, executor}), /input copy changed/);
});
test('sync refuses a changed original after completion', async t => {
  const f = await fixture(t), result = await runAudit(f.config, () => {}, {...f.options, executor: stubExecutor()});
  await fs.appendFile(path.join(f.config.sourceRoot, SOURCES.survey), 'changed later');
  await assert.rejects(readBundle(result.runPath), /source file has changed/);
});
test('sync refuses modified evidence bytes', async t => {
  const f = await fixture(t), result = await runAudit(f.config, () => {}, {...f.options, executor: stubExecutor()});
  await fs.appendFile(path.join(result.runPath, 'combined-audit.json'), ' ');
  await assert.rejects(readBundle(result.runPath), /evidence has changed/);
});

test('new or removed tail workbook membership invalidates final run and later sync', async t => {
  const first=await fixture(t),folder=path.join(first.config.sourceRoot,PROFILES.ironbark.tails.folder);
  const executor=stubExecutor(async(_,args)=>{if(args[0]?.endsWith('verify_audit_report.mjs'))await fs.writeFile(path.join(folder,'IB601C.xlsx'),'new workbook');});
  await assert.rejects(runAudit(first.config,()=>{},{...first.options,executor}),/folder contents changed/);
  const second=await fixture(t),result=await runAudit(second.config,()=>{},{...second.options,executor:stubExecutor()});
  const secondFolder=path.join(second.config.sourceRoot,PROFILES.ironbark.tails.folder);
  await fs.writeFile(path.join(secondFolder,'IB601C.xlsx'),'new workbook');
  await assert.rejects(readBundle(result.runPath),/folder contents changed/);
  await fs.unlink(path.join(secondFolder,'IB601C.xlsx'));
  await fs.unlink(path.join(secondFolder,'IB600C.xlsx'));
  await assert.rejects(readBundle(result.runPath),/Could not verify file|folder contents changed/);
});

test('changed tail workbook and changed source set binding refuse completion',async t=>{
  const f=await fixture(t),file=path.join(f.config.sourceRoot,PROFILES.ironbark.tails.folder,'IB600C.xlsx');
  const executor=stubExecutor(async(_,args)=>{if(args[0]?.endsWith('audit_combined.mjs'))await fs.appendFile(file,'changed');});
  await assert.rejects(runAudit(f.config,()=>{},{...f.options,executor}),/Source changed during the audit/);
  const other=await fixture(t),changed=stubExecutor(async(_,args)=>{if(args[0]?.endsWith('audit_combined.mjs')){const file=args[args.indexOf('--out')+1],audit=JSON.parse(await fs.readFile(file,'utf8'));audit.tailWorkbookSet.files=[];await fs.writeFile(file,JSON.stringify(audit));}});
  await assert.rejects(runAudit(other.config,()=>{},{...other.options,executor:changed}),/source set was not bound/);
});
test('paths and run identifiers reject script injection and traversal', async t => {
  const f = await fixture(t);
  await assert.rejects(runAudit(f.config, () => {}, {...f.options, runId: '../escape', executor: stubExecutor()}), /Invalid run ID/);
  await assert.rejects(runAudit({...f.config, autoCadPath: f.config.autoCadPath + '\nQUIT'}, () => {}, {...f.options, executor: stubExecutor()}), /without quotes or line breaks/);
});
test('a child timeout terminates the owned process', async () => {
  await assert.rejects(execute(process.execPath, ['-e', 'setInterval(()=>{},1000)'], {timeoutMs: 100, label: 'Stub'}), /exceeded its time limit/);
});
test('low severity alone stays passed and review never inflates pass counts', () => {
  const summary = summarize({collar: {rows: [{bore:'IB458',status:'PASS',issues:[{severity:'Low',issue:'Note'}]}]},gas:{rows:[{bore:'IB459',status:'PASS',issues:[{severity:'Medium',issue:'Review'}]}]}});
  assert.equal(summary.collar.passed,1); assert.equal(summary.gas.passed,0); assert.equal(summary.gas.review,1);
});

test('Carborough conversion binds original XLS and derived XLSX independently', async t => {
  const f = await fixture(t, 'carborough');
  const result = await runAudit(f.config, () => {}, {...f.options, executor: stubExecutor()});
  const bundle = await readBundle(result.runPath), manifest = JSON.parse(bundle.manifest), metadata = JSON.parse(bundle.metadata), audit = JSON.parse(bundle.audit);
  assert.equal(manifest.profile, 'carborough'); assert.equal(manifest.site, 'carborough'); assert.equal(metadata.site, audit.site);
  assert.equal(result.summary.site, 'Carborough Downs');
  assert.match(result.summary.report_path, /Carborough_Downs_Borehole_Audit/);
  const master = manifest.inputs.find(input => input.role === 'master');
  assert.match(master.copy_path, /\.xls$/); assert.match(master.analysis_input_path, /\.audit\.xlsx$/);
  assert.equal(master.analysis_input_path, audit.inputs.master.path); assert.equal(master.analysis_input_sha256, audit.inputs.master.sha256);
  assert.equal(master.analysis_input_path, metadata.masterLocalConversion.auditCopy); assert.equal(master.analysis_input_sha256, metadata.masterLocalConversion.auditCopyHash);
  assert.equal(master.copy_sha256, await sha256(master.path)); assert.notEqual(master.copy_sha256, master.analysis_input_sha256);
});

test('changed converted master or wrong-site engine output refuses completion', async t => {
  const f = await fixture(t, 'carborough');
  const executor = stubExecutor(async (_, args) => { if (args[0]?.endsWith('verify_audit_report.mjs')) await fs.appendFile(path.join(f.options.workRoot, f.options.runId, 'source-copies', 'Master Borehole Spreadsheet.audit.xlsx'), 'modified'); });
  await assert.rejects(runAudit(f.config, () => {}, {...f.options, executor}), /converted master workbook changed/);
  const other = await fixture(t);
  const wrongSite = stubExecutor(async (_, args) => { if (args[0]?.endsWith('audit_combined.mjs')) {const file=args[args.indexOf('--out')+1],audit=JSON.parse(await fs.readFile(file,'utf8'));audit.site='carborough';await fs.writeFile(file,JSON.stringify(audit));} });
  await assert.rejects(runAudit(other.config, () => {}, {...other.options, executor: wrongSite}), /wrong site/);
});

test('unknown profiles never silently fall back to Ironbark', async t => {
  const f = await fixture(t);
  await assert.rejects(runAudit({...f.config, profile: 'carborough-typo'}, () => {}, f.options), /Choose Ironbark or Carborough/);
});

test('transient network reads retry from byte zero and timeouts remain bounded', async () => {
  let attempts = 0;
  const actual = await sha256('network-fixture', {retryDelayMs: 0, createStream: () => {
    attempts++;
    if (attempts === 1) return new Readable({read(){this.push('partial');const error=new Error('Share interrupted');error.code='UNKNOWN';this.destroy(error);}});
    return Readable.from(['complete source']);
  }});
  assert.equal(attempts,2);assert.equal(actual,crypto.createHash('sha256').update('complete source').digest('hex').toUpperCase());
  await assert.rejects(sha256('stalled-fixture',{attempts:1,timeoutMs:10,createStream:()=>new Readable({read(){}})}), /stalled-fixture: Source read timed out/);
});
