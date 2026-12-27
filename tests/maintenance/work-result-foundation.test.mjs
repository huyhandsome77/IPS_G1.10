import '../allocation/register.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { Prisma } from '@prisma/client';
import { workResultFixture, migrateWorkStage, cleanEnv, root } from './work-result-foundation.fixture.mjs';
import { WORK_RESULT_TABLES, WORK_RESULT_MIGRATION, workResultManifest, loadWorkResultMigrationPlan, readWorkResultSnapshot, inspectWorkResultHistory, assertWorkResultRuntime } from '../../prisma/maintenance-work-result-deployment-safety.mjs';
import { readQrCatalog } from '../../prisma/qr-catalog.mjs';
import { RESUME_TABLES, loadResumeMigrationPlan } from '../../prisma/maintenance-resume-deployment-safety.mjs';
import { prepareWorkResultRuntimeProfile, renderWorkResultRuntimeProfile } from '../../scripts/prepare-maintenance-work-result-runtime-profile.mjs';
import { CODES, validateProvision } from '../../scripts/security-provision.mjs';

const require=createRequire(import.meta.url);
const {isRoleGrantAllowed,compileScopes}=require('../../src/lib/security/grants.ts');
const {matches}=require('../allocation/where.cjs');
const evidence=join(root,'docs/reports/evidence/MAINTENANCE-WORK-RESULT-STEP-02');
const manifestPath=join(root,'prisma/maintenance-work-result-catalog-manifest-v1.json');
const capture=process.env.WORK_RESULT_CAPTURE_MANIFEST==='isolated-native-review';
const report={scope:'Foundation native PostgreSQL; services/API/repair integration NOT IMPLEMENTED',checks:[],sqlStates:[],commands:[],sharedConnections:false};
const save=()=>writeFileSync(join(evidence,'results.json'),JSON.stringify(report,null,2)+'\n');
const state=code=>e=>{report.sqlStates.push({expected:code,actual:e.meta?.code});return e.code==='P2010' && e.meta?.code===code;};
const jsonColumns=new Set(['items','checklist_snapshot','checklist','before_data','after_data']);
const insert=async(db,table,v)=>(await db.$queryRaw(Prisma.sql`INSERT INTO public.${Prisma.raw(table)} (${Prisma.join(Object.keys(v).map(Prisma.raw))})
 VALUES (${Prisma.join(Object.entries(v).map(([k,x])=>jsonColumns.has(k)&&x!==null?Prisma.sql`${x}::jsonb`:x))}) RETURNING *`))[0];

test('Work/Result foundation: native migrations, preservation, append-only security and concurrency',{timeout:600000},async t=>{
  mkdirSync(evidence,{recursive:true});const f=await workResultFixture();const owner=f.owner,runtime=f.connect();let seq=0;
  async function check(name,fn){await t.test(name,async()=>{try{await fn();report.checks.push({name,status:'PASS'});}catch(e){report.checks.push({name,status:'FAIL',code:e.code??null,sqlState:e.meta?.code??null});throw e;}finally{save();}});}
  async function inspection(asset=f.f.assets[0],key){return insert(owner,'maintenance_inspections',{asset_id:asset,observed_at:new Date('2026-01-01'),observation:'Synthetic inspection',finding:'MAINTENANCE_NEEDED',created_by:f.f.user,...(key?{request_key:key,request_hash:'a'.repeat(64)}:{})});}
  async function work(i,extra={},db=owner){return insert(db,'maintenance_works',{asset_id:i.asset_id,inspection_id:i.id,source:'CONDITION',work_code:'WR-'+(++seq),due_date:new Date('2027-01-01'),checklist:'[{"key":"check","required":true}]',created_by:f.f.user,...extra});}
  async function periodic(){
    const asset=await owner.asset.create({data:{assetCode:'WR-ASSET-'+(++seq),assetName:'Synthetic Work Result',modelId:(await owner.asset.findUniqueOrThrow({where:{id:f.f.assets[0]}})).modelId,createdBy:f.f.user}});
    const plan=await insert(owner,'maintenance_plans',{asset_id:asset.id,plan_code:'WR-PLAN-'+seq,name:'Synthetic',created_by:f.f.user,updated_by:f.f.user});
    const revision=await insert(owner,'maintenance_plan_revisions',{plan_id:plan.id,revision_no:1,effective_sequence_no:1,first_occurrence_index:1,anchor_date:new Date('2027-01-01'),effective_from:new Date('2027-01-01'),interval_unit:'DAY',interval_value:1,checklist:'[{"key":"check"}]',reason:'Synthetic',created_by:f.f.user});
    const period=await insert(owner,'maintenance_periods',{plan_id:plan.id,asset_id:asset.id,revision_id:revision.id,occurrence_index:1,sequence_no:1,period_code:'WR-PERIOD-'+seq,due_date:new Date('2027-01-01'),checklist:'[{"key":"check"}]'});
    const w=await insert(owner,'maintenance_works',{asset_id:asset.id,period_id:period.id,source:'PERIODIC',work_code:'WR-PERIODIC-'+seq,due_date:period.due_date,checklist:JSON.stringify(period.checklist)});
    return {plan,period,w};
  }
  const result=(w,key,outcome='FOLLOW_UP',extra={})=>({work_id:w.id,result_code:'RESULT-'+(++seq),performed_by:f.f.user,performed_at:new Date('2026-01-01'),content:'Synthetic result',items:'[{"key":"check","completed":true}]',checklist_snapshot:w.checklist?JSON.stringify(w.checklist):'[{"key":"check"}]',outcome,condition_after:'UNKNOWN',request_key:key,request_hash:'a'.repeat(64),...(outcome==='FOLLOW_UP'?{outstanding:'Remaining checks'}:{}),...(outcome==='REPAIR_REQUIRED'?{defect_description:'Synthetic finding'}:{}),...extra});
  try {
    const historicalSql=Object.fromEntries(Object.keys(workResultManifest().migrationChecksums).filter(n=>n!==WORK_RESULT_MIGRATION).map(n=>[n,readFileSync(join('prisma/migrations',n,'migration.sql'),'utf8')]));
    const iBefore=await inspection(),wBefore=await work(iBefore);
    const before={history:await owner.$queryRaw`SELECT * FROM public._prisma_migrations ORDER BY migration_name`,
      works:await owner.$queryRaw`SELECT row_to_json(w)::text AS row FROM public.maintenance_works w ORDER BY id`,
      inspections:await owner.$queryRaw`SELECT row_to_json(i)::text AS row FROM public.maintenance_inspections i ORDER BY id`,
      oldCatalog:await readQrCatalog(owner,RESUME_TABLES)};
    await check('Fresh #1-#13 and upgrade #12->#13, unchanged historical SQL/data/history',async()=>{
      report.commands.push(migrateWorkStage(f.fresh,13),f.migrate(13));
      // Reconnect after ALTER TABLE; do not retain pre-migration SELECT/RETURNING * plans.
      await owner.$disconnect();await owner.$connect();await runtime.$disconnect();await runtime.$connect();
      assert.deepEqual((await owner.$queryRaw`SELECT * FROM public._prisma_migrations ORDER BY migration_name`).slice(0,12),before.history);
      const afterWorks=await owner.$queryRaw`SELECT (to_jsonb(w)-'lock_version'-'creation_request_key'-'creation_request_hash')::text AS row FROM public.maintenance_works w ORDER BY id`;
      assert.deepEqual(afterWorks.map(x=>JSON.parse(x.row)),before.works.map(x=>JSON.parse(x.row)));
      const afterInspections=await owner.$queryRaw`SELECT (to_jsonb(i)-'request_key'-'request_hash')::text AS row FROM public.maintenance_inspections i ORDER BY id`;
      assert.deepEqual(afterInspections.map(x=>JSON.parse(x.row)),before.inspections.map(x=>JSON.parse(x.row)));
      for(const [n,sql]of Object.entries(historicalSql))assert.equal(readFileSync(join('prisma/migrations',n,'migration.sql'),'utf8'),sql);
      const catalog=await readQrCatalog(owner,WORK_RESULT_TABLES);
      assert.equal(catalog.tables.length,29);
      for(const table of ['maintenance_results','maintenance_result_resolutions']) {
        assert.equal(catalog.tables.find(x=>x.relname===table).relrowsecurity,true);
        for(const fk of catalog.constraints.filter(x=>x.relname===table&&x.definition.startsWith('FOREIGN KEY')))assert.match(fk.definition,/ON UPDATE RESTRICT ON DELETE RESTRICT/);
      }
      const old=catalog.constraints.filter(x=>!['maintenance_audit_logs_positive_check','maintenance_audit_logs_action_check'].includes(x.conname));
      for(const row of before.oldCatalog.constraints.filter(x=>!['maintenance_audit_logs_positive_check','maintenance_audit_logs_action_check'].includes(x.conname)))assert.ok(old.some(x=>JSON.stringify(x)===JSON.stringify(row)));
      report.preservation={historicalMigrations:12,historyAndRowsUnchanged:true,noBusinessBackfill:true};
    });
    await check('Fresh tables deny runtime before profile; exact stage13 manifests and historical runners fail closed',async()=>{
      await assert.rejects(runtime.$queryRaw`SELECT * FROM public.maintenance_results`,state('42501'));
      assert.throws(()=>loadResumeMigrationPlan(root),e=>e.code==='RESUME_CHAIN_MISMATCH');
      const fresh=await readWorkResultSnapshot(f.fresh.db),pre=await readWorkResultSnapshot(owner);
      // Capture is an explicit one-time local review action, never enabled by default.
      if(capture){const m=workResultManifest();m.fresh=fresh;m.preProfile=pre;writeFileSync(manifestPath,JSON.stringify(m,null,2)+'\n');}
      assert.deepEqual(fresh,workResultManifest().fresh);assert.deepEqual(pre,workResultManifest().preProfile);
      assert.equal((await inspectWorkResultHistory(f.fresh.db,loadWorkResultMigrationPlan(root))).pass,true);
      assert.throws(()=>renderWorkResultRuntimeProfile({...f.profileInput,database:'postgres'}),e=>e.code==='LOCAL_TARGET_REQUIRED');
    });
    await check('Dedicated non-owner runtime profile, exact ACL/RLS and drift rejection',async()=>{
      const sql=await prepareWorkResultRuntimeProfile(owner,f.profileInput);f.psql(sql);
      const actual=await readWorkResultSnapshot(owner);
      if(capture){const m=workResultManifest();m.runtime=actual;m.status='LOCAL_NATIVE_VERIFIED_SHARED_DEPLOYMENT_NOT_APPROVED';writeFileSync(manifestPath,JSON.stringify(m,null,2)+'\n');}
      assert.equal((await inspectWorkResultHistory(owner,loadWorkResultMigrationPlan(root),{runtimeProfile:true})).pass,true);
      report.runtime=await assertWorkResultRuntime(runtime);
      await assert.rejects(runtime.$queryRaw`SELECT * FROM public._prisma_migrations`,state('42501'));
      await assert.rejects(owner.$transaction(async tx=>{await tx.$executeRaw`CREATE INDEX work_result_unreviewed ON public.maintenance_results(created_at)`;await inspectWorkResultHistory(tx,loadWorkResultMigrationPlan(root));}),e=>e.code==='CATALOG_DRIFT');
      await assert.rejects(owner.$transaction(async tx=>{await tx.$executeRaw`GRANT DELETE ON public.maintenance_results TO ips_app_runtime_v1`;await inspectWorkResultHistory(tx,loadWorkResultMigrationPlan(root),{runtimeProfile:true});}),e=>e.code==='WORK_RESULT_SECURITY_DRIFT');
      await assert.rejects(prepareWorkResultRuntimeProfile(owner,f.profileInput),e=>e.code==='WORK_RESULT_PREPROFILE_DRIFT');
    });
    await check('CONDITION cardinality includes COMPLETED; CANCELLED permits explicit new keyed creation',async()=>{
      const i=await inspection(),w=await work(i,{creation_request_key:'create-1',creation_request_hash:'a'.repeat(64)},runtime);
      await assert.rejects(work(i,{},runtime),state('23505'));
      await runtime.$executeRaw`UPDATE public.maintenance_works SET status='CANCELLED',cancelled_by=${f.f.user},cancelled_at=clock_timestamp(),cancel_reason='Synthetic',updated_at=clock_timestamp() WHERE id=${w.id}`;
      const next=await work(i,{creation_request_key:'create-2',creation_request_hash:'b'.repeat(64)},runtime);assert.notEqual(next.id,w.id);
      await assert.rejects(work(await inspection(),{creation_request_key:'create-1',creation_request_hash:'a'.repeat(64)},runtime),state('23505'));
      await runtime.$executeRaw`UPDATE public.maintenance_works SET status='ASSIGNED',assigned_to=${f.f.user},assigned_by=${f.f.user},assigned_at=clock_timestamp(),updated_at=clock_timestamp() WHERE id=${next.id}`;
      await runtime.$executeRaw`UPDATE public.maintenance_works SET status='IN_PROGRESS',started_at=clock_timestamp(),updated_at=clock_timestamp() WHERE id=${next.id}`;
      await runtime.$executeRaw`UPDATE public.maintenance_works SET status='COMPLETED',completed_at=clock_timestamp(),updated_at=clock_timestamp() WHERE id=${next.id}`;
      await assert.rejects(work(i,{},runtime),state('23505'));
      report.checks.push({name:'Direct SQL transitions above verify storage only; they do not prove authorized execution/repair checks',status:'NOTE'});
    });
    await check('Inspection request uniqueness, source/asset FKs and audit without fake Plan',async()=>{
      await inspection(f.f.assets[0],'inspection-key');await assert.rejects(inspection(f.f.assets[1],'inspection-key'),state('23505'));
      await assert.rejects(work(await inspection(),{asset_id:f.f.assets[1]},runtime),state('23503'));
      await insert(runtime,'maintenance_audit_logs',{asset_id:iBefore.asset_id,entity_type:'INSPECTION',entity_id:iBefore.id,action:'CREATE_INSPECTION',actor_id:f.f.user});
      await assert.rejects(insert(runtime,'maintenance_audit_logs',{asset_id:iBefore.asset_id,entity_type:'PLAN',entity_id:1n,action:'CREATE_PLAN',actor_id:f.f.user}),state('23514'));
    });
    await check('Legacy-style updates increment Work version; CAS races and frozen started snapshot',async()=>{
      const w=await work(await inspection());
      await runtime.$executeRaw`UPDATE public.maintenance_works SET due_date=DATE '2027-01-02',updated_at=clock_timestamp() WHERE id=${w.id}`;
      assert.equal((await runtime.$queryRaw`SELECT lock_version FROM public.maintenance_works WHERE id=${w.id}`)[0].lock_version,2n);
      const other=f.connect();const updates=await Promise.all([runtime,other].map(db=>db.$executeRaw`UPDATE public.maintenance_works SET status='ASSIGNED',assigned_to=${f.f.user},assigned_by=${f.f.user},assigned_at=clock_timestamp(),updated_at=clock_timestamp() WHERE id=${w.id} AND lock_version=2`));
      assert.deepEqual(updates.sort(),[0,1]);
      await runtime.$executeRaw`UPDATE public.maintenance_works SET status='IN_PROGRESS',started_at=clock_timestamp(),updated_at=clock_timestamp() WHERE id=${w.id}`;
      await assert.rejects(runtime.$executeRaw`UPDATE public.maintenance_works SET checklist='[{"key":"tamper"}]'::jsonb WHERE id=${w.id}`,state('23514'));
      await assert.rejects(runtime.$executeRaw`UPDATE public.maintenance_works SET lock_version=100 WHERE id=${w.id}`,state('23514'));
      await assert.rejects(runtime.$executeRaw`UPDATE public.maintenance_works SET created_by=${f.f.user} WHERE id=${w.id}`,state('42501'));
    });
    await check('Actual legacy remapWork and cancelWork remain compatible and advance version without source changes',async()=>{
      const {MaintenancePlanRepository}=require('../../src/modules/maintenance/maintenance-plan.repository.ts');
      const {MaintenanceLifecycleRepository}=require('../../src/modules/maintenance/maintenance-lifecycle.repository.ts');
      const {w,period}=await periodic();
      await runtime.$transaction(async tx=>{const p=new MaintenancePlanRepository();await p.assertRuntime(tx);const now=await p.now(tx);assert.equal(await p.remapWork(tx,w.id,'2027-01-02',[{key:'check',label:'Synthetic'}],now),1);});
      assert.equal((await runtime.$queryRaw`SELECT lock_version FROM public.maintenance_works WHERE id=${w.id}`)[0].lock_version,2n);
      await runtime.$transaction(async tx=>{await new MaintenanceLifecycleRepository().cancelWork(tx,w.id,f.f.user,'Synthetic pause side effect',new Date());});
      const [cancelled]=await runtime.$queryRaw`SELECT status,lock_version FROM public.maintenance_works WHERE id=${w.id}`;
      assert.deepEqual(cancelled,{status:'CANCELLED',lock_version:3n});
      assert.equal((await runtime.$queryRaw`SELECT status FROM public.maintenance_periods WHERE id=${period.id}`)[0].status,'OPEN');
    });
    await check('Append-only Result, required data, request uniqueness and concurrent single PASSED',async()=>{
      const w=await work(await inspection());
      const first=await insert(runtime,'maintenance_results',result(w,'first'));
      await assert.rejects(insert(runtime,'maintenance_results',result(w,'first')),state('23505'));
      await assert.rejects(insert(runtime,'maintenance_results',result(w,'missing-followup','FOLLOW_UP',{outstanding:null})),state('23514'));
      await assert.rejects(insert(runtime,'maintenance_results',result(w,'missing-defect','REPAIR_REQUIRED',{defect_description:null})),state('23514'));
      await assert.rejects(runtime.$executeRaw`UPDATE public.maintenance_results SET content='tamper' WHERE id=${first.id}`,state('42501'));
      await assert.rejects(runtime.$executeRaw`DELETE FROM public.maintenance_results WHERE id=${first.id}`,state('42501'));
      const other=f.connect(),attempts=await Promise.allSettled([runtime,other].map((db,n)=>insert(db,'maintenance_results',result(w,'passed-'+n,'PASSED'))));
      assert.equal(attempts.filter(x=>x.status==='fulfilled').length,1);assert.equal(attempts.filter(x=>x.status==='rejected').length,1);
      assert.ok(state('23505')(attempts.find(x=>x.status==='rejected').reason));
    });
    await check('Resolution allows repeated PARTIAL then RESOLVED, multi-source submission and rejects cross-work/cycle/duplicate close',async()=>{
      const w=await work(await inspection()),source=await insert(runtime,'maintenance_results',result(w,'source'));
      const source2=await insert(runtime,'maintenance_results',result(w,'source-2'));
      const link=(r,extra={})=>({work_id:w.id,source_result_id:source.id,resolving_result_id:r.id,disposition:'PARTIAL',evidence:'Synthetic evidence',remaining:'Still open',...extra});
      const partial1=await insert(runtime,'maintenance_results',result(w,'partial-1'));
      await insert(runtime,'maintenance_result_resolutions',link(partial1));
      const partial2=await insert(runtime,'maintenance_results',result(w,'partial-2'));
      await insert(runtime,'maintenance_result_resolutions',link(partial2));
      await insert(runtime,'maintenance_result_resolutions',link(partial2,{source_result_id:source2.id}));
      const closed=await insert(runtime,'maintenance_results',result(w,'resolved','PASSED'));
      await insert(runtime,'maintenance_result_resolutions',link(closed,{disposition:'RESOLVED',remaining:null}));
      await insert(runtime,'maintenance_result_resolutions',link(closed,{source_result_id:source2.id,disposition:'RESOLVED',remaining:null}));
      await assert.rejects(insert(runtime,'maintenance_result_resolutions',link(partial2)),state('23505'));
      const later=await insert(runtime,'maintenance_results',result(w,'later'));
      await assert.rejects(insert(runtime,'maintenance_result_resolutions',link(later,{disposition:'RESOLVED',remaining:null})),state('23505'));
      await assert.rejects(insert(runtime,'maintenance_result_resolutions',link(source,{source_result_id:closed.id})),state('23514'));
      await assert.rejects(insert(runtime,'maintenance_result_resolutions',link(later,{work_id:wBefore.id})),state('23503'));
      await assert.rejects(runtime.$executeRaw`UPDATE public.maintenance_result_resolutions SET evidence='tamper'`,state('42501'));
    });
    await check('Runtime has no destructive/RBAC write, client roles have no new table/sequence access',async()=>{
      await assert.rejects(runtime.$executeRaw`TRUNCATE public.maintenance_results`,state('42501'));
      await assert.rejects(runtime.$executeRaw`CREATE TABLE public.work_result_unapproved(id int)`,state('42501'));
      await assert.rejects(runtime.$executeRaw`UPDATE public.permissions SET permission_name='tamper' WHERE false`,state('42501'));
      for(const role of ['anon','authenticated','service_role','ips_qr_backfill_v1','ips_security_provisioner_v1']) {
        const c=f.connect(role);await assert.rejects(c.$queryRaw`SELECT * FROM public.maintenance_results`,state('42501'));
        await assert.rejects(c.$queryRaw`SELECT nextval('public.maintenance_results_id_seq')`,state('42501'));
      }
      const [fn]=await owner.$queryRaw`SELECT p.prosecdef,pg_get_userbyid(p.proowner) AS owner,has_function_privilege('ips_app_runtime_v1',p.oid,'EXECUTE') AS runtime_execute FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='maintenance_work_write_guard'`;
      assert.deepEqual(fn,{prosecdef:false,owner:'ips_migration_owner_v1',runtime_execute:false});
    });
    await check('Technical failure rolls back Result, Resolution, Work version and Audit together',async()=>{
      const w=await work(await inspection()),beforeVersion=w.lock_version;
      await assert.rejects(runtime.$transaction(async tx=>{
        const a=await insert(tx,'maintenance_results',result(w,'rollback-source'));
        const b=await insert(tx,'maintenance_results',result(w,'rollback-partial'));
        await insert(tx,'maintenance_result_resolutions',{work_id:w.id,source_result_id:a.id,resolving_result_id:b.id,disposition:'PARTIAL',evidence:'Synthetic',remaining:'Open'});
        await tx.$executeRaw`UPDATE public.maintenance_works SET due_date=DATE '2027-01-03' WHERE id=${w.id}`;
        await insert(tx,'maintenance_audit_logs',{asset_id:w.asset_id,entity_type:'WORK',entity_id:w.id,action:'CREATE_CONDITION_WORK',actor_id:f.f.user});
        await tx.$executeRaw`SELECT 1/0`;
      }),state('22012'));
      assert.equal((await runtime.$queryRaw`SELECT count(*)::int AS n FROM public.maintenance_results WHERE work_id=${w.id}`)[0].n,0);
      assert.equal((await runtime.$queryRaw`SELECT lock_version FROM public.maintenance_works WHERE id=${w.id}`)[0].lock_version,beforeVersion);
      assert.equal((await runtime.$queryRaw`SELECT count(*)::int AS n FROM public.maintenance_audit_logs WHERE entity_type='WORK' AND entity_id=${w.id}`)[0].n,0);
    });
    await check('PERIODIC Result/Work/Period completion storage commits or rolls back as one transaction',async()=>{
      const {w,period,plan}=await periodic();
      await runtime.$executeRaw`UPDATE public.maintenance_works SET status='ASSIGNED',assigned_to=${f.f.user},assigned_by=${f.f.user},assigned_at=clock_timestamp() WHERE id=${w.id}`;
      await runtime.$executeRaw`UPDATE public.maintenance_works SET status='IN_PROGRESS',started_at=clock_timestamp() WHERE id=${w.id}`;
      const complete=async(tx,key,fail)=>{
        await insert(tx,'maintenance_results',result(w,key,'PASSED'));
        await tx.$executeRaw`UPDATE public.maintenance_works SET status='COMPLETED',completed_at=clock_timestamp(),updated_at=clock_timestamp() WHERE id=${w.id} AND status='IN_PROGRESS'`;
        await tx.$executeRaw`UPDATE public.maintenance_periods SET status='COMPLETED',completed_at=clock_timestamp(),updated_at=clock_timestamp() WHERE id=${period.id} AND status='OPEN'`;
        await insert(tx,'maintenance_audit_logs',{asset_id:w.asset_id,plan_id:plan.id,entity_type:'WORK',entity_id:w.id,action:'COMPLETE_WORK',actor_id:f.f.user});
        if(fail)await tx.$queryRaw`SELECT 1/0`;
      };
      await assert.rejects(runtime.$transaction(tx=>complete(tx,'atomic-fail',true)),state('22012'));
      assert.equal((await runtime.$queryRaw`SELECT status FROM public.maintenance_works WHERE id=${w.id}`)[0].status,'IN_PROGRESS');
      assert.equal((await runtime.$queryRaw`SELECT status FROM public.maintenance_periods WHERE id=${period.id}`)[0].status,'OPEN');
      assert.equal((await runtime.$queryRaw`SELECT count(*)::int AS n FROM public.maintenance_results WHERE work_id=${w.id}`)[0].n,0);
      await runtime.$transaction(tx=>complete(tx,'atomic-pass',false));
      assert.equal((await runtime.$queryRaw`SELECT status FROM public.maintenance_works WHERE id=${w.id}`)[0].status,'COMPLETED');
      assert.equal((await runtime.$queryRaw`SELECT status FROM public.maintenance_periods WHERE id=${period.id}`)[0].status,'COMPLETED');
      const before=await runtime.$queryRaw`SELECT completed_at FROM public.maintenance_periods WHERE id=${period.id}`;
      assert.equal(await runtime.$executeRaw`UPDATE public.maintenance_periods SET completed_at=clock_timestamp() WHERE id=${period.id}`,0);
      assert.deepEqual(await runtime.$queryRaw`SELECT completed_at FROM public.maintenance_periods WHERE id=${period.id}`,before);
    });
    await check('Exact history/checksum drift rejects before acceptance',async()=>{
      await assert.rejects(owner.$transaction(async tx=>{await tx.$executeRaw`UPDATE public._prisma_migrations SET checksum='invalid' WHERE migration_name=${WORK_RESULT_MIGRATION}`;await inspectWorkResultHistory(tx,loadWorkResultMigrationPlan(root));}),e=>e.code==='HISTORY_CONFLICT');
    });
  } finally {report.cleanup=await f.close();save();}
});

test('Nine Work/Result permission ceilings and provisioning agree; global SELF is unchanged',()=>{
  const rules={'maintenance.work.read':['NVKT','NVQLTS','NQL','NPT'],'maintenance.inspection.create':['NVKT'],'maintenance.work.create':['NVKT'],
    'maintenance.work.assign':['NVQLTS'],'maintenance.work.cancel':['NVQLTS'],'maintenance.work.replace':['NVQLTS'],
    'maintenance.work.execute':['NVKT'],'maintenance.result.create':['NVKT'],'maintenance.condition.update':['NVKT']};
  for(const [permission,roles]of Object.entries(rules))for(const role of ['NVKT','NVQLTS','ASSET_MANAGER','NQL','NPT','ADMIN','UNKNOWN'])for(const scope of ['ALL','SELF','LOCATION','LOCATION_TREE','DEPARTMENT','DEPARTMENT_TREE']){
    const canonical=role==='ASSET_MANAGER'?'NVQLTS':role,allowed=roles.includes(canonical)&&(role!=='NPT'||scope==='SELF');
    assert.equal(isRoleGrantAllowed(role,permission,scope),allowed,`${role}:${permission}:${scope}`);assert.ok(CODES.includes(permission));
    const input={authUserId:'11111111-1111-4111-8111-111111111111',roleCode:role,roleName:'Synthetic',grants:[{permission,scope,...(scope.startsWith('LOCATION')?{locationId:'1'}:{}),...(scope.startsWith('DEPARTMENT')?{departmentId:'1'}:{})}]};
    if(allowed)assert.doesNotThrow(()=>validateProvision(input));else assert.throws(()=>validateProvision(input));
  }
  const self=compileScopes(13n,{all:false,self:true,departments:[],locations:[]});assert.equal(matches({custodianId:13n},self.assets),true);assert.equal(matches({custodianId:14n},self.assets),false);
});

test('Prisma schema validates and client generates only in owned temporary output',()=>{
  const dir=mkdtempSync(join(tmpdir(),'ips-work-result-prisma-')),link=join(dir,'node_modules');let linked=false;
  try {
    symlinkSync(join(root,'node_modules'),link,'junction');linked=true;
    writeFileSync(join(dir,'package.json'),'{"private":true}\n');
    writeFileSync(join(dir,'schema.prisma'),readFileSync('prisma/schema.prisma','utf8').replace('provider = "prisma-client-js"','provider = "prisma-client-js"\n  output = "./client"'));
    for(const command of ['validate','generate']){
      const r=spawnSync(process.execPath,[require.resolve('prisma/build/index.js'),command,'--schema',join(dir,'schema.prisma')],{cwd:dir,env:{...cleanEnv(),DATABASE_URL:'postgresql://unused@127.0.0.1:1/unused'},encoding:'utf8',windowsHide:true,timeout:90000});
      assert.equal(r.status,0,r.stderr);report.commands.push({command:'prisma '+command+' --schema <owned-temp>',exit:r.status});
    }
  } finally {if(linked)unlinkSync(link);rmSync(dir,{recursive:true,force:true,maxRetries:10,retryDelay:100});if(report.checks.length)save();}
});
