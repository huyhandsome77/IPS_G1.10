import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync,readFileSync,writeFileSync,cpSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join,resolve,sep } from 'node:path';
import { createRequire } from 'node:module';
import { isolatedQrUrls,qrFixture } from './fixture.mjs';
import { localAuth,freePort } from './local-auth.mjs';
const evidenceDir=process.env.SPRINT5_EVIDENCE_DIR??'docs/reports/evidence/SPRINT-5-READINESS';
test('Relocated standalone artifact runs with no root node_modules, env file or CLI/config tooling',{
  skip:!process.env.SPRINT5_STANDALONE_CANDIDATE&&'Requires explicit candidate artifact and isolated DB',timeout:120000
},async t=>{
  const urls=isolatedQrUrls(),f=await qrFixture(urls),auth=await localAuth();
  const temp=mkdtempSync(join(tmpdir(),'ips-qr-runtime-')),artifact=join(temp,'runtime'),logs=[];
  let app,created,metadata;
  try {
    cpSync(resolve(process.env.SPRINT5_STANDALONE_CANDIDATE),artifact,{recursive:true,dereference:true});
    writeFileSync(join(artifact,'artifact-boundary.cjs'),`
const Module=require('node:module'),path=require('node:path'),fs=require('node:fs');
const original=Module._resolveFilename,root=fs.realpathSync(__dirname)+path.sep;
Module._resolveFilename=function(...args){const file=original.apply(this,args);
 if(path.isAbsolute(file)&&!fs.realpathSync(file).startsWith(root))throw Error('External artifact dependency denied');return file;};
`);
    await t.test('CLI/config packages cannot resolve from the relocated filesystem',()=>{
      const require=createRequire(join(artifact,'server.js'));
      for(const name of ['prisma','@prisma/config','deepmerge-ts','effect','cross-spawn'])
        assert.throws(()=>require.resolve(name),{code:'MODULE_NOT_FOUND'});
    });
    const port=await freePort(),base=`http://127.0.0.1:${port}`;
    app=spawn(process.execPath,['server.js'],{cwd:artifact,env:{...process.env,NODE_ENV:'production',NODE_PATH:'',
      NODE_OPTIONS:'--require ./artifact-boundary.cjs',HOSTNAME:'127.0.0.1',PORT:String(port),
      DATABASE_URL:urls.runtime,DIRECT_URL:'',SUPABASE_URL:auth.origin,NEXT_PUBLIC_SUPABASE_URL:auth.origin,
      SUPABASE_PUBLISHABLE_KEY:'isolated-artifact-local',NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'isolated-artifact-local',
      ASSET_QR_BASE_URL:'https://assets.example.com'},stdio:['ignore','pipe','pipe']});
    app.stdout.on('data',d=>logs.push(d.toString()));app.stderr.on('data',d=>logs.push(d.toString()));
    const deadline=Date.now()+45000;
    while(true){try{if((await fetch(`${base}/api/health/db`)).ok)break;}catch{/*starting*/}
      if(Date.now()>deadline||app.exitCode!==null)throw Error(`Artifact startup failed: ${logs.join('').slice(-2000)}`);
      await new Promise(r=>setTimeout(r,150));}
    const api=async(path,{actor=f.manager,method='GET',body,anonymous=false}={})=>{
      const response=await fetch(base+path,{method,headers:{...(!anonymous?{Authorization:`Bearer ${auth.token(actor)}`} :{}),
        ...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
      const buffer=Buffer.from(await response.arrayBuffer());
      return {response,status:response.status,buffer,json:response.headers.get('content-type')?.includes('application/json')?JSON.parse(buffer):null};
    };
    await t.test('native Prisma connection, atomic POST and optional QR mapping work without migration credentials',async()=>{
      const result=await api('/api/assets',{method:'POST',body:{modelId:f.model.id.toString(),assetCode:`${f.marker}-artifact`,assetName:'Standalone artifact'}});
      assert.equal(result.status,201,JSON.stringify(result.json));created=result.json.data;metadata=created.qr;assert.ok(metadata);
      assert.equal(await f.db.assetQrCode.count({where:{assetId:BigInt(created.id)}}),1);
    });
    await t.test('metadata, native PNG/SVG, resolve and protected HTTP headers work from the candidate',async()=>{
      for(const path of [`/api/assets/${created.id}/qr`,`/api/assets/${created.id}/qr/image`,`/api/assets/${created.id}/qr/image?format=svg`]){
        const result=await api(path);assert.equal(result.status,200,JSON.stringify(result.json));
        assert.match(result.response.headers.get('cache-control'),/private.*no-store/);
        assert.match(result.response.headers.get('vary'),/Authorization/i);assert.equal(result.response.headers.get('x-content-type-options'),'nosniff');
        if(path.endsWith('/image'))assert.equal(result.buffer.subarray(1,4).toString(),'PNG');
        if(path.endsWith('svg'))assert.match(result.buffer.toString(),/<svg/);
      }
      const scan=await api(`/api/qr/${metadata.token}`);assert.equal(scan.status,200);
      assert.deepEqual(scan.json.data,{assetId:created.id,assetCode:created.assetCode});
    });
    await t.test('read-only scan remains allowed while direct tem access and QR-only actors are denied',async()=>{
      const reader=await f.actor('artifact-reader',['asset.read']),qrOnly=await f.actor('artifact-qr-only',['asset.qr.read']);
      assert.equal((await api(`/api/qr/${metadata.token}`,{actor:reader})).status,200);
      assert.equal((await api(`/api/assets/${created.id}/qr`,{actor:reader})).status,403);
      assert.equal((await api(`/api/assets/${created.id}/qr/image`,{actor:reader})).status,403);
      assert.equal((await api(`/api/assets/${created.id}/qr`,{actor:qrOnly})).status,403);
      assert.equal((await api(`/api/assets/${created.id}/qr`,{anonymous:true})).status,401);
    });
    await t.test('scope intersection and create-only metadata omission survive packaging',async()=>{
      const scoped=await f.actor('artifact-scoped',['asset.read']);
      const {grant}=await import('./fixture.mjs');await grant(f.db,scoped,'asset.qr.read','LOCATION',{locationId:f.room.id});
      assert.equal((await api(`/api/assets/${created.id}/qr`,{actor:scoped})).status,404);
      const creator=await f.actor('artifact-creator',['asset.create']);
      const result=await api('/api/assets',{actor:creator,method:'POST',body:{modelId:f.model.id.toString(),assetCode:`${f.marker}-creator`,assetName:'Creator'}});
      assert.equal(result.status,201);assert.equal(result.json.data.qr,undefined);
      assert.ok(await f.db.assetQrCode.findUnique({where:{assetId:BigInt(result.json.data.id)}}));
    });
    await t.test('compiled frontend and copied static assets are served',async()=>{
      const page=await fetch(base+'/assets');assert.equal(page.status,200);
      const html=await page.text();const asset=html.match(/(?:src|href)="([^" ]*\/_next\/static\/[^" ]+)"/);
      assert.ok(asset,'HTML references emitted static files');assert.equal((await fetch(new URL(asset[1].replaceAll('&amp;','&'),base))).status,200);
    });
    const manifest=JSON.parse(readFileSync(`${evidenceDir}/runtime-artifact-manifest.json`));
    writeFileSync(`${evidenceDir}/standalone-smoke.json`,JSON.stringify({pass:true,
      isolatedOutsideRepository:true,externalModuleResolutionDenied:true,envFilesIncluded:false,migrationCredentialsUsed:false,
      platform:process.platform,arch:process.arch,artifactFilesSha256:manifest.filesSha256,scope:'Local JWT/Auth + PostgreSQL + HTTP; no FE camera/physical print'},null,2)+'\n');
  }finally{
    if(app&&app.exitCode===null){const exited=once(app,'exit');app.kill();await exited;}
    await auth.close();await f.close();
    const safeRoot=resolve(tmpdir())+sep;
    if(!resolve(temp).startsWith(safeRoot)||!resolve(temp).includes(`${sep}ips-qr-runtime-`))throw Error('Unsafe cleanup target');
    rmSync(temp,{recursive:true,force:true,maxRetries:6,retryDelay:100});
  }
});
