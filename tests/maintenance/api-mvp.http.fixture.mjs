import {spawn,spawnSync} from 'node:child_process';
import {cpSync,mkdirSync,mkdtempSync,writeFileSync,readFileSync,symlinkSync,unlinkSync,rmSync,existsSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {fixture} from './bounded-metadata.fixture.mjs';
import {localAuth,freePort} from '../asset-qr/local-auth.mjs';

export async function httpFixture(){
 const f=await fixture();let auth,child,exited,appDirectory;const logs=[];
 try{
  auth=await localAuth();const root=resolve('.'),dir=mkdtempSync(join(root,'archive/maintenance-http-'));appDirectory=dir;mkdirSync(join(dir,'src/app/api'),{recursive:true});
  for(const p of ['src/modules','src/lib','src/app/api/_lib','src/app/api/maintenance']){mkdirSync(dirname(join(dir,p)),{recursive:true});cpSync(p,join(dir,p),{recursive:true});}
  symlinkSync(join(root,'node_modules'),join(dir,'node_modules'),'junction');
  writeFileSync(join(dir,'package.json'),'{"private":true}\n');writeFileSync(join(dir,'next.config.mjs'),'export default { cacheComponents:true, devIndicators:false };\n');
  writeFileSync(join(dir,'tsconfig.json'),JSON.stringify({compilerOptions:{target:'ES2020',lib:['dom','esnext'],module:'esnext',moduleResolution:'bundler',jsx:'react-jsx',esModuleInterop:true,skipLibCheck:true},include:['src/**/*.ts']}));
  const url=new URL(f.upgrade.url);url.username='ips_app_runtime_v1';url.searchParams.set('connection_limit','5');url.searchParams.set('connect_timeout','1');
  if(url.hostname!=='127.0.0.1'||url.port!=='54329'||!url.pathname.startsWith('/ips_maintenance_resume_')||url.password)throw Error('Unsafe HTTP fixture target');
  const fingerprints=['src/modules/maintenance/maintenance.controller.ts','src/lib/auth.ts','src/lib/security/supabase.ts',...['plans','plans/[id]','plans/[id]/pause','plans/[id]/resume','plans/[id]/end','periods','periods/[id]','assets','progress'].map(x=>'src/app/api/maintenance/'+x+'/route.ts')].map(path=>{
   const hash=p=>createHash('sha256').update(readFileSync(p)).digest('hex'),original=hash(path);if(hash(join(dir,path))!==original)throw Error('Source mismatch');return{path,sha256:original};});
  const port=await freePort(),base='http://127.0.0.1:'+port;
  const env={...Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^(?:PG|DATABASE_URL$|DIRECT_URL$|SUPABASE_|NEXT_PUBLIC_SUPABASE_|MAINTENANCE_|ASSET_QR_)/i.test(k))),NODE_ENV:'development',NEXT_TELEMETRY_DISABLED:'1',DATABASE_URL:url.toString(),DIRECT_URL:url.toString(),SUPABASE_URL:auth.origin,NEXT_PUBLIC_SUPABASE_URL:auth.origin,SUPABASE_PUBLISHABLE_KEY:'maintenance-local-fixture',NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'maintenance-local-fixture',SUPABASE_SERVICE_ROLE_KEY:''};
  child=spawn(process.execPath,[join(root,'node_modules/next/dist/bin/next'),'dev',dir,'--webpack','-H','127.0.0.1','-p',String(port)],{cwd:dir,env,windowsHide:true,stdio:['ignore','pipe','pipe']});
  exited=new Promise(r=>child.once('exit',r));child.stdout.on('data',d=>logs.push(d.toString()));child.stderr.on('data',d=>logs.push(d.toString()));
  let ready=false;const until=Date.now()+90000;while(Date.now()<until&&child.exitCode===null){try{if((await fetch(base+'/api/maintenance/plans',{signal:AbortSignal.timeout(5000)})).status===401){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,150));}
  if(!ready)throw Error('Owned Next startup failed: '+logs.join('').slice(-3000));
  async function api(path,{who=f.actor,token,method='GET',body,headers={}}={}){
   const u=who.user??who,bearer=token===null?null:token??auth.token(u);
   const r=await fetch(base+'/api/maintenance'+path,{method,headers:{...(bearer?{Authorization:'Bearer '+bearer}:{}),...(body!==undefined?{'content-type':'application/json'}:{}),...headers},...(body!==undefined?{body:typeof body==='string'?body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(60000)});
   const text=await r.text();let json;try{json=JSON.parse(text);}catch{json=null;}return{status:r.status,headers:r.headers,text,json};
  }
  return{...f,api,auth,server:{pid:child.pid,base,fingerprints},async close(){
   if(child.exitCode===null){spawnSync('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});await exited;}
   await auth.close();await f.close();if(dirname(dir)!==join(root,'archive'))throw Error('Unowned HTTP cleanup');unlinkSync(join(dir,'node_modules'));rmSync(dir,{recursive:true,force:true,maxRetries:10,retryDelay:100});writeFileSync('docs/reports/evidence/MAINTENANCE-MVP-03/http-cleanup.json',JSON.stringify({ownedNextStopped:child.exitCode!==null,ownedAppRemoved:!existsSync(dir),ownedNextPid:child.pid,userProcessesStopped:false})+'\n');
  }};
 }catch(error){if(child&&child.exitCode===null){spawnSync('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});await exited;}if(auth)await auth.close();await f.close();if(appDirectory){if(dirname(appDirectory)!==resolve('archive'))throw Error('Unowned HTTP cleanup');if(existsSync(join(appDirectory,'node_modules')))unlinkSync(join(appDirectory,'node_modules'));rmSync(appDirectory,{recursive:true,force:true,maxRetries:10,retryDelay:100});}throw error;}
}
