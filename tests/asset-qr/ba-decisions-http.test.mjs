import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {qrHttpFixture} from './http.fixture.mjs';

test('G1GO-90 BA decisions: RETIRED lookup, labels, 05.4 integration and business boundaries',{
  skip:!process.env.SPRINT5_TEST_DATABASE_URL&&'Requires explicit isolated PostgreSQL and production build',timeout:120000
},async t=>{
  const f=await qrHttpFixture(),{api}=f;
  try{
    const created=await api('/api/assets',{method:'POST',body:{modelId:f.model.id.toString(),assetCode:`${f.marker}-retired`,assetName:'Retired BA asset'}});
    assert.equal(created.status,201);const asset=created.json.data,qr=asset.qr;
    const reader=await f.actor('ba-reader',['asset.read']);
    const qrOnly=await f.actor('ba-qr-only',['asset.qr.read']);
    const outside=await f.actor('ba-outside',['asset.read','asset.qr.read'],'NVQLTS','DEPARTMENT',{departmentId:f.department.id});
    const before=await f.db.assetQrCode.findUniqueOrThrow({where:{assetId:BigInt(asset.id)}});
    await t.test('BA04-01 transition to RETIRED preserves existing UUID and QR row',async()=>{
      await f.db.asset.update({where:{id:BigInt(asset.id)},data:{lifecycleStatus:'RETIRED'}});
      assert.deepEqual(await f.db.assetQrCode.findUniqueOrThrow({where:{assetId:BigInt(asset.id)}}),before);
    });
    await t.test('BA04-02 and BA02 RETIRED resolve 200 then FR01 by assetId supplies 05.4 basic information',async()=>{
      const result=await api(`/api/qr/${qr.token}`,{actor:reader});assert.equal(result.status,200);
      assert.deepEqual(result.json.data,{assetId:asset.id,assetCode:asset.assetCode});
      const detail=await api(`/api/assets/${result.json.data.assetId}`,{actor:reader});assert.equal(detail.status,200);
      assert.equal(detail.json.data.id,asset.id);assert.equal(detail.json.data.assetCode,asset.assetCode);
      assert.equal(detail.json.data.assetName,'Retired BA asset');assert.equal(detail.json.data.lifecycleStatus,'RETIRED');
      assert.equal(detail.json.data.qr,undefined);
    });
    await t.test('BA04-03 RETIRED outside current scope returns 404 for resolve and labels',async()=>{
      assert.equal((await api(`/api/qr/${qr.token}`,{actor:outside})).status,404);
      for(const suffix of ['qr','qr/image?format=png','qr/image?format=svg'])
        assert.equal((await api(`/api/assets/${asset.id}/${suffix}`,{actor:outside})).status,404);
    });
    await t.test('BA04-04 RETIRED without asset.read returns 403 even with label permission',async()=>{
      assert.equal((await api(`/api/qr/${qr.token}`,{actor:qrOnly})).status,403);
      assert.equal((await api(`/api/assets/${asset.id}/qr`,{actor:qrOnly})).status,403);
    });
    await t.test('BA04-05 RETIRED metadata and actual PNG/SVG succeed with both permissions; reprint never changes QR',async()=>{
      for(const suffix of ['qr','qr/image?format=png','qr/image?format=svg&download=true']){
        const r=await api(`/api/assets/${asset.id}/${suffix}`);assert.equal(r.status,200);
        assert.match(r.response.headers.get('cache-control'),/private.*no-store/);
        if(suffix.includes('png')){assert.equal(r.buffer.subarray(1,4).toString(),'PNG');assert.equal(r.buffer.readUInt32BE(16),512);}
        else if(suffix.includes('svg'))assert.match(r.buffer.toString(),/<svg/);
        else assert.equal(r.json.data.token,qr.token);
      }
      assert.deepEqual(await f.db.assetQrCode.findUniqueOrThrow({where:{assetId:BigInt(asset.id)}}),before);
      assert.equal(await f.db.assetQrCode.count({where:{assetId:BigInt(asset.id)}}),1);
    });
    await t.test('BA04-06 missing QR on RETIRED is not created by scan, metadata or image',async()=>{
      const missing=await f.asset('retired-no-qr',{lifecycleStatus:'RETIRED'});
      for(const suffix of ['qr','qr/image?format=png','qr/image?format=svg'])assert.equal((await api(`/api/assets/${missing.id}/${suffix}`)).status,404);
      assert.equal((await api(`/api/qr/${randomUUID()}`,{actor:reader})).status,404);
      assert.equal(await f.db.assetQrCode.count({where:{assetId:missing.id}}),0);
    });
    await t.test('BA04-07 scan grants no FR02/FR03 rights and UUID is not a Bearer access token',async()=>{
      for(const path of ['/api/allocations','/api/transfers']){
        assert.equal((await api(path,{method:'POST',actor:reader,body:{}})).status,403);
        assert.equal((await api(path,{method:'POST',token:qr.token,body:{}})).status,401);
      }
      assert.equal((await api(`/api/assets/${asset.id}/qr`,{actor:reader})).status,403);
    });
    await t.test('BA04-08 soft-deleted RETIRED is 404 even with both permissions and never rotates UUID',async()=>{
      await f.db.asset.update({where:{id:BigInt(asset.id)},data:{deletedAt:new Date()}});
      for(const path of [`/api/qr/${qr.token}`,`/api/assets/${asset.id}`,`/api/assets/${asset.id}/qr`,
        `/api/assets/${asset.id}/qr/image?format=png`,`/api/assets/${asset.id}/qr/image?format=svg`])assert.equal((await api(path)).status,404);
      assert.deepEqual(await f.db.assetQrCode.findUniqueOrThrow({where:{assetId:BigInt(asset.id)}}),before);
    });
  }finally{await f.close();}
});
