import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {runAudit, readBundle, loadHistory} from './runner.mjs';
import {getProfile} from './profiles.mjs';

const ORIGINS = new Set(['https://www.drillops.com.au', 'https://drillops.com.au']);
const ROUTES = new Map([['/status', 'GET'], ['/run', 'POST'], ['/bundle', 'GET'], ['/sync-result', 'POST']]);
export async function startBridge(config, options = {}) {
  const profile = getProfile(config.profile);
  const secret = crypto.randomBytes(32).toString('hex'), secretBytes = Buffer.from(secret);
  const created = Date.now(); let lastActive = created, port;
  let currentRun = null, state = {state: 'idle', run_id: '', profile: profile.key, site: profile.name, site_name: profile.name, progress: 0, message: `Ready. ${profile.name} ${profile.tails ? 'collar, gas and coal seam point' : 'collar and gas'} checks.`, summary: null, sync: {ok: false, message: 'Not synced'}, history: await (options.historyLoader || loadHistory)()};
  const reply = (res, code, value, origin) => {
    const headers = {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Vary': 'Origin'};
    if (origin && ORIGINS.has(origin)) headers['Access-Control-Allow-Origin'] = origin;
    res.writeHead(code, headers); res.end(JSON.stringify(value));
  };
  const server = http.createServer(async (req, res) => {
    const origin = req.headers.origin;
    try {
      if (req.headers.host !== `127.0.0.1:${port}`) return reply(res, 403, {error: 'Host rejected'}, origin);
      if (origin && !ORIGINS.has(origin)) return reply(res, 403, {error: 'Origin rejected'});
      if (!ROUTES.has(req.url)) return reply(res, 404, {error: 'Route not found'}, origin);
      if (req.method === 'OPTIONS') {
        const requestedMethod = req.headers['access-control-request-method'];
        const requestedHeaders = String(req.headers['access-control-request-headers'] || '').toLowerCase().split(',').map(x => x.trim()).filter(Boolean);
        if (!origin || requestedMethod !== ROUTES.get(req.url) || requestedHeaders.some(h => !['authorization', 'content-type'].includes(h))) return reply(res, 403, {error: 'Preflight rejected'}, origin);
        res.writeHead(204, {'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': requestedMethod, 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Private-Network': 'true', 'Access-Control-Max-Age': '600', 'Vary': 'Origin', 'Cache-Control': 'no-store'}); return res.end();
      }
      if (req.method !== ROUTES.get(req.url)) return reply(res, 405, {error: 'Method not allowed'}, origin);
      const authorization = String(req.headers.authorization || '');
      if (!/^Bearer [a-f0-9]{64}$/.test(authorization)) return reply(res, 401, {error: 'Session key required'}, origin);
      const bearer = Buffer.from(authorization.slice(7));
      if (bearer.length !== secretBytes.length || !crypto.timingSafeEqual(bearer, secretBytes)) return reply(res, 401, {error: 'Session key required'}, origin);
      if (Date.now() - lastActive > (options.idleTimeoutMs || 15 * 60 * 1000) || Date.now() - created > (options.sessionTimeoutMs || 8 * 60 * 60 * 1000)) return reply(res, 410, {error: 'Session expired. Reopen the checker.'}, origin);
      lastActive = Date.now();
      let body = {};
      if (req.method === 'POST') {
        if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) return reply(res, 415, {error: 'JSON required'}, origin);
        let size = 0, chunks = [];
        for await (const chunk of req) { size += chunk.length; if (size > 2048) { reply(res, 413, {error: 'Request too large'}, origin); req.resume(); return; } chunks.push(chunk); }
        try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return reply(res, 400, {error: 'Invalid JSON'}, origin); }
        if (!body || typeof body !== 'object' || Array.isArray(body)) return reply(res, 400, {error: 'Object required'}, origin);
      }
      if (req.url === '/status') return reply(res, 200, state, origin);
      if (req.url === '/run') {
        if (Object.keys(body).length) return reply(res, 400, {error: 'Run settings can only be changed in the desktop checker'}, origin);
        if (state.state === 'running') return reply(res, 409, {error: 'An audit is already running'}, origin);
        currentRun = null;
        state = {...state, state: 'running', run_id: '', progress: 0, message: 'Starting audit', summary: null, sync: {ok: false, message: 'Waiting for audit'}};
        reply(res, 202, {started: true}, origin);
        (options.runner || runAudit)(config, update => { state = {...state, ...update}; }).then(async result => {
          currentRun = result;
          state = {...state, state: 'complete', progress: 100, run_id: result.runId, message: result.message, summary: result.summary, history: await (options.historyLoader || loadHistory)()};
        }).catch(error => { state = {...state, state: 'failed', progress: 0, message: error.message, run_id: error.runId || state.run_id, sync: {ok: false, message: 'Audit failed; no data synced'}}; });
        return;
      }
      if (req.url === '/bundle') {
        if (state.state !== 'complete' || !currentRun) return reply(res, 409, {error: 'No completed audit is ready'}, origin);
        try { return reply(res, 200, await (options.bundleReader || readBundle)(currentRun.runPath), origin); }
        catch (error) { return reply(res, 409, {error: error.message}, origin); }
      }
      if (Object.keys(body).some(k => !['ok', 'message', 'run_id'].includes(k)) || typeof body.ok !== 'boolean' || typeof body.message !== 'string' || body.message.length > 1000 || (Object.hasOwn(body, 'run_id') && (typeof body.run_id !== 'string' || !/^[A-Za-z0-9_-]{5,80}$/.test(body.run_id)))) return reply(res, 400, {error: 'Invalid sync result'}, origin);
      if (state.state !== 'complete') return reply(res, 409, {error: 'Audit is not complete'}, origin);
      if (Object.hasOwn(body, 'run_id') && body.run_id !== state.run_id) return reply(res, 409, {error: 'Sync result belongs to a different audit run'}, origin);
      state.sync = {ok: body.ok, message: body.message, run_id: state.run_id};
      return reply(res, 200, {saved: true}, origin);
    } catch { if (!res.headersSent) reply(res, 500, {error: 'Local checker request failed'}, origin); else res.end(); }
  });
  server.requestTimeout = 10000; server.headersTimeout = 5000; server.keepAliveTimeout = 2000;
  server.maxHeadersCount = 30;
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  port = server.address().port;
  return {server, port, key: secret};
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 4 || process.argv[2] !== '--config') throw new Error('Usage: bridge.mjs --config settings.json');
    const raw = await fs.readFile(process.argv[3], 'utf8');
    if (raw.length > 16384) throw new Error('Settings file too large.');
    const config = JSON.parse(raw.replace(/^\uFEFF/, ''));
    const {port, key} = await startBridge({profile: config.profile, sourceRoot: config.sourceRoot, outputRoot: config.outputRoot, autoCadPath: config.autoCadPath});
    process.stdout.write(JSON.stringify({port, key}) + '\n');
  } catch (error) { process.stderr.write(error.message + '\n'); process.exitCode = 1; }
}
