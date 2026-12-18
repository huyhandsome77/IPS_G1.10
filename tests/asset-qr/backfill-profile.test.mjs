import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PrismaClient} from '@prisma/client';
import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {mkdtempSync,writeFileSync,realpathSync,unlinkSync,rmdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {isolatedQrUrls} from './fixture.mjs';
import {BACKFILL_PROFILE,loadBackfillApproval,readBackfillSecurity,evaluateBackfillSecurity} from '../../prisma/qr-backfill-profile.mjs';
import {renderQrBackfillProfile} from '../../scripts/prepare-qr-backfill-profile.mjs';
import {runBackfill,backfillAssetQr} from '../../scripts/backfill-asset-qr.mjs';
import {captureExistingQrState,assertExistingQrStateUnchanged} from '../../prisma/qr-schema-only.mjs';
import {qrProfileExpectations} from '../../prisma/qr-runtime-profile.mjs';
const require=createRequire(import.meta.url);
const isolatedTarget={host:'127.0.0.1',port:'54324',database:'ips_qr_backfill_unit',username:'ips_qr_backfill_v1',connectionString:'postgresql://ips_qr_backfill_v1:local-test@127.0.0.1:54324/ips_qr_backfill_unit'};
const prepare=()=>renderQrBackfillProfile({target:isolatedTarget,administratorRole:'qr_admin',backfillUsername:'ips_qr_backfill_v1',assetIds:['93'],qrBaseUrl:'https://localhost:3000'});

test('Scoped profile refuses pending, wrong-target, changed-hash, widened-risk or origin approvals before opening a DB connection',async()=>{
  const dir=mkdtempSync(path.join(tmpdir(),'ips-qr-backfill-approval-')),file=path.join(dir,'approval.json');
  const {approval}=prepare(),env={ASSET_QR_BASE_URL:'https://localhost:3000',ASSET_QR_BACKFILL_PROFILE_APPROVAL:file};
  try{
    assert.throws(()=>loadBackfillApproval({},isolatedTarget),{code:'BACKFILL_PROFILE_NOT_APPROVED'});
    writeFileSync(file,JSON.stringify(approval));
    assert.throws(()=>loadBackfillApproval(env,isolatedTarget),{code:'BACKFILL_PROFILE_NOT_APPROVED'});
    const accepted={...approval,status:'USER_APPROVED_BACKFILL_PROFILE',userStatement:'ISOLATED TEST FIXTURE ONLY',acceptExistingRuntimeSecurityForThisOperation:true,acceptInheritedPublicTemporary:true,acceptToolingRiskForThisOperation:true};
    writeFileSync(file,JSON.stringify(accepted));
    assert.deepEqual(loadBackfillApproval(env,isolatedTarget).assetIds,['93']);
    for(const patch of [{sourceSha256:'changed'},{targetBinding:'changed'},{target:{...accepted.target,username:'postgres'}},{productionReleaseApproved:true},{acceptToolingRiskForThisOperation:false},{acceptExistingRuntimeSecurityForThisOperation:false},{acceptInheritedPublicTemporary:false}]){
      writeFileSync(file,JSON.stringify({...accepted,...patch}));
      assert.throws(()=>loadBackfillApproval(env,isolatedTarget),{code:'BACKFILL_PROFILE_NOT_APPROVED'});
    }
    writeFileSync(file,JSON.stringify({...accepted,assetIds:['93','93']}));
    assert.throws(()=>loadBackfillApproval(env,isolatedTarget),{code:'BACKFILL_SCOPE_INVALID'});
    writeFileSync(file,JSON.stringify(accepted));
    assert.throws(()=>loadBackfillApproval({...env,ASSET_QR_BASE_URL:'https://other.example'},isolatedTarget),{code:'BACKFILL_ORIGIN_INVALID'});
    writeFileSync(file,JSON.stringify(approval));
    await assert.rejects(runBackfill({env:{...env,ASSET_QR_BACKFILL_DATABASE_URL:isolatedTarget.connectionString,ASSET_QR_SECURITY_PROFILE:BACKFILL_PROFILE,
      ASSET_QR_BACKFILL_APPROVAL:'approved-backfill',ASSET_QR_BACKFILL_CONFIRM_DB:isolatedTarget.database,
      DB_MIGRATION_TARGET:'development',DB_MIGRATION_ALLOWED_HOST:isolatedTarget.host,DB_MIGRATION_ALLOWED_PORT:isolatedTarget.port,DB_MIGRATION_ALLOWED_DB_NAME:isolatedTarget.database,DB_MIGRATION_ALLOWED_DB_USER:isolatedTarget.username},
      args:['--apply'],ClientClass:class{constructor(){assert.fail('Must not connect for pending approval');}}}),{code:'BACKFILL_PROFILE_NOT_APPROVED'});
  }finally{try{unlinkSync(file);}catch{}rmdirSync(dir);}
});

test('Preparation renders only role-specific grants/policies, exact migration history and target guard; original CLI mode stays strict',async()=>{
  const {sql,approval}=prepare();
  assert.equal(approval.status,'PENDING_APPROVAL');assert.equal(approval.acceptInheritedPublicTemporary,false);
  assert.match(sql,/ips\.qr_backfill_profile_target/);
  assert.doesNotMatch(sql,/ALTER TABLE|OWNER TO|REVOKE|CREATE ROLE|ALTER ROLE|INSERT INTO public\.|UPDATE public\.|PASSWORD/);
  assert.match(sql,/WITH CHECK \(false\)/);
  assert.throws(()=>renderQrBackfillProfile({target:isolatedTarget,administratorRole:'qr_admin',backfillUsername:'postgres',assetIds:['93'],qrBaseUrl:'https://localhost:3000'}),{code:'BACKFILL_IDENTITY_INVALID'});
});

test('Dedicated scoped backfill on isolated PostgreSQL: preserves business data/UUIDs, applies only approved IDs and fails closed on drift',{
  skip:!process.env.SPRINT5_TEST_DATABASE_URL&&'Requires explicitly isolated local PostgreSQL',timeout:180000
},async t=>{
  const urls=isolatedQrUrls(),root=realpathSync('.'),name='ips_qr_backfill_'+Date.now();assert.match(name,/^ips_qr_backfill_\d+$/);
  const targetUrl=new URL(urls.admin);targetUrl.pathname='/'+name;
  const clusterUrl=new URL(urls.admin);clusterUrl.pathname='/postgres';
  const workerUrl=new URL(targetUrl);workerUrl.username='ips_qr_backfill_v1';
  const target={host:workerUrl.hostname,port:workerUrl.port,database:name,username:'ips_qr_backfill_v1',connectionString:workerUrl.toString()};
  const cluster=new PrismaClient({datasourceUrl:clusterUrl.toString(),log:[]}),db=new PrismaClient({datasourceUrl:targetUrl.toString(),log:[]}),worker=new PrismaClient({datasourceUrl:workerUrl.toString(),log:[]});
  const dir=mkdtempSync(path.join(tmpdir(),'ips-qr-backfill-local-')),approvalPath=path.join(dir,'approval.json');
  let created=false,priorLogin;
  try{
    const [server]=await cluster.$queryRaw`SELECT current_setting('data_directory') AS directory,host(inet_server_addr()) AS host,inet_server_port() AS port`;
    assert.equal(realpathSync(server.directory),path.join(root,'archive/qr-postgres/data'));assert.equal(server.host,'127.0.0.1');assert.equal(server.port,54324);
    const [role]=await cluster.$queryRaw`SELECT rolcanlogin FROM pg_roles WHERE rolname='ips_qr_backfill_v1'`;
    assert.ok(role,'Existing local role fixture is required');priorLogin=role.rolcanlogin;
    if(!priorLogin)await cluster.$executeRawUnsafe('ALTER ROLE ips_qr_backfill_v1 LOGIN');
    await cluster.$executeRawUnsafe(`CREATE DATABASE ${name}`);created=true;
    await db.$executeRawUnsafe('CREATE SCHEMA auth');await db.$executeRawUnsafe('CREATE TABLE auth.users(id UUID PRIMARY KEY)');
    await db.$executeRawUnsafe('CREATE SCHEMA extensions');await db.$executeRawUnsafe('CREATE EXTENSION pg_stat_statements WITH SCHEMA extensions');
    const migration=spawnSync(process.execPath,[require.resolve('prisma/build/index.js'),'migrate','deploy','--schema','prisma/schema.prisma'],{cwd:root,encoding:'utf8',windowsHide:true,timeout:60000,env:{...process.env,DATABASE_URL:targetUrl.toString(),DIRECT_URL:targetUrl.toString()}});
    assert.equal(migration.status,0,migration.stderr);
    const user=await db.user.create({data:{username:'backfill-local',email:'backfill-local@example.test',fullName:'Local backfill fixture'}});
    const category=await db.assetCategory.create({data:{categoryCode:'BACKFILL',categoryName:'Backfill'}});
    const model=await db.assetModel.create({data:{categoryId:category.id,modelName:'Backfill'}});
    const assets=[];
    for(let i=0;i<11;i++)assets.push(await db.asset.create({data:{assetCode:'BACKFILL-'+i,assetName:'Fixture '+i,modelId:model.id,createdBy:user.id,...(i===10?{lifecycleStatus:'RETIRED'}:{})}}));
    const old=await db.assetQrCode.create({data:{assetId:assets[0].id,token:'a8fc8451-8c69-4f67-985f-535ba9988fa0'}});
    const deleted=await db.asset.create({data:{assetCode:'BACKFILL-DELETED',assetName:'Deleted',modelId:model.id,createdBy:user.id,deletedAt:new Date()}});
    for(const table of [...qrProfileExpectations(9).profile.readTables,'_prisma_migrations']){
      assert.match(table,/^[a-z_]+$/);await db.$executeRawUnsafe(`ALTER TABLE public."${table}" ENABLE ROW LEVEL SECURITY`);
    }
    await db.$executeRawUnsafe('GRANT SELECT ON public.assets TO authenticated');
    const ids=assets.slice(1).map(a=>String(a.id));
    const prepared=renderQrBackfillProfile({target,administratorRole:'qr_admin',backfillUsername:'ips_qr_backfill_v1',assetIds:ids,qrBaseUrl:'https://localhost:3000'});
    // Synthetic approval is confined to this guarded disposable localhost database.
    const approval={...prepared.approval,status:'USER_APPROVED_BACKFILL_PROFILE',userStatement:'ISOLATED TEST FIXTURE ONLY',acceptExistingRuntimeSecurityForThisOperation:true,acceptInheritedPublicTemporary:true,acceptToolingRiskForThisOperation:true};
    writeFileSync(approvalPath,JSON.stringify(approval));
    const env={...process.env,DATABASE_URL:undefined,DIRECT_URL:undefined,ASSET_QR_MIGRATION_SCOPE:'',ASSET_QR_SECURITY_PROFILE:BACKFILL_PROFILE,
      ASSET_QR_BACKFILL_DATABASE_URL:workerUrl.toString(),ASSET_QR_BACKFILL_PROFILE_APPROVAL:approvalPath,ASSET_QR_BASE_URL:approval.qrBaseUrl,
      ASSET_QR_BACKFILL_APPROVAL:'approved-backfill',ASSET_QR_BACKFILL_CONFIRM_DB:name,DB_MIGRATION_TARGET:'development',DB_MIGRATION_ALLOWED_HOST:target.host,
      DB_MIGRATION_ALLOWED_PORT:target.port,DB_MIGRATION_ALLOWED_DB_NAME:name,DB_MIGRATION_ALLOWED_DB_USER:target.username};
    const sqlApply=(binding=prepared.binding,success=true)=>{
      const result=spawnSync(path.join(root,'archive/qr-postgres/pgsql/bin/psql.exe'),['--no-psqlrc','--quiet','--set','ON_ERROR_STOP=1'],{cwd:root,input:prepared.sql,encoding:'utf8',windowsHide:true,timeout:30000,
        env:{...process.env,PGHOST:target.host,PGPORT:target.port,PGDATABASE:name,PGUSER:'qr_admin',PGPASSWORD:decodeURIComponent(targetUrl.password),PGOPTIONS:'-c ips.qr_backfill_profile_target='+binding}});
      if(success)assert.equal(result.status,0,result.stderr);else assert.notEqual(result.status,0);
    };
    await t.test('Missing capability fails; minimal SQL twice preserves other principals and existing owners',async()=>{
      const rejected=evaluateBackfillSecurity(await readBackfillSecurity(worker),'qr_admin');assert.equal(rejected.pass,false);
      sqlApply('wrong-binding',false);
      const [unchanged]=await db.$queryRaw`SELECT has_table_privilege('ips_qr_backfill_v1','public.assets','SELECT') AS read`;
      assert.equal(unchanged.read,false);
      sqlApply();sqlApply();
      assert.equal(evaluateBackfillSecurity(await readBackfillSecurity(worker),'qr_admin').pass,true);
      const [owner]=await db.$queryRaw`SELECT pg_get_userbyid(relowner) AS owner FROM pg_class WHERE oid='public.assets'::regclass`;
      assert.equal(owner.owner,'qr_admin');
      const [other]=await db.$queryRaw`SELECT has_table_privilege('authenticated','public.assets','SELECT') AS retained`;
      assert.equal(other.retained,true);
    });
    await t.test('Preparation refuses an existing policy with different semantics instead of overwriting it',async()=>{
      try{
        await db.$executeRawUnsafe('ALTER POLICY ips_v1_backfill_history_read ON public._prisma_migrations USING(false)');
        sqlApply(prepared.binding,false);
        const [policy]=await db.$queryRaw`SELECT qual FROM pg_policies WHERE schemaname='public' AND tablename='_prisma_migrations' AND policyname='ips_v1_backfill_history_read'`;
        assert.equal(policy.qual,'false');
      }finally{await db.$executeRawUnsafe('ALTER POLICY ips_v1_backfill_history_read ON public._prisma_migrations USING(true)');}
    });
    await t.test('Actual migration checksum drift is visible to the dedicated role and blocks apply',async()=>{
      const [history]=await db.$queryRaw`SELECT migration_name,checksum FROM public._prisma_migrations ORDER BY migration_name DESC LIMIT 1`;
      try{
        await db.$executeRaw`UPDATE public._prisma_migrations SET checksum='changed' WHERE migration_name=${history.migration_name}`;
        await assert.rejects(runBackfill({env,args:['--apply'],log:()=>{}}),{code:'HISTORY_CONFLICT'});
        assert.equal(await db.assetQrCode.count(),1);
      }finally{await db.$executeRaw`UPDATE public._prisma_migrations SET checksum=${history.checksum} WHERE migration_name=${history.migration_name}`;}
    });
    await t.test('Dry-run counts 11 active assets, one old QR and ten missing without sequence/data writes',async()=>{
      const [before]=await db.$queryRaw`SELECT last_value,is_called FROM public.asset_qr_codes_id_seq`;
      const logs=[];assert.equal(await runBackfill({env,args:['--dry-run'],log:v=>logs.push(v)}),0);
      assert.deepEqual(JSON.parse(logs[0]),{dryRun:true,total:11,alreadyHasQr:1,missing:10,inserted:0,errors:0,missingAfter:10});
      const [after]=await db.$queryRaw`SELECT last_value,is_called FROM public.asset_qr_codes_id_seq`;assert.deepEqual(after,before);
      assert.equal(await db.assetQrCode.count(),1);
    });
    const drift=[
      ['GRANT UPDATE (asset_name) ON public.assets TO ips_qr_backfill_v1','REVOKE UPDATE (asset_name) ON public.assets FROM ips_qr_backfill_v1','QR_BACKFILL_PROFILE_DRIFT'],
      ['GRANT DELETE ON public.asset_qr_codes TO ips_qr_backfill_v1','REVOKE DELETE ON public.asset_qr_codes FROM ips_qr_backfill_v1','QR_BACKFILL_PROFILE_DRIFT'],
      ['GRANT SELECT ON public.users TO ips_qr_backfill_v1','REVOKE SELECT ON public.users FROM ips_qr_backfill_v1','QR_BACKFILL_PROFILE_DRIFT'],
      ['GRANT USAGE ON SEQUENCE public.assets_id_seq TO ips_qr_backfill_v1','REVOKE USAGE ON SEQUENCE public.assets_id_seq FROM ips_qr_backfill_v1','QR_BACKFILL_PROFILE_DRIFT'],
      ['ALTER FUNCTION public.insert_asset_qr_code(bigint,uuid) SECURITY DEFINER','ALTER FUNCTION public.insert_asset_qr_code(bigint,uuid) SECURITY INVOKER','CATALOG_DRIFT'],
      ['CREATE POLICY unreviewed_public ON public.assets FOR SELECT TO PUBLIC USING(false)','DROP POLICY unreviewed_public ON public.assets','QR_BACKFILL_PROFILE_DRIFT'],
      ['ALTER TABLE public.assets DISABLE ROW LEVEL SECURITY','ALTER TABLE public.assets ENABLE ROW LEVEL SECURITY','CATALOG_DRIFT'],
      ['GRANT SELECT ON public.asset_qr_codes TO PUBLIC','REVOKE SELECT ON public.asset_qr_codes FROM PUBLIC','QR_BACKFILL_PROFILE_DRIFT'],
      ['GRANT SELECT ON extensions.pg_stat_statements TO ips_qr_backfill_v1','REVOKE SELECT ON extensions.pg_stat_statements FROM ips_qr_backfill_v1','QR_BACKFILL_PROFILE_DRIFT'],
      ['GRANT ips_app_runtime_v1 TO ips_qr_backfill_v1','REVOKE ips_app_runtime_v1 FROM ips_qr_backfill_v1','QR_BACKFILL_PROFILE_DRIFT'],
      ['GRANT ips_qr_backfill_v1 TO anon','REVOKE ips_qr_backfill_v1 FROM anon','QR_BACKFILL_PROFILE_DRIFT'],
      ['ALTER ROLE ips_qr_backfill_v1 INHERIT','ALTER ROLE ips_qr_backfill_v1 NOINHERIT','QR_BACKFILL_PROFILE_DRIFT'],
      ['GRANT CREATE ON SCHEMA public TO ips_qr_backfill_v1','REVOKE CREATE ON SCHEMA public FROM ips_qr_backfill_v1','QR_BACKFILL_PROFILE_DRIFT'],
      [`GRANT TEMPORARY ON DATABASE ${name} TO ips_qr_backfill_v1`,`REVOKE TEMPORARY ON DATABASE ${name} FROM ips_qr_backfill_v1`,'QR_BACKFILL_PROFILE_DRIFT']
    ];
    for(const [sql,undo,code] of drift)await t.test('Reject capability/catalog drift: '+sql,async()=>{
      try{await db.$executeRawUnsafe(sql);await assert.rejects(runBackfill({env,args:['--apply'],log:()=>{}}),{code});assert.equal(await db.assetQrCode.count(),1);}
      finally{await db.$executeRawUnsafe(undo);}
    });
    await t.test('Missing QR outside approved IDs blocks apply rather than expanding scope',async()=>{
      const extra=await db.asset.create({data:{assetCode:'BACKFILL-EXTRA',assetName:'Not approved',modelId:model.id,createdBy:user.id}});
      try{await assert.rejects(runBackfill({env,args:['--apply'],log:()=>{}}),{code:'BACKFILL_SCOPE_CHANGED'});assert.equal(await db.assetQrCode.count(),1);}
      finally{await db.asset.update({where:{id:extra.id},data:{deletedAt:new Date()}});}
    });
    await t.test('Apply fills only active missing QR (including RETIRED); all old business/sequence/security fingerprints remain exact',async()=>{
      const capture=()=>db.$transaction(async tx=>{await tx.$executeRaw`SET TRANSACTION READ ONLY`;return captureExistingQrState(tx);},{timeout:30000});
      const before=await capture(),logs=[];
      assert.equal(await runBackfill({env,args:['--apply'],log:v=>logs.push(v)}),0);
      assert.deepEqual(JSON.parse(logs[0]),{dryRun:false,total:11,alreadyHasQr:1,missing:10,inserted:10,errors:0,missingAfter:0});
      assertExistingQrStateUnchanged(before,await capture());
      assert.equal((await db.assetQrCode.findUnique({where:{assetId:old.assetId}})).token,old.token);
      assert.equal(await db.assetQrCode.findUnique({where:{assetId:deleted.id}}),null);
      const all=await db.assetQrCode.findMany();assert.equal(all.length,11);assert.equal(new Set(all.map(q=>q.token)).size,11);assert.equal(new Set(all.map(q=>String(q.assetId))).size,11);
      assert.ok(await db.assetQrCode.findUnique({where:{assetId:assets[10].id}}));
    });
    await t.test('Apply rerun is idempotent, original full-profile gate remains active and direct business mutation is denied',async()=>{
      const before=await db.assetQrCode.findMany({orderBy:{id:'asc'}}),logs=[];
      assert.equal(await runBackfill({env,args:['--apply'],log:v=>logs.push(v)}),0);
      assert.equal(JSON.parse(logs[0]).inserted,0);assert.equal(JSON.parse(logs[0]).missingAfter,0);
      assert.deepEqual(await db.assetQrCode.findMany({orderBy:{id:'asc'}}),before);
      await assert.rejects(runBackfill({env:{...env,ASSET_QR_SECURITY_PROFILE:'ips-qr-runtime/1.0.0'},args:['--dry-run'],log:()=>{}}),{code:'QR_SECURITY_PROFILE_DRIFT'});
      for(const sql of ['UPDATE public.assets SET id=id','UPDATE public.asset_qr_codes SET token=token','DELETE FROM public.asset_qr_codes','INSERT INTO public.users(username,full_name,email) VALUES (\'forbidden\',\'forbidden\',\'forbidden@example.test\')'])
        await assert.rejects(worker.$executeRawUnsafe(sql),e=>e.code==='P2010'&&e.meta?.code==='42501');
      const extra=await db.asset.create({data:{assetCode:'BACKFILL-BOUND',assetName:'Not approved',modelId:model.id,createdBy:user.id}});
      const result=await backfillAssetQr(worker,{apply:true,assetIds:ids});assert.equal(result.inserted,0);assert.equal(result.missingAfter,1);
      assert.equal(await db.assetQrCode.findUnique({where:{assetId:extra.id}}),null);
    });
  }finally{
    await worker.$disconnect();await db.$disconnect();
    if(created)await cluster.$executeRawUnsafe(`DROP DATABASE ${name} WITH(FORCE)`);
    if(priorLogin===false)await cluster.$executeRawUnsafe('ALTER ROLE ips_qr_backfill_v1 NOLOGIN');
    await cluster.$disconnect();
    try{unlinkSync(approvalPath);}catch{}rmdirSync(dir);
  }
});
