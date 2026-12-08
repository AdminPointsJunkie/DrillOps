import {PGlite} from '../fieldops-maps/node_modules/@electric-sql/pglite/dist/index.js';
import {readFileSync,readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';

// Exercise the production SQL with real PostgreSQL row security, not a mock
// which assumes a company predicate is sufficient authorization.
const backend=new URL('../backend/',import.meta.url);
const metadata=spawnSync('python',['-c',`import json
import borehole_reconciliation as r
from borehole_export_receipts import SCHEMA
print(json.dumps({k:getattr(r,k) for k in ['ACTIVE_IMPORTS','LATEST_IMPORTS','CELL_CHANGES','DISPATCH_ADDITIONS','DETAIL_ONLY_HEADERS','EXPORT_RECEIPTS']}|{'SCHEMA':SCHEMA}))`],{cwd:backend,encoding:'utf8'});
assert.equal(metadata.status,0,metadata.stderr);
const sql=JSON.parse(metadata.stdout);
const db=new PGlite();
const migrations=new URL('../backend/supabase/migrations/',import.meta.url);
async function migrate(suffix){const name=readdirSync(migrations).find(f=>f.endsWith(suffix));assert.ok(name,suffix);await db.exec(readFileSync(new URL(name,migrations),'utf8'));}
async function query(text,args){let i=0;return db.query(text.replaceAll('%s',()=>'$'+(++i)),args);}
const W='a7ecd88b-8ba9-4c5f-80c8-872fcc50f34f', OTHER='00000000-0000-4000-8000-000000000008';
const I='00000000-0000-4000-8000-000000000101', CD='00000000-0000-4000-8000-000000000102', FOREIGN='00000000-0000-4000-8000-000000000103';
try {
 await db.exec('CREATE ROLE anon; CREATE ROLE authenticated;');
 await db.exec(readFileSync(new URL('./fixtures/business-legacy-schema.sql',import.meta.url),'utf8'));
 await db.exec(`INSERT INTO clients(id,name) VALUES(1,'Argo NR'),(8,'Apple Review Demo');
 INSERT INTO projects(id,name,year,program,client_id) VALUES(3,'Carborough Downs','2026','Exploration',1),(4,'Ironbark','2026','Exploration',1),(6,'Demo','2026','App Store Review',8),(8,'Ironbark','2026','Gas Riser',1);`);
 await migrate('_business_workspace_scope.sql');
 await db.exec(readFileSync(new URL('./fixtures/business-legacy-keys.sql',import.meta.url),'utf8'));
 await migrate('_business_workspace_keys.sql');await migrate('_business_workspace_keys_finalize.sql');
 await migrate('_eos_earthworks_reports.sql');
 await migrate('_borehole_library.sql');await migrate('_historical_borehole_site_archive.sql');
 await migrate('_borehole_library_cell_corrections.sql');await migrate('_borehole_export_receipts.sql');
 const migration=readFileSync(new URL('20261208000455_borehole_export_receipts.sql',migrations),'utf8');
 assert.ok(migration.replaceAll('\r','').includes(sql.SCHEMA.trim().replaceAll('\r','')),'startup and migration schema agree');
 const projects=(await db.query('SELECT id,workspace_id,name FROM business_projects')).rows;
 const project=projects.find(p=>p.workspace_id===W&&p.name==='Exploration').id;
 const gas=projects.find(p=>p.workspace_id===W&&p.name==='Gas Riser').id;
 const foreign=projects.find(p=>p.workspace_id===OTHER).id;
 for(const [iid,workspace,owner,site] of [[I,W,project,'Ironbark No.1'],[CD,W,gas,'Carborough Downs'],[FOREIGN,OTHER,foreign,'Ironbark No.1']]){
  await db.query(`INSERT INTO borehole_library_imports(id,workspace_id,business_project_id,filename,sha256,status,active,site_name,summary)
   VALUES($1,$2,$3,'fixture.xlsx',$4,'published',true,$5,$6)`,[iid,workspace,owner,'a'.repeat(64),site,JSON.stringify({columns:{'Sample Dispatch':['SampleNo']},counts:{'Sample Dispatch':1},original_counts:{'Sample Dispatch':0},gas_sample_additions:1})]);
  await db.query(`INSERT INTO borehole_library_headers(import_id,workspace_id,business_project_id,source_project,borehole,version,source_row,fields)
   VALUES($1,$2,$3,'IRONBARK','IB458C','2',2,'{"Easting":100}')`,[iid,workspace,owner]);
  await db.query(`INSERT INTO borehole_library_records(import_id,workspace_id,business_project_id,source_project,borehole,version,sheet,source_row,fields)
   VALUES($1,$2,$3,'IRONBARK','IB458C','2','Sample Dispatch',99,'{"SampleNo":"S1"}')`,[iid,workspace,owner]);
  await db.query(`INSERT INTO borehole_library_cells(import_id,workspace_id,business_project_id,sheet,source_row,column_name,value)
   VALUES($1,$2,$3,'Borehole Header',2,'Easting','101')`,[iid,workspace,owner]);
  await db.query(`INSERT INTO borehole_library_headers(import_id,workspace_id,business_project_id,source_project,borehole,version,source_row,fields)
   VALUES($1,$2,$3,'IRONBARK','IB458C','3',0,'{}')`,[iid,workspace,owner]);
  await db.query(`INSERT INTO borehole_library_records(import_id,workspace_id,business_project_id,source_project,borehole,version,sheet,source_row,fields)
   VALUES($1,$2,$3,'IRONBARK','IB458C','3','Drilling',3,'{"FromDepth":0,"ToDepth":20}')`,[iid,workspace,owner]);
 }
 await db.exec(`SET ROLE drillops_business; SELECT set_config('app.workspace_id','${W}',false),set_config('app.workspace_admin','false',false),
 set_config('app.read_projects','${project}',false),set_config('app.write_projects','',false),set_config('app.read_campaigns','',false),
 set_config('app.write_campaigns','',false),set_config('app.business_project_id','',false),set_config('app.campaign_id','',false);`);
 assert.deepEqual((await query(sql.ACTIVE_IMPORTS,[W,'',''])).rows.map(r=>r.id),[I]);
 assert.equal((await query(sql.ACTIVE_IMPORTS,[W,'Carborough Downs','Carborough Downs'])).rows.length,0,'hidden project cannot be exposed by site');
 assert.equal((await query(sql.ACTIVE_IMPORTS,[OTHER,'',''])).rows.length,0,'explicit foreign company cannot escape role scope');
 const changed=(await query(sql.CELL_CHANGES,[W,W,W,'',''])).rows;
 assert.equal(changed.length,1);assert.equal(changed[0].version,'2');assert.equal(changed[0].borehole,'IB458C');
 assert.equal(changed[0].imported_value,100);assert.equal(changed[0].current_value,101);
 assert.equal((await query(sql.DISPATCH_ADDITIONS,[W,'','',W,W])).rows.length,1);
 const missing=(await query(sql.DETAIL_ONLY_HEADERS,[W,'',''])).rows;
 assert.equal(missing.length,1);assert.equal(missing[0].version,'3');assert.equal(missing[0].borehole,'IB458C');
 assert.deepEqual((await query(sql.LATEST_IMPORTS,[W,'',''])).rows.map(r=>r.id),[I]);
 const receipt=`INSERT INTO borehole_library_export_receipts(id,import_id,workspace_id,business_project_id,site_name,import_sha256,workbook_sha256,snapshot_sha256,row_counts)
  VALUES($1,$2,$3,$4,$5,$6,$6,$6,'{"Sample Dispatch":1}')`;
 await db.query(receipt,['00000000-0000-4000-8000-000000000201',I,W,project,'Ironbark No.1','a'.repeat(64)]);
 assert.equal((await query(sql.EXPORT_RECEIPTS,[W,'',''])).rows.length,1,'viewer can see and prepare own accessible library receipt');
 await assert.rejects(db.query(receipt,['00000000-0000-4000-8000-000000000202',I,W,project,'Carborough Downs','a'.repeat(64)]),/row-level security/,'site spoof rejected');
 await assert.rejects(db.query(receipt,['00000000-0000-4000-8000-000000000203',CD,W,gas,'Carborough Downs','a'.repeat(64)]),/row-level security/,'hidden project receipt rejected');
 await assert.rejects(db.query(receipt,['00000000-0000-4000-8000-000000000204',FOREIGN,OTHER,foreign,'Ironbark No.1','a'.repeat(64)]),/row-level security/,'foreign company receipt rejected');
 await assert.rejects(db.exec("UPDATE borehole_library_export_receipts SET site_name='changed'"),/permission denied/);
 await assert.rejects(db.exec('DELETE FROM borehole_library_export_receipts'),/permission denied/);
 await db.exec("SELECT set_config('app.read_projects','',false)");
 assert.equal((await query(sql.EXPORT_RECEIPTS,[W,'',''])).rows.length,0,'revoked project grant also hides receipts');
 await db.exec('RESET ROLE; SET ROLE anon');
 await assert.rejects(db.exec('SELECT * FROM borehole_library_export_receipts'),/permission denied/);
 await db.exec('RESET ROLE; SET ROLE authenticated');
 await assert.rejects(db.exec('SELECT * FROM borehole_library_export_receipts'),/permission denied/);
 console.log('Reconciliation queries and export receipt company/project RLS passed.');
} catch(error) {console.error(error.message);process.exitCode=1;} finally {await db.close();}
