import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {runAudit, readBundle, summarize, sha256, SOURCES, execute} from '../runner.mjs';

async function fixture(t) {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'drillops-cad-test-'));
  t.after(async () => { await fs.rm(temp, {recursive: true, force: true}); });
  const sourceRoot = path.join(temp, 'sources');
  for (const [role, relative] of Object.entries(SOURCES)) { const p = path.join(sourceRoot, relative); await fs.mkdir(path.dirname(p), {recursive: true}); await fs.writeFile(p, `fixture original ${role}`); }
  const autoCadPath = path.join(temp, 'accoreconsole.exe'); await fs.writeFile(autoCadPath, 'stub executable');
  return {temp, config: {sourceRoot, autoCadPath, outputRoot: path.join(temp, 'exports')}, options: {workRoot: path.join(temp, 'runs'), runId: '20261204_fixture'}};
}
function stubExecutor(hook) {
  return async (command, args, options) => {
    const value = flag => args[args.indexOf(flag) + 1];
    if (command.endsWith('accoreconsole.exe')) {
      const script = await fs.readFile(value('/s'), 'utf8');
      const dxf = script.split('\r\n').find(s => s.startsWith('"')).slice(1, -1);
      await fs.writeFile(dxf, '0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n');
    } else if (args[0].endsWith('audit_combined.mjs')) {
      const inputs = {};
      for (const [role, flag] of Object.entries({master: '--master', survey: '--survey', gasRegister: '--gas-register', baseDxf: '--base-dxf', gasDxf: '--gas-dxf'})) inputs[role] = {path: value(flag), sha256: await sha256(value(flag))};
      const rows = [{bore: 'IB458', status: 'PASS', issues: []}, {bore: 'IB459', status: 'FAIL', issues: [{severity: 'High', issue: 'Coordinate mismatch'}]}, {bore: 'IB460', status: 'PASS', issues: [{severity: 'Medium', issue: 'Ambiguous match'}]}];
      await fs.writeFile(value('--out'), JSON.stringify({inputs, collar: {rowCount: 3, passed: 2, failed: 1, rows}, gas: {rowCount: 3, passed: 2, failed: 1, rows}}, null, 2));
    } else if (args[0].endsWith('build_combined_audit_report.mjs')) await fs.writeFile(value('--output'), 'verified report fixture');
    else if (args[0].endsWith('verify_audit_report.mjs')) await fs.writeFile(args[3], JSON.stringify({workbook: args[1], allCellsVerified: true, tablesAndMergesVerified: true, formulaErrors: []}));
    if (hook) await hook(command, args, options);
    return {code: 0};
  };
}
test('complete run binds unchanged originals, input copies, DXFs, engine and raw file bytes', async t => {
  const f = await fixture(t), progress = [];
  const result = await runAudit(f.config, update => progress.push(update), {...f.options, executor: stubExecutor()});
  assert.equal(progress.at(-1).progress, 92);
  assert.deepEqual(result.summary.collar, {total: 3, passed: 1, exceptions: 1, review: 1});
  const bundle = await readBundle(result.runPath), manifest = JSON.parse(bundle.manifest), metadata = JSON.parse(bundle.metadata);
  assert.equal(manifest.run_id, metadata.runId);
  assert.equal(manifest.generated_at, metadata.generatedAt);
  assert.equal(manifest.inputs.length, 5);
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
