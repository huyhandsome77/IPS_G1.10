import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PrismaClient} from '@prisma/client';
import {writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {isolatedQrUrls} from './fixture.mjs';
import {verifyProposedQrProfile} from '../../scripts/verify-proposed-qr-runtime-profile.mjs';
import {inspectQrHistory,loadQrMigrationPlan} from '../../prisma/qr-deployment-safety.mjs';
import {backfillAssetQr} from '../../scripts/backfill-asset-qr.mjs';

// Explicit disposable-local rehearsal adapter only. No production CLI accepts this callback.
async function localProposalGate(db,count){
  const [endpoint]=await db.$queryRaw`SELECT current_database() AS db,host(inet_server_addr()) AS host,inet_server_port() AS port`;
  assert.deepEqual(endpoint,{db:'ips_sprint3_test',host:'127.0.0.1',port:54324});
  assert.equal(count,9,'No implicit acceptance of an unreviewed #8 maintenance profile');
  const profile=await verifyProposedQrProfile(db);assert.equal(profile.approved,false);assert.equal(profile.pass,true,JSON.stringify(profile.errors));
}
test('Local proposed profile preflight and backfill enforce history, structure and role policies without changing production gate',{
  skip:!process.env.SPRINT5_TEST_DATABASE_URL&&'Requires dedicated localhost profile',timeout:60000
},async()=>{
  const urls=isolatedQrUrls(),db=new PrismaClient({datasourceUrl:urls.admin});
  const backfill=new PrismaClient({datasourceUrl:urls.runtime.replace('ips_app_runtime_v1','ips_qr_backfill_v1')});
  try{
    const [path]=await db.$queryRaw`SELECT current_setting('data_directory') AS path`;
    assert.equal(resolve(path.path),resolve('archive/qr-postgres/data'));
    const plan=loadQrMigrationPlan(process.cwd());
    await assert.rejects(inspectQrHistory(db,plan,true),{code:'CATALOG_DRIFT'});
    const preflight=await inspectQrHistory(db,plan,true,localProposalGate);assert.deepEqual(preflight.pending,[]);
    const dry=await backfillAssetQr(backfill),applied=await backfillAssetQr(backfill,{apply:true}),rerun=await backfillAssetQr(backfill,{apply:true});
    assert.equal(dry.inserted,0);assert.equal(applied.errors,0);assert.equal(applied.missingAfter,0);assert.equal(rerun.inserted,0);assert.equal(rerun.errors,0);
    await db.$executeRawUnsafe('CREATE POLICY final_unreviewed ON public.assets FOR SELECT TO ips_app_runtime_v1 USING(true)');
    try{await assert.rejects(inspectQrHistory(db,plan,true,localProposalGate));}
    finally{await db.$executeRawUnsafe('DROP POLICY final_unreviewed ON public.assets');}
    await assert.rejects(inspectQrHistory(db,plan,true),{code:'CATALOG_DRIFT'});
    const dir=process.env.SPRINT5_EVIDENCE_DIR??'docs/reports/evidence/SPRINT-5-FINAL-READINESS';
    writeFileSync(`${dir}/proposed-profile-compatibility.json`,JSON.stringify({pass:true,localOnly:true,approval:false,
      preflight,dry,applied,rerun,unexpectedPolicyRejected:true,productionGateUnchanged:true,
      limitations:['No approved #8 maintenance manifest','No shared/production CLI profile support before approval']},null,2)+'\n');
  }finally{await backfill.$disconnect();await db.$disconnect();}
});
