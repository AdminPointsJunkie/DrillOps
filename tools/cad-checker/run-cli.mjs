import fs from 'node:fs/promises';
import {runAudit} from './runner.mjs';
try {
  if (process.argv.length !== 4 || process.argv[2] !== '--config') throw new Error('Usage: node run-cli.mjs --config settings.json');
  const config = JSON.parse((await fs.readFile(process.argv[3], 'utf8')).replace(/^\uFEFF/, ''));
  const result = await runAudit(config, progress => process.stdout.write(JSON.stringify(progress) + '\n'));
  process.stdout.write(JSON.stringify({state:'complete', run_id:result.runId, run_path:result.runPath, summary:result.summary, message:result.message}) + '\n');
} catch (error) {
  process.stderr.write(JSON.stringify({state:'failed',run_id:error.runId,run_path:error.runPath,message:error.message}) + '\n');process.exitCode=1;
}
