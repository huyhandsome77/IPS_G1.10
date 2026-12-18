import '../allocation/register.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { PrismaClient } from '@prisma/client';
import { writeFileSync } from 'node:fs';
import { isolatedQrUrls,qrFixture } from './fixture.mjs';
import { verifyProposedQrProfile } from '../../scripts/verify-proposed-qr-runtime-profile.mjs';
import { provision } from '../../scripts/security-provision.mjs';
import { backfillAssetQr } from '../../scripts/backfill-asset-qr.mjs';
import { loadQrMigrationPlan,inspectQrHistory } from '../../prisma/qr-deployment-safety.mjs';
const require=createRequire(import.meta.url);
const evidenceDir=process.env.SPRINT5_EVIDENCE_DIR??'docs/reports/evidence/SPRINT-5-READINESS';
const { requireQrReadAuthorization }=require('../../src/modules/asset-qr/qr.policy.ts');
const denied=e=>e.code==='P2010'&&String(e.meta?.code)==='42501';
test('Proposed runtime profile: least privilege, separate tooling and unchanged catalog gate',{
  skip:!process.env.SPRINT5_TEST_DATABASE_URL&&'Requires explicit isolated local DB',timeout:120000
},async t=>{
  const urls=isolatedQrUrls(),f=await qrFixture(urls);
  const forRole=role=>new PrismaClient({datasourceUrl:urls.runtime.replace('ips_app_runtime_v1',role)});
  const provisioner=forRole('ips_security_provisioner_v1'),backfill=forRole('ips_qr_backfill_v1');
  try {
    await t.test('manifest matches exact proposed policies, role ceilings, column/sequence/function ACLs and structural baseline',async()=>{
      const result=await verifyProposedQrProfile(f.db);assert.equal(result.pass,true,JSON.stringify(result));
      writeFileSync(`${evidenceDir}/local-profile-verification.json`,JSON.stringify(result,null,2)+'\n');
    });
    await t.test('runtime cannot own tables, inherit roles, create schema/tables/temp tables or administer roles',async()=>{
      const [role]=await f.runtime.$queryRaw`SELECT r.rolsuper,r.rolbypassrls,r.rolcreatedb,r.rolcreaterole,r.rolinherit,
        has_schema_privilege(current_user,'public','CREATE') AS ddl,
        has_database_privilege(current_user,current_database(),'TEMP') AS temp,
        EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
          WHERE n.nspname='public' AND pg_has_role(current_user,c.relowner,'USAGE')) AS owns
        FROM pg_roles r WHERE rolname=current_user`;
      assert.ok(Object.values(role).every(v=>v===false),JSON.stringify(role));
      for(const sql of ['CREATE TABLE public.ips_should_not_exist(id int)','CREATE TEMP TABLE ips_should_not_exist(id int)',
        'CREATE ROLE ips_should_not_exist','ALTER TABLE public.assets DISABLE ROW LEVEL SECURITY','SET ROLE ips_migration_owner_v1'])
        await assert.rejects(f.runtime.$executeRawUnsafe(sql),denied);
    });
    await t.test('FOR SHARE works on every RBAC table and users; UPDATE id=id and all RBAC DML are denied',async()=>{
      for(const table of ['users','roles','permissions','user_roles','role_permissions','permission_scope_grants']) {
        const rows=await f.runtime.$queryRawUnsafe(`SELECT id FROM public.${table} LIMIT 1 FOR SHARE`);assert.ok(rows.length);
        await assert.rejects(f.runtime.$executeRawUnsafe(`UPDATE public.${table} SET id=id WHERE id=$1`,rows[0].id),denied);
        await assert.rejects(f.runtime.$executeRawUnsafe(`DELETE FROM public.${table} WHERE id=$1`,rows[0].id),denied);
      }
      await assert.rejects(f.runtime.$executeRaw`INSERT INTO public.permissions(permission_code,permission_name) VALUES('asset.attack','attack')`,denied);
      await assert.rejects(f.runtime.$executeRaw`TRUNCATE public.asset_histories`,denied);
    });
    await t.test('anon/authenticated cannot SELECT, INSERT, UPDATE, DELETE, TRUNCATE or call QR helper',async()=>{
      for(const client of ['anon','authenticated']) for(const sql of ['SELECT * FROM public.assets','SELECT * FROM public.asset_qr_codes',
        'UPDATE public.roles SET id=id','DELETE FROM public.asset_histories','TRUNCATE public.assets CASCADE',
        "SELECT * FROM public.insert_asset_qr_code(1,'00000000-0000-4000-8000-000000000003'::uuid)",
        "INSERT INTO public.asset_qr_codes(asset_id,token) VALUES(1,'00000000-0000-4000-8000-000000000003'::uuid)"])
        await assert.rejects(f.db.$transaction(async tx=>{await tx.$executeRawUnsafe(`SET LOCAL ROLE ${client}`);await tx.$queryRawUnsafe(sql);}),denied);
    });
    await t.test('dedicated provisioner links identity, provisions only approved LOCATION QR, reruns without duplicates and cannot write assets',async()=>{
      const actor=await f.actor('provision-only',['asset.read']);
      await f.db.user.update({where:{id:actor.id},data:{authUserId:null}});
      const input={userId:actor.id.toString(),authUserId:actor.authUserId,roleCode:'NVQLTS',roleName:'Manager',
        grants:[{permission:'asset.qr.read',scope:'LOCATION',locationId:f.room.id.toString()}]};
      const apply=()=>provisioner.$transaction(async tx=>{await tx.$queryRaw`SELECT id FROM public.users WHERE id=${actor.id} FOR UPDATE`;await provision(tx,structuredClone(input));});
      await apply();const before=await f.db.permissionScopeGrant.findMany({where:{userRole:{userId:actor.id}}});
      await apply();assert.deepEqual(await f.db.permissionScopeGrant.findMany({where:{userRole:{userId:actor.id}}}),before);
      assert.equal((await f.db.user.findUniqueOrThrow({where:{id:actor.id}})).authUserId,actor.authUserId);
      assert.equal((await requireQrReadAuthorization(actor.id,f.runtime)).permission,'asset.qr.read');
      await assert.rejects(provisioner.$executeRaw`UPDATE public.assets SET asset_name=asset_name`,denied);
      await assert.rejects(provisioner.$executeRaw`DELETE FROM public.permission_scope_grants`,denied);
    });
    await t.test('dedicated backfill dry-run/apply/rerun preserves business rows and never gains asset/RBAC write privileges',async()=>{
      await f.asset('backfill-role');
      const before=await f.db.$queryRaw`SELECT to_jsonb(a) AS row FROM public.assets a ORDER BY id`;
      const dry=await backfillAssetQr(backfill);assert.equal(dry.inserted,0);assert.ok(dry.missing>0);
      const applied=await backfillAssetQr(backfill,{apply:true});assert.equal(applied.errors,0);assert.equal(applied.missingAfter,0);
      assert.equal((await backfillAssetQr(backfill,{apply:true})).inserted,0);
      assert.deepEqual(await f.db.$queryRaw`SELECT to_jsonb(a) AS row FROM public.assets a ORDER BY id`,before);
      for(const sql of ['UPDATE public.assets SET id=id','UPDATE public.assets SET asset_name=asset_name','SELECT * FROM public.permissions',
        'DELETE FROM public.asset_qr_codes','UPDATE public.asset_qr_codes SET token=token'])
        await assert.rejects(backfill.$queryRawUnsafe(sql),denied);
      writeFileSync(`${evidenceDir}/profile-backfill.json`,JSON.stringify({dry,applied,rerunInserted:0},null,2)+'\n');
    });
    await t.test('existing production preflight still refuses proposed RLS; it is never auto-approved',async()=>{
      await assert.rejects(inspectQrHistory(f.db,loadQrMigrationPlan(process.cwd())),{code:'CATALOG_DRIFT'});
    });
    await t.test('proposed verifier detects extra policies and sequence privileges, then returns to original manifest',async()=>{
      await f.db.$executeRawUnsafe('GRANT SELECT ON SEQUENCE public.assets_id_seq TO ips_app_runtime_v1');
      try{assert.ok((await verifyProposedQrProfile(f.db)).errors.includes('sequences:ips_app_runtime_v1'));}
      finally{await f.db.$executeRawUnsafe('REVOKE SELECT ON SEQUENCE public.assets_id_seq FROM ips_app_runtime_v1');}
      await f.db.$executeRawUnsafe('CREATE POLICY unreviewed_policy ON public.assets FOR SELECT TO ips_app_runtime_v1 USING(true)');
      try{assert.ok((await verifyProposedQrProfile(f.db)).errors.includes('policies'));}
      finally{await f.db.$executeRawUnsafe('DROP POLICY unreviewed_policy ON public.assets');}
      assert.equal((await verifyProposedQrProfile(f.db)).pass,true);
    });
  }finally{await provisioner.$disconnect();await backfill.$disconnect();await f.close();}
});
