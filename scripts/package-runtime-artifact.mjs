// Package a NEW standalone candidate without credentials or external symlinks.
// Does not install dependencies, approve a release, start a server or contact a DB.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, lstatSync } from 'node:fs';
import { resolve, relative, basename, join, sep } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
export function packageRuntimeArtifact(sourcePath, destinationPath, distDir='.next-standalone-review') {
  const source=resolve(sourcePath),destination=resolve(destinationPath);
  if(!existsSync(join(source,'server.js'))||existsSync(destination)||destination===source
    ||destination.startsWith(source+sep)||source.startsWith(destination+sep)) throw Error('Expected standalone source and a new independent destination.');
  const omitted=[];
  mkdirSync(destination,{recursive:true});
  const filter=path=>{
    if(/^\.env(?:\.|$)/.test(basename(path))) {omitted.push(relative(source,path));return false;}
    return true;
  };
  cpSync(source,destination,{recursive:true,dereference:true,filter});
  const buildRoot=resolve(source,'..');
  if(existsSync(join(buildRoot,'static'))) cpSync(join(buildRoot,'static'),join(destination,distDir,'static'),{recursive:true,dereference:true});
  if(existsSync('public')) cpSync('public',join(destination,'public'),{recursive:true,dereference:true,filter});
  const files=[],packages=[];
  function walk(dir) {
    for(const name of readdirSync(dir)) {
      const path=join(dir,name),stat=lstatSync(path),rel=relative(destination,path).replaceAll('\\','/');
      if(stat.isSymbolicLink())throw Error('Artifact must contain no symlink/junction to external files.');
      if(stat.isDirectory())walk(path);
      else {
        if(/^\.env(?:\.|$)/.test(name))throw Error('Environment file in runtime artifact.');
        const data=readFileSync(path);files.push({path:rel,bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')});
        if(name==='package.json'&&rel.split('/').includes('node_modules')) {
          const p=JSON.parse(data);if(p.name&&p.version)packages.push({name:p.name,version:p.version,path:rel});
        }
      }
    }
  }
  walk(destination);
  const forbidden=['prisma','@prisma/config','deepmerge-ts','effect','cross-spawn'];
  const present=packages.filter(p=>forbidden.includes(p.name));
  if(present.length)throw Error(`Review-only artifact contains denied tooling: ${present.map(p=>p.name).join(', ')}`);
  const manifest={type:'candidate-not-approved',platform:process.platform,arch:process.arch,node:process.version,
    fileCount:files.length,omittedEnvironmentFileNames:omitted,forbiddenToolingPresent:present,
    filesSha256:createHash('sha256').update(JSON.stringify(files)).digest('hex'),packages,files};
  return {destination,manifest};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const [source,destination,manifestPath]=process.argv.slice(2);
  if(!source||!destination||!manifestPath)throw Error('Usage: package-runtime-artifact.mjs STANDALONE_SOURCE NEW_DESTINATION MANIFEST.json');
  const result=packageRuntimeArtifact(source,destination);writeFileSync(manifestPath,JSON.stringify(result.manifest,null,2)+'\n');
  console.log(JSON.stringify({destination:result.destination,files:result.manifest.fileCount,packages:result.manifest.packages.length,
    omittedEnvironmentFiles:result.manifest.omittedEnvironmentFileNames.length,forbiddenToolingPresent:result.manifest.forbiddenToolingPresent}));
}
