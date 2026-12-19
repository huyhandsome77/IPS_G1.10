import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { writeFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { stageSprint4Baseline } from '../movement/sprint4-baseline.mjs';
import { isolatedQrUrls } from './fixture.mjs';
import { APPROVED_QR_PROFILE, loadApprovedQrProfile, qrProfileExpectations, verifyApprovedQrProfile, approvedQrCatalogCheck } from '../../prisma/qr-runtime-profile.mjs';
import { loadQrMigrationPlan, inspectQrHistory } from '../../prisma/qr-deployment-safety.mjs';
import { renderQrRuntimeProfile } from '../../scripts/prepare-qr-runtime-profile.mjs';
import { deployQr } from '../../prisma/migrate-qr.mjs';
import { runBackfill } from '../../scripts/backfill-asset-qr.mjs';

const require=createRequire(import.meta.url);
test('User target approval is pinned to the reviewed proposal and excludes release acceptance',()=>{
  const {approval}=loadApprovedQrProfile();
  assert.equal(approval.version,APPROVED_QR_PROFILE);
  assert.equal(approval.userStatement,'duyệt');
  assert.ok(approval.exclusions.includes('No backup/recovery acceptance'));
  assert.equal(approvedQrCatalogCheck({}),undefined);
  assert.throws(()=>approvedQrCatalogCheck({ASSET_QR_SECURITY_PROFILE:'ignore'}),{code:'QR_PROFILE_UNKNOWN'});
});
test('Maintenance #8 and post-#9 derive exact grants and 48/52 policies from the same profile',()=>{
  const before=qrProfileExpectations(8),after=qrProfileExpectations(9);
  assert.equal(before.profile.readTables.length,17);assert.equal(before.policies.length,48);
  assert.equal(after.profile.readTables.length,18);assert.equal(after.policies.length,52);
  assert.ok(!JSON.stringify(before).includes('asset_qr_codes'));
  assert.ok(after.tableGrants.ips_app_runtime_v1.includes('asset_qr_codes:INSERT'));
  assert.throws(()=>qrProfileExpectations(7),{code:'QR_PROFILE_STAGE_INVALID'});
});
test('Prepared SQL is stage-specific and target-bound, without credentials, identity activation or data writes',()=>{
  const target={host:'127.0.0.1',port:'54324',database:'ips_local_review',username:'qr_admin'};
  for(const count of [8,9]){
    const {sql,binding}=renderQrRuntimeProfile({count,target,adminRole:'qr_admin'});
    assert.match(sql,/session_user<>/);assert.ok(sql.includes(binding));assert.match(sql,/ips\.qr_profile_target/);
    assert.doesNotMatch(sql,/PASSWORD|CREATE DATABASE|UPDATE public\.assets|INSERT INTO public\.assets|BACKFILL_APPROVAL/);
    assert.doesNotMatch(sql,/DISABLE ROW LEVEL SECURITY|\bBYPASSRLS\b/);
    assert.doesNotMatch(sql,/ALTER ROLE .* LOGIN[;\s]/);
    assert.equal(sql.includes('GRANT EXECUTE ON FUNCTION public.insert_asset_qr_code'),count===9);
    assert.equal(sql.includes('GRANT INSERT ON TABLE public."asset_qr_codes"'),count===9);
  }
  assert.throws(()=>renderQrRuntimeProfile({count:8,target:{...target,database:'bad;SQL'},adminRole:'qr_admin'}),{code:'SQL_IDENTIFIER_INVALID'});
});

test('Approved profile rehearsal: exact #8 gate, dedicated non-owner migration, #9 normalization and drift rejection',{
  skip:!process.env.SPRINT5_TEST_DATABASE_URL&&'Requires explicit isolated PostgreSQL configuration',timeout:180000
},async t=>{
  const urls=isolatedQrUrls();
  const root=realpathSync('.'),name='ips_qr_profile_'+Date.now();assert.match(name,/^ips_qr_profile_\d+$/);
  const clusterUrl=new URL(urls.admin);clusterUrl.pathname='/postgres';
  const targetUrl=new URL(urls.admin);targetUrl.pathname='/'+name;
  const cluster=new PrismaClient({datasourceUrl:clusterUrl.toString(),log:[]});
  const db=new PrismaClient({datasourceUrl:targetUrl.toString(),log:[]});
  const staged=stageSprint4Baseline(root),directory=process.env.SPRINT5_EVIDENCE_DIR;
  const target={host:targetUrl.hostname,port:targetUrl.port,database:name,username:decodeURIComponent(targetUrl.username)};
  const env={...process.env,DB_MIGRATION_TARGET:'development',DB_MIGRATION_ALLOWED_HOST:target.host,DB_MIGRATION_ALLOWED_PORT:target.port,
    DB_MIGRATION_ALLOWED_DB_NAME:name,DB_MIGRATION_ALLOWED_DB_USER:'ips_migration_login_v1',DIRECT_URL:targetUrl.toString().replace('qr_admin','ips_migration_login_v1'),
    ASSET_QR_SECURITY_PROFILE:APPROVED_QR_PROFILE,ASSET_QR_MIGRATION_APPROVAL:'approved-migration-9'};
  let created=false,priorLogin;
  const applyProfile=count=>{
    const prepared=renderQrRuntimeProfile({count,target,adminRole:'qr_admin'});
    const execution=spawnSync(path.join(root,'archive/qr-postgres/pgsql/bin/psql.exe'),['--no-psqlrc','--set','ON_ERROR_STOP=1','--quiet'],{
      input:prepared.sql,encoding:'utf8',windowsHide:true,timeout:30000,
      env:{...process.env,PGHOST:target.host,PGPORT:target.port,PGDATABASE:name,PGUSER:'qr_admin',PGPASSWORD:decodeURIComponent(targetUrl.password),PGOPTIONS:'-c ips.qr_profile_target='+prepared.binding}
    });
    assert.equal(execution.status,0,execution.stderr);
    if(directory)writeFileSync(path.join(directory,`local-stage-${count}.sql`),prepared.sql);
  };
  try{
    const [server]=await cluster.$queryRaw`SELECT current_setting('data_directory') AS directory,host(inet_server_addr()) AS host,inet_server_port() AS port`;
    assert.equal(realpathSync(server.directory),path.join(root,'archive/qr-postgres/data'));
    assert.equal(server.host,'127.0.0.1');assert.equal(server.port,54324);
    const [identity]=await cluster.$queryRaw`SELECT rolcanlogin FROM pg_roles WHERE rolname='ips_migration_login_v1'`;
    assert.ok(identity,'Run existing local profile setup first');priorLogin=identity.rolcanlogin;
    await cluster.$executeRawUnsafe(`CREATE DATABASE ${name}`);created=true;
    await db.$executeRawUnsafe('CREATE SCHEMA auth');await db.$executeRawUnsafe('CREATE TABLE auth.users(id UUID PRIMARY KEY)');
    const baseline=spawnSync(process.execPath,[require.resolve('prisma/build/index.js'),'migrate','deploy','--schema',path.join(staged,'prisma/schema.prisma')],{
      cwd:root,env:{...process.env,DATABASE_URL:targetUrl.toString(),DIRECT_URL:targetUrl.toString()},encoding:'utf8',timeout:60000,windowsHide:true
    });assert.equal(baseline.status,0,baseline.stderr);
    const plan=loadQrMigrationPlan(root),check=approvedQrCatalogCheck(env);
    await t.test('Maintenance SQL and exact approved-profile preflight pass on #8',async()=>{
      applyProfile(8);
      const verified=await verifyApprovedQrProfile(db,8);assert.equal(verified.pass,true,JSON.stringify(verified.errors));
      assert.equal(verified.policyCount,48);
      await assert.rejects(inspectQrHistory(db,plan),{code:'CATALOG_DRIFT'});
      assert.equal((await inspectQrHistory(db,plan,false,check)).pending.length,1);
      if(directory)writeFileSync(path.join(directory,'maintenance-8-verification.json'),JSON.stringify(verified,null,2)+'\n');
    });
    await t.test('Unchanged #9 deploys through the real guarded CLI using the dedicated NOBYPASSRLS identity',async()=>{
      await cluster.$executeRawUnsafe('ALTER ROLE ips_migration_login_v1 LOGIN');
      assert.equal(await deployQr({env,args:[],log:()=>{}}),0);
      assert.equal(await deployQr({env,args:['--apply'],log:()=>{}}),0);
      const [identity]=await db.$queryRaw`SELECT rolsuper,rolbypassrls,rolcreatedb,rolcreaterole FROM pg_roles WHERE rolname='ips_migration_login_v1'`;
      assert.ok(Object.values(identity).every(v=>v===false));
      assert.equal(await db.assetQrCode.count(),0);
    });
    await t.test('Post-#9 ownership, grants, policies and both dedicated tooling identities pass exact verification',async()=>{
      applyProfile(9);
      const verified=await verifyApprovedQrProfile(db,9);assert.equal(verified.pass,true,JSON.stringify(verified.errors));
      assert.equal(verified.policyCount,52);
      assert.deepEqual(await inspectQrHistory(db,plan,true,check),{pending:[]});
      assert.equal(await deployQr({env,args:['--apply'],log:()=>{}}),0);
      if(directory)writeFileSync(path.join(directory,'post-migration-9-verification.json'),JSON.stringify(verified,null,2)+'\n');
    });
    await t.test('Dedicated backfill CLI can inspect the complete security catalog without business/RBAC read grants',async()=>{
      const log=[];
      assert.equal(await runBackfill({env:{...env,DB_MIGRATION_ALLOWED_DB_USER:'ips_qr_backfill_v1',
        ASSET_QR_BACKFILL_DATABASE_URL:targetUrl.toString().replace('qr_admin','ips_qr_backfill_v1')},args:['--dry-run'],log:value=>log.push(value)}),0);
      const result=JSON.parse(log[0]);assert.equal(result.dryRun,true);assert.equal(result.inserted,0);
      assert.equal(await db.assetQrCode.count(),0);
      if(directory)writeFileSync(path.join(directory,'dedicated-backfill-cli-dry-run.json'),JSON.stringify(result,null,2)+'\n');
    });
    const mutations=[
      'ALTER TABLE public.assets DISABLE ROW LEVEL SECURITY',
      'ALTER TABLE public.assets OWNER TO qr_admin',
      'CREATE POLICY ips_v1_unreviewed ON public.assets FOR SELECT TO ips_app_runtime_v1 USING(true)',
      'GRANT SELECT ON SEQUENCE public.assets_id_seq TO ips_app_runtime_v1',
      'GRANT UPDATE (asset_code) ON public.assets TO ips_app_runtime_v1',
      'GRANT SELECT ON public.assets TO authenticated',
      'GRANT INSERT ON public.permissions TO ips_app_runtime_v1',
      'ALTER FUNCTION public.insert_asset_qr_code(bigint,uuid) SECURITY DEFINER',
      'GRANT ips_migration_owner_v1 TO ips_app_runtime_v1',
      'GRANT ips_app_runtime_v1 TO anon',
      'GRANT USAGE ON SCHEMA public TO ips_app_runtime_v1 WITH GRANT OPTION',
      `GRANT TEMPORARY ON DATABASE ${name} TO PUBLIC`,
      'ALTER TABLE public.asset_qr_codes DROP CONSTRAINT asset_qr_codes_token_key'
    ];
    for(const sql of mutations)await t.test('Reject unreviewed drift: '+sql,async()=>{
      const rollback=new Error('ROLLBACK_ONLY');
      await assert.rejects(db.$transaction(async tx=>{
        await tx.$executeRawUnsafe(sql);
        await assert.rejects(inspectQrHistory(tx,plan,true,check),{code:'QR_SECURITY_PROFILE_DRIFT'});
        throw rollback;
      },{timeout:20000}),error=>error===rollback);
    });
    await t.test('History checksum mismatch is rejected even with approved profile selected',async()=>{
      await assert.rejects(inspectQrHistory(db,{...plan,checksums:{...plan.checksums,[plan.names[8]]:'changed'}},true,check),{code:'HISTORY_CONFLICT'});
      assert.equal((await verifyApprovedQrProfile(db,9)).pass,true);
      if(directory)writeFileSync(path.join(directory,'approved-profile-local-result.json'),JSON.stringify({pass:true,sharedDatabaseWrites:false,defaultGateUnchanged:true,dedicatedMigration:true,driftCases:mutations.length,historyMismatchRejected:true},null,2)+'\n');
    });
  }finally{
    await db.$disconnect();
    if(created)await cluster.$executeRawUnsafe(`DROP DATABASE ${name} WITH(FORCE)`);
    if(priorLogin===false)await cluster.$executeRawUnsafe('ALTER ROLE ips_migration_login_v1 NOLOGIN');
    await cluster.$disconnect();
  }
});
