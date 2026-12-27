import '../allocation/register.mjs';
import { readFileSync, realpathSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import Module, { createRequire } from 'node:module';
import { createHash, randomUUID } from 'node:crypto';
import { workResultFixture, root } from './work-result-foundation.fixture.mjs';
import { prepareWorkResultRuntimeProfile } from '../../scripts/prepare-maintenance-work-result-runtime-profile.mjs';
import { inspectWorkResultHistory, loadWorkResultMigrationPlan, assertWorkResultRuntime } from '../../prisma/maintenance-work-result-deployment-safety.mjs';
const require=createRequire(import.meta.url);
const bundle=realpathSync(process.env.MAINTENANCE_WORK_RESULT_TEST_BUNDLE??'');
if(dirname(bundle)!==join(root,'archive')||!basename(bundle).startsWith('maintenance-work-result-03-'))throw Error('Owned generated bundle required');
const marker=JSON.parse(readFileSync(join(bundle,'work-result-owned.json'),'utf8'));
if(marker.root!==root||marker.directory!==bundle||marker.schemaSha256!==createHash('sha256').update(readFileSync('prisma/schema.prisma')).digest('hex'))throw Error('Generated bundle differs');
const originalResolve=Module._resolveFilename;
Module._resolveFilename=function(specifier,parent,...args){
  if(specifier==='@prisma/client'&&parent?.filename?.startsWith(join(root,'src')+'\\'))return join(bundle,'client/index.js');
  return originalResolve.call(this,specifier,parent,...args);
};
export const {MaintenanceWorkService}=require('../../src/modules/maintenance/maintenance-work.service.ts');
const {MaintenancePlanService}=require('../../src/modules/maintenance/maintenance-plan.service.ts');
const {MaintenanceLifecycleService}=require('../../src/modules/maintenance/maintenance-lifecycle.service.ts');
const {businessDateFromInstant,addDays}=require('../../src/modules/maintenance/maintenance.calendar.ts');
export const checklist=[{key:'inspect',label:'Synthetic check',required:true,measurementRequired:true}];
export const code=expected=>e=>e.code===expected;
// Only this test fixture supplies CLEAR. Production retains UNKNOWN and never
// loads this file, a request header override or an environment repair bypass.
export const clearFixture={async inspect(){return{status:'CLEAR',requiresRecheck:false};}};
export async function serviceFixture(){
  const {PrismaClient}=require(join(bundle,'client'));
  const f=await workResultFixture(),clients=[];let count=0;
  try{
    f.migrate(13);await f.owner.$disconnect();await f.owner.$connect();
    f.psql(await prepareWorkResultRuntimeProfile(f.owner,f.profileInput));
    await inspectWorkResultHistory(f.owner,loadWorkResultMigrationPlan(root),{runtimeProfile:true});
    function connect(role='ips_app_runtime_v1') {const url=new URL(f.upgrade.url);url.username=role;url.searchParams.set('connection_limit','5');const db=new PrismaClient({datasourceUrl:url.toString(),log:[]});clients.push(db);return db;}
    const owner=connect('maintenance_local_admin'),db=connect();await assertWorkResultRuntime(db);
    async function grants(user,roleCode,permissions,scope='ALL',targets={}){
      const role=await owner.role.upsert({where:{roleCode},create:{roleCode,roleName:roleCode},update:{}});
      const ur=await owner.userRole.create({data:{userId:user.id,roleId:role.id,createdAt:new Date('2000-01-01')}});
      const rows=[];
      for(const permissionCode of permissions){
        const p=await owner.permission.upsert({where:{permissionCode},create:{permissionCode,permissionName:permissionCode},update:{}});
        const rp=await owner.rolePermission.findFirst({where:{roleId:role.id,permissionId:p.id}})??await owner.rolePermission.create({data:{roleId:role.id,permissionId:p.id,createdAt:new Date('2000-01-01')}});
        rows.push(await owner.permissionScopeGrant.create({data:{roleId:role.id,userRoleId:ur.id,rolePermissionId:rp.id,scopeType:scope,...targets,createdAt:new Date('2000-01-01')}}));
      }return{role,ur,rows};
    }
    const technicianKeys=['maintenance.work.read','maintenance.inspection.create','maintenance.work.create','maintenance.work.execute','maintenance.result.create','maintenance.condition.update','maintenance.plan.manage','maintenance.read','maintenance.progress.read'];
    const managerKeys=['maintenance.work.read','maintenance.work.assign','maintenance.work.cancel','maintenance.work.replace'];
    async function user(role='NVKT',permissions=role==='NVKT'?technicianKeys:role==='NVQLTS'?managerKeys:['maintenance.work.read'],scope='ALL',targets={}){
      const authUserId=randomUUID();await owner.$executeRaw`INSERT INTO auth.users(id) VALUES(${authUserId}::uuid)`;
      const tag='work-result-'+(++count),u=await owner.user.create({data:{authUserId,username:tag,email:tag+'@example.invalid',fullName:tag}});
      return{...u,actor:{id:u.id,subject:authUserId},edges:await grants(u,role,permissions,scope,targets)};
    }
    const tech=await user(),manager=await user('NVQLTS'),other=await user();
    const locationA=await owner.location.create({data:{locationCode:'WR-A',locationName:'Synthetic A',locationType:'WAREHOUSE'}}),locationB=await owner.location.create({data:{locationCode:'WR-B',locationName:'Synthetic B',locationType:'WAREHOUSE'}});
    const modelId=(await owner.asset.findUniqueOrThrow({where:{id:f.f.assets[0]}})).modelId;
    async function asset(extra={}){return owner.asset.create({data:{assetCode:'WR-TEST-'+(++count),assetName:'Synthetic',modelId,createdBy:tech.id,locationId:locationA.id,...extra}});}
    const service=new MaintenanceWorkService(db,clearFixture),unavailable=new MaintenanceWorkService(db);
    async function condition(who=tech,extra={}){
      const a=await asset(extra),i=await service.createInspection(who.actor,{assetId:String(a.id),observedAt:new Date().toISOString(),observation:'Synthetic inspection',finding:'MAINTENANCE_NEEDED',requestKey:'inspect-'+(++count)});
      const w=await service.createConditionWork(who.actor,{inspectionId:i.data.id,dueDate:'2027-01-01',checklist,reason:'Synthetic',requestKey:'work-'+(++count)});
      return{asset:a,inspection:i.data,work:w.data};
    }
    async function assigned(who=tech){const c=await condition(who),w=await service.assignWork(manager.actor,BigInt(c.work.id),{assignedTo:String(who.id),expectedWorkVersion:c.work.version,reason:'Synthetic assignment'});return{...c,work:w};}
    async function started(who=tech){const c=await assigned(who),w=await service.startWork(who.actor,BigInt(c.work.id),{expectedWorkVersion:c.work.version});return{...c,work:w};}
    async function periodic(){const a=await asset(),[{instant}]=await owner.$queryRaw`SELECT clock_timestamp() AS instant`,today=businessDateFromInstant(instant.toISOString());
      const plan=await new MaintenancePlanService(db).createPlan(tech.actor,{assetId:String(a.id),name:'Synthetic periodic',anchorDate:addDays(today,-1),intervalUnit:'DAY',intervalValue:1,checklist});
      const w=await owner.maintenanceWork.findFirstOrThrow({where:{period:{planId:BigInt(plan.id)}},orderBy:{dueDate:'asc'},include:{period:true}});return{asset:a,plan,work:w};}
    return{...f,owner,db,bundle,connect,tech,manager,other,user,grants,asset,condition,assigned,started,periodic,service,unavailable,locationA,locationB,managerKeys,technicianKeys,
      lifecycle:new MaintenanceLifecycleService(db),async close(){await Promise.allSettled(clients.map(c=>c.$disconnect()));return f.close();}};
  }catch(e){await Promise.allSettled(clients.map(c=>c.$disconnect()));await f.close();throw e;}
}
