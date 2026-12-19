import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import vm from 'node:vm';
import ts from 'typescript';
import {Prisma} from '@prisma/client';

const filename=fileURLToPath(new URL('../../scripts/inspect-database-security-profile.mjs',import.meta.url));
const source=readFileSync(filename,'utf8');

// Execute the real CLI function in memory with import-only mocks. No production
// exports/seams, real process environment, filesystem writes or DB connections.
function harness({args=['--out','mock-evidence.json'],invalidTarget=false,runtimeFailure=false}={}){
 const events=[],queries=[],writes=[],clients=[];
 const execute=async(parts)=>{const sql=parts.join('');assert.match(sql,/^SET (?:TRANSACTION READ ONLY|LOCAL statement_timeout=)/);events.push('set:'+sql);return 0;};
 const ownerTx={
  $executeRaw:execute,
  async $queryRaw(parts,...values){const sql=parts.join('?');queries.push({client:'catalog',sql,values});
   if(sql.includes('AS read_only'))return[{role:'mock_catalog',read_only:'on'}];
   if(sql.includes('AS table_name')&&sql.includes('relrowsecurity'))return[{table_name:'users',owner:'mock_owner',rls:true,force_rls:false}];
   return[];
  },
 };
 class MockPrismaClient{
  constructor(options){this.index=clients.length;this.options=options;this.disconnected=false;clients.push(this);}
  async $transaction(run,options){events.push('transaction:'+this.index);assert.ok(options.timeout>0);
   if(this.index===0){assert.equal(options.isolationLevel,'RepeatableRead');return run(ownerTx);}
   return run({$executeRaw:execute,async $queryRaw(parts,...values){
    const sql=parts.join('?');queries.push({client:'runtime',sql,values});
    assert.match(sql,/owns_application_tables/);assert.match(sql,/pg_has_role\(current_user,c\.relowner,'USAGE'\)/);
    assert.deepEqual(Array.from(values[0].values),Array.from(mod.exports.APPLICATION_TABLES));
    if(runtimeFailure)throw Error('Mock runtime probe unavailable');
    return[{rolname:'mock_runtime',rolsuper:false,rolbypassrls:false,rolcreaterole:false,rolcreatedb:false,owns_application_tables:false}];
   }});
  }
  async $disconnect(){this.disconnected=true;events.push('disconnect:'+this.index);}
 }
 const mocks={
  '@prisma/client':{PrismaClient:MockPrismaClient,Prisma},
  'node:fs':{writeFileSync:(path,data)=>writes.push({path,data:JSON.parse(data)})},
  'node:path':{resolve},'node:url':{fileURLToPath},
  '../prisma/deployment-safety.mjs':{resolveDeploymentTarget:()=>{events.push('target-guard');if(invalidTarget)throw Object.assign(Error('Mock target rejected'),{code:'TARGET_MISMATCH'});return{connectionString:'mock-catalog-only'};},safeFailureMessage:()=> 'sanitized'},
  '../prisma/qr-deployment-safety.mjs':{loadQrMigrationPlan:()=>{throw Object.assign(Error('Stage10 unsupported by legacy QR CLI'),{code:'QR_STAGE_UNSUPPORTED'});},inspectQrHistory:()=>{throw Error('Unexpected history call');}},
  '../prisma/qr-catalog.mjs':{readQrCatalog:async()=>({tables:[]}),fingerprintQrCatalog:()=>({mockFingerprint:true})},
 };
 const compiled=ts.transpileModule(source+'\nexport { main as runInspectionForTest };\n',{
  compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS},
  transformers:{before:[context=>root=>{
   const visit=node=>ts.isPropertyAccessExpression(node)&&node.name.text==='url'&&ts.isMetaProperty(node.expression)
    ?context.factory.createStringLiteral(pathToFileURL(filename).href):ts.visitEachChild(node,visit,context);
   return ts.visitNode(root,visit);
  }]},
 }).outputText;
 const mod={exports:{}};
 const wrapper=vm.runInNewContext('(function(exports,require,module,__filename,__dirname){'+compiled+'\n})',{
  process:{argv:['node','mock-runner.mjs',...args],env:{DATABASE_URL:'mock-runtime-only'},cwd:()=>resolve('.')},
  console:{log:()=>events.push('log'),error:()=>events.push('error')},
 },{filename});
 wrapper(mod.exports,name=>{assert.ok(Object.hasOwn(mocks,name),'Unexpected import: '+name);return mocks[name];},mod,filename,dirname(filename));
 return{...mod.exports,events,queries,writes,clients,ownerTx};
}

test('CLI ownership probe uses its 18-table constant and completes both read-only connections',async()=>{
 const h=harness();await h.runInspectionForTest();
 assert.equal(h.clients.length,2);assert.ok(h.clients.every(c=>c.disconnected));
 assert.equal(h.writes.length,1);const output=h.writes[0].data;
 assert.equal(output.writesPerformed,false);assert.equal(output.runtime.owns_application_tables,false);
 assert.equal(output.preflight.pass,false);assert.equal(output.preflight.code,'QR_STAGE_UNSUPPORTED');
 assert.equal(h.APPLICATION_TABLES.length,18);assert.ok(!h.APPLICATION_TABLES.includes('notifications'));
 const runtime=h.queries.find(q=>q.client==='runtime');assert.equal(runtime.values[0].values.length,18);
 assert.equal(h.events.filter(e=>e==='set:SET TRANSACTION READ ONLY').length,2);
});

test('Parameterized profile helper still binds Notification table/sequence without mutating CLI baseline',async()=>{
 const h=harness(),tables=[...h.APPLICATION_TABLES,'notifications'];
 const profile=await h.readSecurityProfile(h.ownerTx,tables);
 assert.equal(profile.session.read_only,'on');assert.equal(h.clients.length,0);assert.equal(h.writes.length,0);
 const params=h.queries.flatMap(q=>q.values.flatMap(v=>v?.values??[]));
 assert.ok(params.includes('notifications'));assert.ok(params.includes('notifications_id_seq'));
 assert.equal(h.APPLICATION_TABLES.length,18);assert.ok(!h.APPLICATION_TABLES.includes('notifications'));
 assert.ok(h.queries.filter(q=>q.sql.includes('pg_class')||q.sql.includes('pg_policies')).every(q=>!q.sql.includes("'notifications'")));
});

test('CLI argument and target guards still reject before client construction',async()=>{
 for(const args of [[],['--apply'],['--out'],['--out','x','--apply']]){const h=harness({args});await assert.rejects(h.runInspectionForTest(),/Use --out/);assert.equal(h.clients.length,0);assert.equal(h.writes.length,0);}
 const h=harness({invalidTarget:true});await assert.rejects(h.runInspectionForTest(),{code:'TARGET_MISMATCH'});assert.equal(h.clients.length,0);assert.equal(h.writes.length,0);
});

test('Runtime ownership probe error propagates, disconnects both clients and produces no false evidence',async()=>{
 const h=harness({runtimeFailure:true});await assert.rejects(h.runInspectionForTest(),/Mock runtime probe unavailable/);
 assert.equal(h.clients.length,2);assert.ok(h.clients.every(c=>c.disconnected));assert.equal(h.writes.length,0);
});
