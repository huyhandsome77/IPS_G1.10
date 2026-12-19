import '../allocation/register.mjs';
import {permissionAdminIsolatedFixture} from './isolated-profile.fixture.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import Module,{createRequire} from 'node:module';
import {spawnSync} from 'node:child_process';
import {realpathSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
const original=Module._resolveFilename;
Module._resolveFilename=function(request,...args){return original.call(this,request.startsWith('@/')?path.resolve('src',request.slice(2)):request,...args);};
const require=createRequire(import.meta.url);
const {PrismaClient}=require('@prisma/client');
const {NextRequest}=require('next/server');
const {CreateGrantSchema,AdminIdSchema}=require('../../src/modules/permission-admin/permission-admin.schema.ts');
const {PermissionAdminService}=require('../../src/modules/permission-admin/permission-admin.service.ts');
const {createPermissionAdminController}=require('../../src/modules/permission-admin/permission-admin.controller.ts');
const {createAuthenticatedUserResolver}=require('../../src/lib/auth.ts');
const {loadEffectivePermissionCatalog,ENABLED_RUNTIME_PERMISSIONS}=require('../../src/lib/security/grants.ts');
const {databaseGrantSource}=require('../../src/lib/security/database-grants.ts');
const {loginDestination}=require('../../src/lib/login-navigation.ts');

test('Grant schema requires explicit scope, correct target shape, exact fields and canonical BIGINT IDs',()=>{
  const base={userRoleId:'1',permission:'asset.qr.read',scope:'LOCATION',locationId:'1'};
  assert.ok(CreateGrantSchema.safeParse(base).success);
  for(const input of [{...base,scope:undefined},{...base,locationId:undefined},{...base,departmentId:'2'},{...base,userRoleId:'9223372036854775808'},
    {...base,scope:'ALL'},{...base,roleCode:'ADMIN'},{...base,actorId:'1'}])assert.equal(CreateGrantSchema.safeParse(input).success,false);
  assert.ok(!AdminIdSchema.safeParse('01').success);
});
test('Login redirect accepts authorized local paths and rejects external, encoded, unknown or denied destinations',()=>{
  for(const value of ['https://evil.test','//evil.test','/\\evil.test','/login','/%2f%2fevil.test','/assets','javascript:alert(1)'])assert.equal(loginDestination(value,[]),'/permissions');
  assert.equal(loginDestination('/assets?search=qr',['asset.read']),'/assets?search=qr');
  assert.equal(loginDestination('/permissions',[]),'/permissions');
});

test('Permission administration against isolated PostgreSQL: authorization, ceiling, scopes, idempotence and revocation',{
  skip:!process.env.PERMISSION_ADMIN_TEST_DATABASE_URL&&!process.env.PERMISSION_ADMIN_ISOLATED_PROFILE&&'Requires explicit isolated local database',timeout:120000
},async t=>{
  const isolated=process.env.PERMISSION_ADMIN_ISOLATED_PROFILE?await permissionAdminIsolatedFixture():null;
  const endpoint=isolated?null:new URL(process.env.PERMISSION_ADMIN_TEST_DATABASE_URL);
  if(!isolated){assert.equal(endpoint.hostname,'127.0.0.1');assert.equal(endpoint.port,'54324');assert.equal(endpoint.pathname,'/postgres');}
  const cluster=isolated?null:new PrismaClient({datasourceUrl:endpoint.toString(),log:[]});
  const name='ips_permission_admin_'+Date.now();assert.match(name,/^ips_permission_admin_\d+$/);
  const target=isolated?null:new URL(endpoint);if(target)target.pathname='/'+name;
  const db=isolated?.db??new PrismaClient({datasourceUrl:target.toString(),log:[]});let created=false;
  const business=isolated?.business??db;
  try{
    if(!isolated){
    const [server]=await cluster.$queryRaw`SELECT current_setting('data_directory') AS directory`;
    assert.equal(realpathSync(server.directory),path.join(realpathSync('.'),'archive/qr-postgres/data'));
    await cluster.$executeRawUnsafe(`CREATE DATABASE ${name}`);created=true;
    await db.$executeRawUnsafe('CREATE SCHEMA auth');await db.$executeRawUnsafe('CREATE TABLE auth.users(id UUID PRIMARY KEY)');
    const deploy=spawnSync(process.execPath,[require.resolve('prisma/build/index.js'),'migrate','deploy','--schema','prisma/schema.prisma'],{
      env:{...process.env,DATABASE_URL:target.toString(),DIRECT_URL:target.toString()},encoding:'utf8',windowsHide:true,timeout:60000
    });assert.equal(deploy.status,0,deploy.stderr);
    }
    const users={},memberships={};
    for(const roleCode of ['ADMIN','NVQLTS','NPT']){
      const authUserId=randomUUID();await db.$executeRaw`INSERT INTO auth.users(id) VALUES(${authUserId}::uuid)`;
      const user=await db.user.create({data:{authUserId,username:roleCode,email:roleCode.toLowerCase()+'@example.test',fullName:roleCode}});
      const role=await db.role.create({data:{roleCode,roleName:roleCode}});
      users[roleCode]=user;memberships[roleCode]=await db.userRole.create({data:{userId:user.id,roleId:role.id}});
    }
    const department=await db.department.create({data:{departmentCode:'TEST',departmentName:'Test'}});
    const location=await db.location.create({data:{locationCode:'TEST',locationName:'Test',departmentId:department.id}});
    const actor=users.ADMIN.id,service=new PermissionAdminService(business);
    const resolver=createAuthenticatedUserResolver(business,{verify:async token=>{
      const role=token.split('.')[1];if(!users[role])throw Error('Unknown test identity');return {subject:users[role].authUserId};
    }});
    const controller=createPermissionAdminController(service,resolver);
    const req=(method,body,role='ADMIN',query='')=>new NextRequest('http://local/api/admin/permission-grants'+query,{method,headers:{...(role?{authorization:`Bearer test.${role}.sig`}:{}),'content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
    const input={userRoleId:memberships.NVQLTS.id.toString(),permission:'asset.qr.read',scope:'LOCATION',locationId:location.id.toString()};
    let grantId;
    await t.test('Missing token is 401; non-admin is 403 before parsing; spoofed role headers are ignored',async()=>{
      assert.equal((await controller.overview(req('GET',undefined,null))).status,401);
      const request=req('POST',{notValid:true},'NVQLTS');request.headers.set('x-role','ADMIN');
      const response=await controller.grant(request);assert.equal(response.status,403);assert.equal((await response.json()).error.code,'ADMIN_REQUIRED');
      assert.equal(response.headers.get('cache-control'),'no-store');assert.match(response.headers.get('vary'),/Authorization/);
    });
    await t.test('Admin overview is paginated, returns existing memberships and never leaks hashes or Auth UUIDs',async()=>{
      const response=await controller.overview(req('GET',undefined,'ADMIN','?userId='+users.NVQLTS.id));assert.equal(response.status,200);
      const text=await response.text(),data=JSON.parse(text).data;assert.equal(data.selectedUser.id,users.NVQLTS.id.toString());
      assert.equal(data.memberships.length,1);assert.ok(!text.includes('passwordHash'));assert.ok(!text.includes(users.NVQLTS.authUserId));
      const admin=await service.overview(actor,{search:'',userId:actor.toString(),userPage:1,grantPage:1});assert.equal(admin.memberships[0].permissions.length,0);
    });
    await t.test('Grant one explicit QR LOCATION scope and do not copy asset.read or scope ALL',async()=>{
      const response=await controller.grant(req('POST',input));assert.equal(response.status,201);
      grantId=(await response.json()).data.id;
      assert.equal(await db.permissionScopeGrant.count(),1);
      const catalog=await loadEffectivePermissionCatalog(business,databaseGrantSource,users.NVQLTS.id,ENABLED_RUNTIME_PERMISSIONS);
      assert.deepEqual(catalog.map(p=>p.permission),['asset.qr.read']);assert.equal(catalog[0].scopes[0].type,'LOCATION');
    });
    await t.test('Repeating an identical request is idempotent',async()=>{
      const response=await controller.grant(req('POST',input));assert.equal(response.status,200);assert.equal((await response.json()).data.id,grantId);assert.equal(await db.permissionScopeGrant.count(),1);
    });
    await t.test('Deny blocked permissions, NPT QR, NPT ALL, and all ADMIN business grants',async()=>{
      for(const value of [{...input,permission:'asset.delete'},{...input,userRoleId:memberships.NPT.id.toString()},
        {userRoleId:memberships.NPT.id.toString(),permission:'asset.read',scope:'ALL'},
        {userRoleId:memberships.ADMIN.id.toString(),permission:'asset.read',scope:'ALL'}])assert.equal((await controller.grant(req('POST',value))).status,403);
      assert.equal(await db.permissionScopeGrant.count(),1);
    });
    await t.test('Reject missing scope, mismatched targets, nonexistent location, past expiry, unknown fields and oversized bodies',async()=>{
      for(const value of [{...input,scope:undefined},{...input,departmentId:department.id.toString()},
        {...input,locationId:'9223372036854775807'},{...input,expiresAt:'2000-01-01T00:00:00Z'},{...input,roleCode:'ADMIN'}])assert.equal((await controller.grant(req('POST',value))).status,400);
      assert.equal((await controller.grant(req('POST',{...input,padding:'x'.repeat(5000)}))).status,413);
    });
    await t.test('Existing grant expiry cannot be silently extended; inactive grant cannot resurrect',async()=>{
      assert.equal((await controller.grant(req('POST',{...input,expiresAt:'2099-01-01T00:00:00Z'}))).status,409);
      await db.permissionScopeGrant.update({where:{id:BigInt(grantId)},data:{isActive:false}});
      assert.equal((await controller.grant(req('POST',input))).status,409);
    });
    await t.test('Revoke is a soft revocation of only that grant; idempotent and effective catalog changes immediately',async()=>{
      const context={params:Promise.resolve({id:grantId})};assert.equal((await controller.revoke(req('DELETE'),context)).status,200);
      const old=await db.permissionScopeGrant.findUniqueOrThrow({where:{id:BigInt(grantId)}});assert.equal(old.isActive,false);assert.ok(old.revokedAt);
      assert.equal((await controller.revoke(req('DELETE'),context)).status,200);
      assert.deepEqual(await loadEffectivePermissionCatalog(business,databaseGrantSource,users.NVQLTS.id,ENABLED_RUNTIME_PERMISSIONS),[]);
      assert.equal(await db.userRole.count(),3);
    });
    await t.test('Explicit regrant creates a new row and preserves revoked history',async()=>{
      const response=await controller.grant(req('POST',input));assert.equal(response.status,201);assert.notEqual((await response.json()).data.id,grantId);assert.equal(await db.permissionScopeGrant.count(),2);
    });
    await t.test('Disabled permission is rejected without reactivation',async()=>{
      await db.permission.update({where:{permissionCode:'asset.qr.read'},data:{isActive:false}});
      assert.equal((await controller.grant(req('POST',input))).status,409);
      assert.equal((await db.permission.findUniqueOrThrow({where:{permissionCode:'asset.qr.read'}})).isActive,false);
    });
    await t.test('Revoked administrator loses access on the very next request',async()=>{
      await db.userRole.update({where:{id:memberships.ADMIN.id},data:{isActive:false,revokedAt:new Date()}});
      assert.equal((await controller.overview(req('GET'))).status,403);assert.equal((await controller.grant(req('POST',input))).status,403);
    });
  }finally{if(isolated)await isolated.close();else{await db.$disconnect();if(created)await cluster.$executeRawUnsafe(`DROP DATABASE ${name} WITH(FORCE)`);await cluster.$disconnect();}}
});
