import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,existsSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve,sep} from 'node:path';
import {packageRuntimeArtifact} from '../../scripts/package-runtime-artifact.mjs';
function fixture(run){const root=mkdtempSync(join(tmpdir(),'ips-artifact-boundary-'));try{
  const source=join(root,'source');mkdirSync(source);writeFileSync(join(source,'server.js'),'console.log("fixture")');return run(root,source);
}finally{if(!resolve(root).startsWith(resolve(tmpdir())+sep))throw Error('Unsafe cleanup');rmSync(root,{recursive:true,force:true});}}
test('runtime packaging removes environment files at all depths and inventories physical files',()=>fixture((root,source)=>{
  writeFileSync(join(source,'.env'),'FIXTURE=not-a-credential');mkdirSync(join(source,'nested'));writeFileSync(join(source,'nested','.env.local'),'FIXTURE=placeholder');
  const result=packageRuntimeArtifact(source,join(root,'out'));
  assert.ok(!existsSync(join(root,'out','.env')));assert.ok(!existsSync(join(root,'out','nested','.env.local')));
  assert.ok(result.manifest.files.some(f=>f.path==='server.js'&&f.sha256.length===64));
}));
test('runtime packaging rejects CLI/config dependencies in hashed nested node_modules copies',()=>fixture((root,source)=>{
  const nested=join(source,'.next-standalone-review','node_modules','config-hash');mkdirSync(nested,{recursive:true});
  writeFileSync(join(nested,'package.json'),JSON.stringify({name:'@prisma/config',version:'6.19.3'}));
  assert.throws(()=>packageRuntimeArtifact(source,join(root,'out')),/denied tooling/);
}));
test('runtime packaging refuses to overwrite a destination',()=>fixture((root,source)=>{
  mkdirSync(join(root,'out'));assert.throws(()=>packageRuntimeArtifact(source,join(root,'out')),/new independent destination/);
}));
