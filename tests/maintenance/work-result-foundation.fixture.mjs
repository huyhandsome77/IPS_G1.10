// Reuses the reviewed PostgreSQL binaries/cluster primitives, never .env or live URLs.
import { writeFileSync, cpSync, mkdtempSync, rmSync, realpathSync } from 'node:fs';
import { join, dirname, basename, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { startCluster, database, psql, seed, migrate } from './fixture.mjs';
import { stageSource } from '../notifications/helpers.mjs';
import { renderQrRuntimeProfile } from '../../scripts/prepare-qr-runtime-profile.mjs';
import { notificationProfileExpectations } from '../../prisma/notification-deployment-safety.mjs';
import { verifyHistoricalRuntime, MAINTENANCE_MIGRATION, inspectMaintenanceHistory, loadMaintenanceMigrationPlan } from '../../prisma/maintenance-deployment-safety.mjs';
import { RESUME_MIGRATION, inspectResumeHistory, loadResumeMigrationPlan } from '../../prisma/maintenance-resume-deployment-safety.mjs';
import { renderMaintenanceRuntimeProfile } from '../../scripts/prepare-maintenance-runtime-profile.mjs';
import { prepareResumeRuntimeProfile } from '../../scripts/prepare-maintenance-resume-runtime-profile.mjs';
import { WORK_RESULT_MIGRATIONS, WORK_RESULT_NOTIFICATION_MIGRATION, WORK_RESULT_REPAIR_FINDING_MIGRATION } from '../../prisma/maintenance-work-result-deployment-safety.mjs';

const require=createRequire(import.meta.url);
export const root=realpathSync('.');
export const cleanEnv=()=>({...Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^(?:PG|DATABASE_URL$|DIRECT_URL$|SUPABASE_|PRISMA_|MAINTENANCE_|ASSET_QR_|NOTIFICATION_)/i.test(k))),CHECKPOINT_DISABLE:'1',PRISMA_HIDE_UPDATE_MESSAGE:'1'});
export function migrateWorkStage(target,count) {
  const dir=mkdtempSync(join(tmpdir(),'ips-work-result-migrate-'));
  try {
    cpSync('prisma/schema.prisma',join(dir,'schema.prisma'));
    for(const n of [...WORK_RESULT_MIGRATIONS, WORK_RESULT_NOTIFICATION_MIGRATION, WORK_RESULT_REPAIR_FINDING_MIGRATION].slice(0,count))
      cpSync(join('prisma/migrations',n),join(dir,'migrations',n),{recursive:true});
    cpSync('prisma/migrations/migration_lock.toml',join(dir,'migrations/migration_lock.toml'));
    writeFileSync(join(dir,'package.json'),'{"private":true}\n');
    const r=spawnSync(process.execPath,[require.resolve('prisma/build/index.js'),'migrate','deploy','--schema',join(dir,'schema.prisma')],{
      cwd:dir,env:{...cleanEnv(),DATABASE_URL:target.url.toString()},encoding:'utf8',windowsHide:true,timeout:90000});
    if(r.status!==0) throw Error('Owned stage migration failed: '+r.stderr);
    return {stage:count,exit:r.status};
  } finally { if(dirname(dir)!==tmpdir() || !basename(dir).startsWith('ips-work-result-migrate-')) throw Error('Unsafe temporary path');rmSync(dir,{recursive:true,force:true,maxRetries:30,retryDelay:200}); }
}
export async function workResultFixture() {
  const h=await startCluster(),clients=[],old=stageSource(10);
  const cleanup={userProcessesStopped:false};
  async function close() {
    await Promise.allSettled(clients.map(c=>c.$disconnect()));
    for(const name of h.databases) {
      if(!/^ips_maintenance_resume_work_result_[a-z0-9_]+$/.test(name)) throw Error('Unowned database');
      await h.admin.$executeRawUnsafe(`DROP DATABASE "${name}" WITH (FORCE)`);
    }
    await h.admin.$disconnect();
    const bin=join(root,'archive/qr-postgres/pgsql/bin/pg_ctl.exe');
    const stop=spawnSync(bin,['-D',h.directory,'-m','fast','-w','stop'],{windowsHide:true,encoding:'utf8',timeout:60000});
    cleanup.stopped=stop.status===0 && spawnSync(bin,['-D',h.directory,'status'],{windowsHide:true}).status===3;
    if(!cleanup.stopped || dirname(h.directory)!==h.base || dirname(resolve(h.base))!==join(root,'archive') || !basename(h.base).startsWith('maintenance-step02-')) throw Error('Unowned/still-running cleanup target');
    rmSync(h.base,{recursive:true,force:true,maxRetries:10,retryDelay:100});old.close();
    cleanup.databasesDropped=h.databases.size;cleanup.clusterRemoved=true;
    return cleanup;
  }
  try {
    const upgrade=await database(h,'resume_work_result_upgrade'),fresh=await database(h,'resume_work_result_fresh');clients.push(upgrade.db,fresh.db);
    migrate(upgrade,9);const qr=stageSource(9);
    try {const {sql,binding}=renderQrRuntimeProfile({count:9,root:qr.directory,adminRole:'maintenance_local_admin',target:{host:'127.0.0.1',port:'54329',database:upgrade.name,username:'maintenance_local_admin'}});psql(h,upgrade.name,`SET ips.qr_profile_target='${binding}';\n`+sql);} finally {qr.close();}
    migrate(upgrade,10);const {spec}=notificationProfileExpectations();
    psql(h,upgrade.name,`BEGIN;ALTER TABLE public.notifications OWNER TO ${spec.owner};GRANT SELECT,INSERT ON public.notifications TO ${spec.runtime};GRANT UPDATE(read_at) ON public.notifications TO ${spec.runtime};GRANT USAGE ON SEQUENCE public.notifications_id_seq TO ${spec.runtime};
      ${spec.policies.map(p=>`CREATE POLICY ${p.name} ON public.notifications FOR ${p.command} TO ${spec.runtime}${p.using===null?'':` USING (${p.using})`}${p.withCheck===null?'':` WITH CHECK (${p.withCheck})`};`).join('\n')}COMMIT;`);
    await verifyHistoricalRuntime(upgrade.db);
    for(const r of ['ips_app_runtime_v1','anon','authenticated','service_role','ips_qr_backfill_v1','ips_security_provisioner_v1']) await h.admin.$executeRawUnsafe(`ALTER ROLE ${r} LOGIN`);
    cpSync(join(root,'prisma/migrations',MAINTENANCE_MIGRATION),join(old.directory,'prisma/migrations',MAINTENANCE_MIGRATION),{recursive:true});
    migrate(upgrade,11);
    psql(h,upgrade.name,renderMaintenanceRuntimeProfile({database:upgrade.name,port:54329,dataDirectory:h.directory,adminRole:'maintenance_local_admin',root:old.directory}));
    await inspectMaintenanceHistory(upgrade.db,loadMaintenanceMigrationPlan(old.directory),{runtimeProfile:true});
    cpSync(join(root,'prisma/migrations',RESUME_MIGRATION),join(old.directory,'prisma/migrations',RESUME_MIGRATION),{recursive:true});
    migrateWorkStage(upgrade,12);
    const [{id}]=await h.admin.$queryRaw`SELECT system_identifier::text AS id FROM pg_control_system()`;
    const marker={database:upgrade.name,directory:h.directory,port:54329,systemIdentifier:id};
    writeFileSync(join(h.directory,'resume-review-owned.json'),JSON.stringify(marker));
    psql(h,upgrade.name,await prepareResumeRuntimeProfile({database:upgrade.name,port:54329,dataDirectory:h.directory,adminRole:'maintenance_local_admin',root:old.directory}));
    await inspectResumeHistory(upgrade.db,loadResumeMigrationPlan(old.directory),{runtimeProfile:true});
    writeFileSync(join(h.directory,'work-result-owned.json'),JSON.stringify(marker));
    const f=await seed(upgrade.db);
    function connect(role='ips_app_runtime_v1') {const c=upgrade.role(role);clients.push(c);return c;}
    return {h,upgrade,fresh,owner:upgrade.db,connect,f,close,migrate:count=>migrateWorkStage(upgrade,count),
      profileInput:{database:upgrade.name,port:54329,dataDirectory:h.directory,adminRole:'maintenance_local_admin'},
      psql:sql=>psql(h,upgrade.name,sql),cleanup};
  } catch(e) {await close();throw e;}
}
