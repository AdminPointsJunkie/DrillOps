import fs from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawn, execFile} from 'node:child_process';
import {fileURLToPath} from 'node:url';

export const APP_DIR = path.dirname(fileURLToPath(import.meta.url));
export const SOURCES = Object.freeze({
  master: '12. Exploration/IB Master Borehole Spreadsheet.xlsx',
  survey: '12. Exploration/2. Survey Request/IB- Survey Requests.xlsx',
  gasRegister: '12. Exploration/Ironbark Gas Compliance Register.xlsx',
  baseDwg: '9. Drawing Register/1. Drawings/IB6000 OVERLAYS/IB6006 Ironbark No1 Borehole Base Map.dwg',
  gasDwg: '9. Drawing Register/1. Drawings/IB6000 OVERLAYS/IB6007 Ironbark No1 Gas Compliance Results.dwg'
});
export const DEFAULT_ROOT = 'H:\\7. Tech Services';
export const UNC_ROOT = '\\\\IB-FILE-01\\Ironbark_No1\\7. Tech Services';
export const VERSION = '1.0.0';
const engineNames = ['audit_combined.mjs', 'build_combined_audit_report.mjs', 'portable-workbook.mjs', 'verify_audit_report.mjs'];
export const localDataRoot = () => path.join(process.env.LOCALAPPDATA || path.join(process.env.USERPROFILE || APP_DIR, 'AppData', 'Local'), 'DrillOps', 'CAD QAQC');
export async function sha256(file) {
  const digest = crypto.createHash('sha256');
  for await (const chunk of createReadStream(file)) digest.update(chunk);
  return digest.digest('hex').toUpperCase();
}
async function writeJson(file, value) { await fs.writeFile(file, JSON.stringify(value, null, 2), 'utf8'); }
function safePath(value, label) {
  if (typeof value !== 'string' || !value.trim() || /[\r\n\x00"]/.test(value) || !path.isAbsolute(value)) throw new Error(`${label} must be an absolute path without quotes or line breaks.`);
  return path.resolve(value);
}
async function exists(file) { try { await fs.access(file); return true; } catch { return false; } }
export async function resolveSourceRoot(value) {
  let root = safePath(value || DEFAULT_ROOT, 'Source folder');
  if (!await exists(root) && root.toLowerCase() === path.resolve(DEFAULT_ROOT).toLowerCase() && await exists(UNC_ROOT)) root = UNC_ROOT;
  if (!await exists(root)) throw new Error(`Source folder is unavailable: ${root}. Connect to the company network or choose its current location.`);
  return root;
}
export function execute(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {cwd: options.cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], shell: false});
    let log = '', timedOut = false, settled = false;
    const capture = chunk => { log = (log + chunk.toString('utf8').replaceAll('\0', '')).slice(-2 * 1024 * 1024); };
    child.stdout.on('data', capture); child.stderr.on('data', capture);
    const timer = setTimeout(() => {
      timedOut = true;
      if (process.platform === 'win32' && child.pid) execFile('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], {windowsHide: true}, () => {});
      else child.kill('SIGKILL');
    }, options.timeoutMs || 180000);
    child.on('error', async error => { clearTimeout(timer); if (settled) return; settled = true; reject(new Error(`Unable to start ${path.basename(command)}: ${error.message}`)); });
    child.on('close', async code => {
      clearTimeout(timer); if (settled) return; settled = true;
      try {
        if (options.logPath) await fs.writeFile(options.logPath, log, 'utf8');
        if (timedOut) throw new Error(`${options.label || path.basename(command)} exceeded its time limit. See the run log.`);
        if (code !== 0) throw new Error(`${options.label || path.basename(command)} failed (exit ${code}). See the run log.`);
        resolve({code, log});
      } catch (error) { reject(error); }
    });
  });
}
export function summarize(audit) {
  const findings = [];
  const section = (rows, label) => {
    const result = {total: rows.length, passed: 0, exceptions: 0, review: 0};
    for (const row of rows) {
      const relevant = (row.issues || []).filter(i => ['Critical', 'High', 'Medium'].includes(i.severity));
      const state = row.status === 'FAIL' ? 'exceptions' : relevant.length ? 'review' : 'passed';
      result[state]++;
      if (state !== 'passed') findings.push({hole: row.bore, check: label, status: state === 'review' ? 'Review' : 'Exception', detail: relevant.map(i => i.issue).join(' • ') || 'Check the audit workbook.'});
    }
    return result;
  };
  return {collar: section(audit.collar.rows, 'Collar'), gas: section(audit.gas.rows, 'Gas'), findings};
}
export async function loadHistory(root = path.join(localDataRoot(), 'runs')) {
  if (!await exists(root)) return [];
  const dirs = (await fs.readdir(root, {withFileTypes: true})).filter(i => i.isDirectory()).map(i => i.name).sort().reverse();
  const history = [];
  for (const name of dirs.slice(0, 50)) {
    try { const entry = JSON.parse(await fs.readFile(path.join(root, name, 'summary.json'), 'utf8')); history.push(entry); } catch { /* Incomplete runs are not presented as completed history. */ }
    if (history.length === 20) break;
  }
  return history;
}
export async function runAudit(config, notify = () => {}, options = {}) {
  const runId = options.runId || new Date().toISOString().replace(/[-:TZ.]/g, '') + '_' + crypto.randomBytes(4).toString('hex');
  if (!/^[A-Za-z0-9_-]{5,80}$/.test(runId)) throw new Error('Invalid run ID.');
  const workRoot = options.workRoot || path.join(localDataRoot(), 'runs');
  const runPath = path.join(workRoot, runId), copies = path.join(runPath, 'source-copies');
  const run = options.executor || execute;
  await fs.mkdir(workRoot, {recursive: true});
  await fs.mkdir(runPath); await fs.mkdir(copies);
  const update = (progress, message) => notify({state: 'running', run_id: runId, progress, message});
  try {
    const engine = path.join(APP_DIR, 'engine');
    const engineFiles = [];
    for (const name of engineNames) engineFiles.push({name: `engine/${name}`, sha256: await sha256(path.join(engine, name))});
    engineFiles.push({name: 'runner.mjs', sha256: await sha256(fileURLToPath(import.meta.url))});
    update(2, 'Checking five Ironbark source files');
    const root = await resolveSourceRoot(config.sourceRoot);
    const autoCad = safePath(config.autoCadPath, 'AutoCAD Core Console');
    if (path.basename(autoCad).toLowerCase() !== 'accoreconsole.exe' || !await exists(autoCad)) throw new Error('Choose the installed AutoCAD Core Console accoreconsole.exe. A licensed AutoCAD installation is required.');
    const outputRoot = safePath(config.outputRoot || path.join(localDataRoot(), 'exports'), 'Output folder');
    const sourceRecords = [], local = {};
    for (const [role, relative] of Object.entries(SOURCES)) {
      const source = path.join(root, relative), copy = path.join(copies, path.basename(relative));
      const before = await fs.stat(source);
      if (!before.isFile()) throw new Error(`Source is not a file: ${source}`);
      const sourceHash = await sha256(source);
      await fs.copyFile(source, copy);
      const copyHash = await sha256(copy), after = await fs.stat(source);
      if (sourceHash !== copyHash || before.size !== after.size || before.mtimeMs !== after.mtimeMs || sourceHash !== await sha256(source)) throw new Error(`Source changed while it was copied: ${source}. Run the audit again when the workbook/drawing has finished saving.`);
      sourceRecords.push({Role: role, Source: source, Copy: copy, SourceLength: before.size, SourceLastWriteTimeUtc: before.mtime.toISOString(), SourceHashBefore: sourceHash, CopyHash: copyHash, HashVerified: true});
      local[role] = copy;
    }
    await writeJson(path.join(runPath, 'input-snapshot.json'), {runId, sources: sourceRecords});
    update(15, 'Verified local copies; exporting collar drawing');
    for (const [index, role] of ['baseDwg', 'gasDwg'].entries()) {
      const dxf = local[role].replace(/\.dwg$/i, '.dxf'), script = path.join(runPath, `${role}-export.scr`);
      // Core Console asks "Really want to discard all changes?"; Yes preserves the copied DWG bytes.
      const commands = ['FILEDIA', '0', '_.DXFOUT', `"${dxf.replaceAll('\\', '/')}"`, '16', '_.QUIT', '_Y', ''];
      await fs.writeFile(script, commands.join('\r\n'), 'utf8');
      await run(autoCad, ['/i', local[role], '/s', script, '/l', 'en-US'], {cwd: copies, timeoutMs: 300000, logPath: path.join(runPath, `${role}-export.log`), label: `${role === 'baseDwg' ? 'Collar' : 'Gas'} CAD export`});
      if (!await exists(dxf) || (await fs.stat(dxf)).size < 20) throw new Error('AutoCAD did not produce a usable DXF. Check the export log and AutoCAD licence.');
      local[role === 'baseDwg' ? 'baseDxf' : 'gasDxf'] = dxf;
      update(index ? 52 : 32, index ? 'Comparing collars and gas results' : 'Exporting gas-results drawing');
    }
    const auditPath = path.join(runPath, 'combined-audit.json'), reportPath = path.join(runPath, `Ironbark_Borehole_Audit_${runId}.xlsx`);
    const metadataPath = path.join(runPath, 'run-metadata.json'), verificationPath = path.join(runPath, 'verification.json');
    const node = path.join(APP_DIR, 'runtime', 'node.exe');
    await run(node, [path.join(engine, 'audit_combined.mjs'), '--master', local.master, '--survey', local.survey, '--gas-register', local.gasRegister, '--base-dxf', local.baseDxf, '--gas-dxf', local.gasDxf, '--out', auditPath], {cwd: runPath, timeoutMs: 180000, logPath: path.join(runPath, 'analysis.log'), label: 'Collar and gas analysis'});
    const audit = JSON.parse(await fs.readFile(auditPath, 'utf8'));
    if (!Array.isArray(audit.collar?.rows) || !Array.isArray(audit.gas?.rows)) throw new Error('The audit engine returned an invalid report.');
    for (const role of ['master', 'survey', 'gasRegister', 'baseDxf', 'gasDxf']) {
      if (audit.inputs?.[role]?.path !== local[role] || audit.inputs[role].sha256 !== await sha256(local[role])) throw new Error(`Audit input binding failed for ${role}.`);
    }
    update(68, 'Building the DrillOps audit workbook');
    const sourceByRole = Object.fromEntries(sourceRecords.map(s => [s.Role, s.Source]));
    await run(node, [path.join(engine, 'build_combined_audit_report.mjs'), '--input', auditPath, '--output', reportPath, '--preview-dir', path.join(runPath, 'previews'), '--master-source', sourceByRole.master, '--survey-source', sourceByRole.survey, '--gas-register-source', sourceByRole.gasRegister, '--base-source', sourceByRole.baseDwg, '--base-source-state', 'Original drawing verified unchanged; audit uses the local DXF snapshot.', '--gas-source', sourceByRole.gasDwg, '--gas-source-state', 'Original drawing verified unchanged; audit uses the local DXF snapshot.'], {cwd: runPath, timeoutMs: 180000, logPath: path.join(runPath, 'report.log'), label: 'Report creation'});
    update(83, 'Reopening the workbook and verifying every cell');
    await run(node, [path.join(engine, 'verify_audit_report.mjs'), reportPath, path.join(runPath, 'verified-previews'), verificationPath], {cwd: runPath, timeoutMs: 180000, logPath: path.join(runPath, 'verification.log'), label: 'Workbook verification'});
    const verification = JSON.parse(await fs.readFile(verificationPath, 'utf8'));
    if (verification.allCellsVerified !== true || verification.tablesAndMergesVerified !== true || verification.formulaErrors?.length !== 0 || verification.workbook !== reportPath) throw new Error('Workbook verification did not pass.');
    update(92, 'Rechecking source files and binding the evidence');
    for (const source of sourceRecords) {
      const stat = await fs.stat(source.Source);
      if (await sha256(source.Source) !== source.CopyHash || stat.size !== source.SourceLength || stat.mtime.toISOString() !== source.SourceLastWriteTimeUtc) throw new Error(`Source changed during the audit: ${source.Source}. Results have not been marked complete; run again.`);
      if (await sha256(source.Copy) !== source.CopyHash) throw new Error(`The audit input copy changed during processing: ${source.Copy}. Results have not been marked complete.`);
    }
    for (const file of engineFiles) if (await sha256(path.join(APP_DIR, file.name)) !== file.sha256) throw new Error('The audit engine changed during this run. Run again with the completed checker package.');
    const generatedAt = new Date().toISOString();
    const metadata = {runId, generatedAt, allAnalysisUsedLocalCopies: true, sourceFilesUnchanged: true, scope: 'Ironbark collar and gas drawings', xrefPolicy: 'Original filenames are copied together. Absolute drawing references may still be resolved by AutoCAD; the checker reads standalone DXF entities and the separately copied base map, not Xref INSERT geometry.', sources: sourceRecords, collar: {finalPickupBores: audit.collar.rowCount, passed: audit.collar.passed, failed: audit.collar.failed}, gas: {registerBores: audit.gas.rowCount, passed: audit.gas.passed, failed: audit.gas.failed}, report: reportPath, verification: verificationPath};
    await writeJson(metadataPath, metadata);
    const inputs = [];
    for (const source of sourceRecords) {
      const item = {role: source.Role, path: source.Source, sha256: source.CopyHash, copy_path: source.Copy, copy_sha256: source.CopyHash};
      if (source.Role.endsWith('Dwg')) { item.dxf_path = local[source.Role === 'baseDwg' ? 'baseDxf' : 'gasDxf']; item.dxf_sha256 = await sha256(item.dxf_path); }
      inputs.push(item);
    }
    const manifest = {format: 'drillops-cad-audit/v1', run_id: runId, generated_at: generatedAt, completed: true, files: {audit: {name: 'combined-audit.json', sha256: await sha256(auditPath)}, metadata: {name: 'run-metadata.json', sha256: await sha256(metadataPath)}, verification: {name: 'verification.json', sha256: await sha256(verificationPath)}}, inputs, engine: {version: VERSION, files: engineFiles}};
    await writeJson(path.join(runPath, 'manifest.json'), manifest);
    const summary = {...summarize(audit), report_path: reportPath, run_path: runPath, generated_at: generatedAt};
    const history = {run_id: runId, generated_at: generatedAt, report_path: reportPath, summary};
    await writeJson(path.join(runPath, 'summary.json'), history);
    let exportMessage = '';
    const exportPath = path.join(outputRoot, runId);
    if (path.resolve(exportPath).toLowerCase() !== path.resolve(runPath).toLowerCase()) {
      try { await fs.mkdir(outputRoot, {recursive: true}); await fs.cp(runPath, exportPath, {recursive: true, errorOnExist: true, force: false}); summary.export_path = exportPath; }
      catch (error) { exportMessage = ` Local audit is complete, but the extra output copy could not be written: ${error.message}`; }
    }
    return {runId, runPath, summary, message: `Audit complete. Collar and gas checks verified.${exportMessage}`};
  } catch (error) {
    await writeJson(path.join(runPath, 'failure.json'), {run_id: runId, failed_at: new Date().toISOString(), message: error.message}).catch(() => {});
    error.runId = runId; error.runPath = runPath; throw error;
  }
}
export async function readBundle(runPath) {
  const result = {};
  for (const [key, name] of Object.entries({audit: 'combined-audit.json', metadata: 'run-metadata.json', verification: 'verification.json', manifest: 'manifest.json'})) result[key] = await fs.readFile(path.join(runPath, name), 'utf8');
  const manifest = JSON.parse(result.manifest);
  for (const key of ['audit', 'metadata', 'verification']) {
    const digest = crypto.createHash('sha256').update(result[key], 'utf8').digest('hex').toUpperCase();
    if (digest !== manifest.files[key].sha256) throw new Error('The completed evidence has changed. Run the audit again.');
  }
  result.fingerprints = {};
  for (const input of manifest.inputs) {
    result.fingerprints[input.role] = await sha256(input.path);
    if (result.fingerprints[input.role] !== input.sha256) throw new Error('A source file has changed since this audit. Run the audit again before syncing.');
  }
  return result;
}
