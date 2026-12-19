import assert from'node:assert/strict';
import{PrismaClient}from'@prisma/client';
import{connectCluster,createDatabase,migrate,executeProfile,stageSource}from'../notifications/helpers.mjs';
import{renderQrRuntimeProfile}from'../../scripts/prepare-qr-runtime-profile.mjs';
import{renderNotificationRuntimeProfile}from'../../scripts/prepare-notification-runtime-profile.mjs';
import{loadNotificationMigrationPlan,inspectNotificationHistory}from'../../prisma/notification-deployment-safety.mjs';
export async function permissionAdminIsolatedFixture(){
 assert.equal(process.env.PERMISSION_ADMIN_ISOLATED_PROFILE,'notification-stage10');
 const cluster=await connectCluster();let target,business;
 try{
  target=await createDatabase(cluster,'permission_admin');migrate(target,9);const staged=stageSource(9);
  try{const{sql,binding}=renderQrRuntimeProfile({count:9,root:staged.directory,target:{host:'127.0.0.1',port:cluster.url.port,database:target.name,username:'notification_local_admin'},adminRole:'notification_local_admin'});executeProfile(cluster,target,sql,{PGOPTIONS:'-c ips.qr_profile_target='+binding});}finally{staged.close();}
  migrate(target,10);executeProfile(cluster,target,renderNotificationRuntimeProfile({database:target.name,port:Number(cluster.url.port),adminRole:'notification_local_admin'}));
  assert.equal((await inspectNotificationHistory(target.db,loadNotificationMigrationPlan(process.cwd()),{runtimeProfile:true})).profile.pass,true);
  await cluster.cluster.$executeRawUnsafe('ALTER ROLE ips_security_provisioner_v1 LOGIN');
  const url=new URL(target.url);url.username='ips_security_provisioner_v1';business=new PrismaClient({datasourceUrl:url.toString(),log:[]});
  const[role]=await business.$queryRaw`SELECT current_user AS name,rolsuper,rolbypassrls,pg_has_role(current_user,'ips_migration_owner_v1','MEMBER') AS owner_member FROM pg_roles WHERE rolname=current_user`;
  assert.deepEqual(role,{name:'ips_security_provisioner_v1',rolsuper:false,rolbypassrls:false,owner_member:false});
  return{db:target.db,business,async close(){await business.$disconnect();await target.close();await cluster.cluster.$disconnect();}};
 }catch(error){await business?.$disconnect();await target?.close();await cluster.cluster.$disconnect();throw error;}
}
