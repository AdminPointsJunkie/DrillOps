import fs from 'node:fs/promises';
import {correctionCommand} from './engine/collar-corrections.mjs';
let action;
try{
  const args=process.argv.slice(2);
  if(args.length!==4||args[0]!=='--config'||args[2]!=='--request')throw new Error('Usage: correction-cli.mjs --config SETTINGS.json --request REQUEST.json');
  const configText=await fs.readFile(args[1],'utf8'),requestText=await fs.readFile(args[3],'utf8');
  if(configText.length>16384||requestText.length>65536)throw new Error('Correction settings or request are too large.');
  const config=JSON.parse(configText.replace(/^\uFEFF/,'')),request=JSON.parse(requestText.replace(/^\uFEFF/,''));action=request.action;
  process.stdout.write(JSON.stringify(await correctionCommand(config,request))+'\n');
}catch(error){process.stdout.write(JSON.stringify({ok:false,action,code:error.code||'CORRECTION_FAILED',message:error.message,...(error.receipt_path?{receipt_path:error.receipt_path}:{})})+'\n');process.exitCode=1;}
