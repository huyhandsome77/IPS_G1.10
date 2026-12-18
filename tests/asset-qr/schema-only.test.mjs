import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PrismaClient} from '@prisma/client';
import {createRequire} from 'node:module';
import {spawnSync} from 'node:child_process';
import {realpathSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {stageSprint4Baseline} from '../movement/sprint4-baseline.mjs';
import {isolatedQrUrls} from './fixture.mjs';
import {schemaOnlyRequested,assertSchemaOnlyCatalog,captureExistingQrState,assertExistingQrStateUnchanged} from '../../prisma/qr-schema-only.mjs';
import {qrProfileExpectations} from '../../prisma/qr-runtime-profile.mjs';
import {inspectQrHistory,loadQrMigrationPlan} from '../../prisma/qr-deployment-safety.mjs';
import {deployQr} from '../../prisma/migrate-qr.mjs';
const require=createRequire(import.meta.url);
test('Schema-only is an explicit narrow scope, incompatible with runtime profile cutover',()=>{
  assert.equal(schemaOnlyRequested({}),false);
  assert.equal(schemaOnlyRequested({ASSET_QR_MIGRATION_SCOPE:'schema-only'}),true);
  assert.throws(()=>schemaOnlyRequested({ASSET_QR_MIGRATION_SCOPE:'ignore'}),{code:'QR_SCOPE_UNKNOWN'});
  assert.throws(()=>schemaOnlyRequested({ASSET_QR_MIGRATION_SCOPE:'schema-only',ASSET_QR_SECURITY_PROFILE:'ips-qr-runtime/1.0.0'}),{code:'QR_SCOPE_CONFLICT'});
});
test('Post-deploy preservation rejects changes to old data, sequences or security',()=>{
  const state={security:{owner:'existing'},data:[{count:'11',sha256:'same'}],sequences:[{last_value:'93'}]};
  assert.doesNotThrow(()=>assertExistingQrStateUnchanged(state,structuredClone(state)));
  for(const key of Object.keys(state))assert.throws(()=>assertExistingQrStateUnchanged(state,{...state,[key]:[]}),{code:'QR_POSTDEPLOY_STATE_CHANGED'});
});
test('Schema-only guarded migration preserves old data/ACLs/policies/sequences, verifies #9 and rejects drift',{
  skip:!process.env.SPRINT5_TEST_DATABASE_URL&&'Requires explicit isolated PostgreSQL',timeout:180000
},async t=>{
  const urls=isolatedQrUrls(),root=realpathSync('.'),name='ips_qr_schema_'+Date.now();assert.match(name,/^ips_qr_schema_\d+$/);
  const clusterUrl=new URL(urls.admin);clusterUrl.pathname='/postgres';
  const targetUrl=new URL(urls.admin);targetUrl.pathname='/'+name;
  const cluster=new PrismaClient({datasourceUrl:clusterUrl.toString(),log:[]}),db=new PrismaClient({datasourceUrl:targetUrl.toString(),log:[]});
  const staged=stageSprint4Baseline(root),logs=[];
  const env={...process.env,ASSET_QR_SECURITY_PROFILE:'',ASSET_QR_MIGRATION_SCOPE:'schema-only',ASSET_QR_MIGRATION_APPROVAL:'approved-migration-9',
    DB_MIGRATION_TARGET:'development',DB_MIGRATION_ALLOWED_HOST:targetUrl.hostname,DB_MIGRATION_ALLOWED_PORT:targetUrl.port,
    DB_MIGRATION_ALLOWED_DB_NAME:name,DB_MIGRATION_ALLOWED_DB_USER:decodeURIComponent(targetUrl.username),DIRECT_URL:targetUrl.toString()};
  let created=false,before;
  try{
    const [server]=await cluster.$queryRaw`SELECT current_setting('data_directory') AS directory,host(inet_server_addr()) AS host,inet_server_port() AS port`;
    assert.equal(realpathSync(server.directory),path.join(root,'archive/qr-postgres/data'));assert.equal(server.host,'127.0.0.1');assert.equal(server.port,54324);
    await cluster.$executeRawUnsafe(`CREATE DATABASE ${name}`);created=true;
    await db.$executeRawUnsafe('CREATE SCHEMA auth');await db.$executeRawUnsafe('CREATE TABLE auth.users(id UUID PRIMARY KEY)');
    const migration=spawnSync(process.execPath,[require.resolve('prisma/build/index.js'),'migrate','deploy','--schema',path.join(staged,'prisma/schema.prisma')],{
      cwd:root,env:{...process.env,DATABASE_URL:targetUrl.toString(),DIRECT_URL:targetUrl.toString()},encoding:'utf8',windowsHide:true,timeout:60000
    });assert.equal(migration.status,0,migration.stderr);
    const user=await db.user.create({data:{username:'schema-only',email:'schema-only@example.test',fullName:'Synthetic user'}});
    const category=await db.assetCategory.create({data:{categoryCode:'SCHEMA',categoryName:'Schema'}});
    const model=await db.assetModel.create({data:{categoryId:category.id,modelName:'Schema'}});
    await db.asset.create({data:{assetCode:'SCHEMA-LEGACY',assetName:'Legacy',modelId:model.id,createdBy:user.id}});
    for(const table of qrProfileExpectations(8).profile.readTables){assert.match(table,/^[a-z_]+$/);await db.$executeRawUnsafe(`ALTER TABLE public."${table}" ENABLE ROW LEVEL SECURITY`);}
    await db.$executeRawUnsafe('GRANT SELECT ON public.assets TO authenticated');
    await db.$executeRawUnsafe('CREATE POLICY legacy_policy ON public.assets FOR SELECT TO authenticated USING(false)');
    const plan=loadQrMigrationPlan(root);
    before=await db.$transaction(async tx=>{await tx.$executeRaw`SET TRANSACTION READ ONLY`;return captureExistingQrState(tx);},{timeout:30000});
    await t.test('Scope-specific preflight validates exact canonical #8 without changing existing security',async()=>{
      await assert.rejects(inspectQrHistory(db,plan),{code:'CATALOG_DRIFT'});
      assert.equal((await inspectQrHistory(db,plan,false,assertSchemaOnlyCatalog)).pending.length,1);
      assert.equal(await deployQr({env,args:[],log:value=>logs.push(value)}),0);
      assert.equal(await db.$queryRaw`SELECT to_regclass('public.asset_qr_codes')::text AS name`.then(rows=>rows[0].name),null);
    });
    await t.test('Real guarded CLI applies only unchanged #9 and verifies all old hashes and security',async()=>{
      assert.equal(await deployQr({env,args:['--apply'],log:value=>logs.push(value)}),0);
      const after=await db.$transaction(async tx=>{await tx.$executeRaw`SET TRANSACTION READ ONLY`;return captureExistingQrState(tx);},{timeout:30000});
      assertExistingQrStateUnchanged(before,after);
      assert.equal(await db.asset.count(),1);assert.equal(await db.assetQrCode.count(),0);
      assert.ok(logs.some(line=>line.includes('Schema-only verification passed')));
    });
    await t.test('Rerun has no pending migration and no QR rows are created',async()=>{
      assert.equal(await deployQr({env,args:['--apply'],log:()=>{}}),0);
      assert.deepEqual(await inspectQrHistory(db,plan,true,assertSchemaOnlyCatalog),{pending:[]});
      assert.equal(await db.assetQrCode.count(),0);
    });
    for(const sql of ['ALTER TABLE public.assets DISABLE ROW LEVEL SECURITY','ALTER TABLE public.assets ADD COLUMN unreviewed text','ALTER TABLE public.asset_qr_codes DROP CONSTRAINT asset_qr_codes_token_key'])
      await t.test('Reject schema drift: '+sql,async()=>{
        const rollback=new Error('ROLLBACK_ONLY');
        await assert.rejects(db.$transaction(async tx=>{await tx.$executeRawUnsafe(sql);await assert.rejects(inspectQrHistory(tx,plan,true,assertSchemaOnlyCatalog),{code:'CATALOG_DRIFT'});throw rollback;}),error=>error===rollback);
      });
    await t.test('Existing ACL changes are detected independently of the schema fingerprint',async()=>{
      const rollback=new Error('ROLLBACK_ONLY');
      await assert.rejects(db.$transaction(async tx=>{
        await tx.$executeRawUnsafe('GRANT SELECT ON public.users TO authenticated');
        const altered=await captureExistingQrState(tx);
        assert.throws(()=>assertExistingQrStateUnchanged(before,altered),{code:'QR_POSTDEPLOY_STATE_CHANGED'});throw rollback;
      },{timeout:30000}),error=>error===rollback);
    });
    if(process.env.SPRINT5_EVIDENCE_DIR)writeFileSync(path.join(process.env.SPRINT5_EVIDENCE_DIR,'schema-only-local.json'),JSON.stringify({pass:true,existingState:before,logs,sharedWrites:false},null,2)+'\n');
  }finally{await db.$disconnect();if(created)await cluster.$executeRawUnsafe(`DROP DATABASE ${name} WITH(FORCE)`);await cluster.$disconnect();}
});
