import '../allocation/register.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PrismaClient} from '@prisma/client';
import {spawnSync} from 'node:child_process';
import {writeFileSync,existsSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve,sep} from 'node:path';
import {createRequire} from 'node:module';
import {isolatedQrUrls} from './fixture.mjs';
import {readSecurityProfile,APPLICATION_TABLES} from '../../scripts/inspect-database-security-profile.mjs';
import {readQrCatalog,fingerprintQrCatalog} from '../../prisma/qr-catalog.mjs';
import {verifyProposedQrProfile} from '../../scripts/verify-proposed-qr-runtime-profile.mjs';
const require=createRequire(import.meta.url);
const {requireQrReadAuthorization}=require('../../src/modules/asset-qr/qr.policy.ts');
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const evidence=process.env.SPRINT5_EVIDENCE_DIR??'docs/reports/evidence/SPRINT-5-FINAL-READINESS';
async function snapshot(db){
  const tables={};for(const t of APPLICATION_TABLES)tables[t]=await db.$queryRawUnsafe(`SELECT to_jsonb(t) AS row FROM public.${t} t ORDER BY id`);
  tables.auth=await db.$queryRaw`SELECT id::text FROM auth.users ORDER BY id`;
  const profile=await readSecurityProfile(db),sequences=await db.$queryRaw`SELECT to_jsonb(s) AS row FROM pg_sequences s WHERE schemaname='public' ORDER BY sequencename`;
  return {dataHash:hash(tables),securityHash:hash(profile),sequenceHash:hash(sequences),catalog:fingerprintQrCatalog(await readQrCatalog(db))};
}
test('Physical recovery retains exact catalog, all application/auth data, roles, sequence ACL/state and non-owner runtime',{
  skip:!process.env.SPRINT5_TEST_DATABASE_URL&&'Requires explicit dedicated localhost cluster',timeout:180000
},async()=>{
  const urls=isolatedQrUrls();assert.equal(new URL(urls.admin).port,'54324');
  const primary=new PrismaClient({datasourceUrl:urls.admin});
  const parent=resolve('archive/qr-physical-recovery'),destination=resolve(parent,`run-${Date.now()}`);
  assert.ok(destination.startsWith(parent+sep)&&!existsSync(destination));let started=false,clone,runtime;
  mkdirSync(parent,{recursive:true});
  const run=(name,program,args)=>{
    const r=spawnSync(resolve(`archive/qr-postgres/pgsql/bin/${program}.exe`),args,{encoding:'utf8',maxBuffer:8*1024*1024,
      ...(program==='pg_ctl'&&args[0]==='start'?{stdio:'ignore'}:{})});
    writeFileSync(`${evidence}/${name}.txt`,`${r.stdout??''}${r.stderr??''}\nEXIT_CODE=${r.status}\n`);
    assert.equal(r.status,0,`${name} failed; inspect isolated evidence`);return r;
  };
  try{
    const [location]=await primary.$queryRaw`SELECT current_setting('data_directory') AS path`;
    assert.equal(resolve(location.path),resolve('archive/qr-postgres/data'));
    const external=await primary.$queryRaw`SELECT spcname FROM pg_tablespace WHERE pg_tablespace_location(oid)<>''`;
    assert.equal(external.length,0,'No external tablespace may be overwritten');
    const before=await snapshot(primary);assert.equal((await verifyProposedQrProfile(primary)).pass,true);
    run('physical-basebackup','pg_basebackup',['-h','127.0.0.1','-p','54324','-U','qr_admin','-D',destination,'-Fp','-Xs','-c','fast']);
    run('physical-verifybackup','pg_verifybackup',[destination]);
    run('physical-start','pg_ctl',['start','-D',destination,'-l',resolve(parent,`restore-${Date.now()}.log`),'-o','-h 127.0.0.1 -p 54325','-w']);started=true;
    clone=new PrismaClient({datasourceUrl:urls.admin.replace(':54324/',':54325/')});
    runtime=new PrismaClient({datasourceUrl:urls.runtime.replace(':54324/',':54325/')});
    const [actual]=await clone.$queryRaw`SELECT current_setting('data_directory') AS path,inet_server_port() AS port`;
    assert.equal(resolve(actual.path),destination);assert.equal(actual.port,54325);
    const after=await snapshot(clone);assert.deepEqual(after,before);
    assert.deepEqual(await snapshot(primary),before,'No concurrent writer may invalidate the comparison');
    assert.equal((await verifyProposedQrProfile(clone)).pass,true);
    const [role]=await runtime.$queryRaw`SELECT r.rolsuper,r.rolbypassrls,
      has_schema_privilege(current_user,'public','CREATE') AS ddl,
      EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND pg_has_role(current_user,c.relowner,'USAGE')) AS owns
      FROM pg_roles r WHERE rolname=current_user`;
    assert.ok(Object.values(role).every(v=>v===false));
    await assert.rejects(runtime.$executeRaw`UPDATE public.permissions SET id=id`,e=>e.code==='P2010'&&e.meta?.code==='42501');
    const users=await runtime.user.findMany({select:{id:true}});let authorized=false;
    for(const user of users){try{const auth=await requireQrReadAuthorization(user.id,runtime);assert.equal(auth.permission,'asset.qr.read');authorized=true;break;}catch(e){if(e.statusCode!==403)throw e;}}
    assert.equal(authorized,true);assert.ok(await runtime.asset.count());
    writeFileSync(`${evidence}/physical-recovery.json`,JSON.stringify({pass:true,method:'pg_basebackup -Fp -Xs + pg_verifybackup + separate localhost:54325',
      before,after,role,authorizationRevalidated:true,sharedDatabaseAccess:false,
      limitation:'Local PostgreSQL 17 only; provider-managed Supabase PITR, external Auth, retention and production RTO/RPO still require approval/rehearsal.'},null,2)+'\n');
  }finally{
    await runtime?.$disconnect();await clone?.$disconnect();await primary.$disconnect();
    if(started)run('physical-stop','pg_ctl',['stop','-D',destination,'-m','fast','-w']);
    // Retain the isolated backup in ignored archive for inspection; never remove primary data.
  }
});
