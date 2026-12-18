// A separately reviewed operational profile. It never replaces the runtime profile.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Prisma } from '@prisma/client';
import { DeploymentSafetyError } from './deployment-safety.mjs';
import { readQrCatalog, fingerprintQrCatalog } from './qr-catalog.mjs';
import { qrProfileExpectations } from './qr-runtime-profile.mjs';

export const BACKFILL_PROFILE = 'ips-qr-backfill/1.0.0';
export function loadBackfillProfile() {
  const bytes=readFileSync(new URL('../docs/security/qr-backfill-profile-v1.json',import.meta.url));
  return {profile:JSON.parse(bytes),sourceSha256:createHash('sha256').update(bytes).digest('hex')};
}
export function backfillTargetBinding(target,administratorRole) {
  if(!/^[a-z_][a-z_0-9]*$/.test(administratorRole))throw new DeploymentSafetyError('BACKFILL_ADMIN_INVALID','Expected an explicit database administrator role.');
  return createHash('sha256').update(JSON.stringify({profile:BACKFILL_PROFILE,host:target.host,port:target.port,database:target.database,username:target.username,administratorRole})).digest('hex');
}
export function validateApprovedAssetIds(ids) {
  if(!Array.isArray(ids)||!ids.length||ids.length>1000||ids.some(id=>typeof id!=='string'||!/^[1-9]\d*$/.test(id)||BigInt(id)>9223372036854775807n)||new Set(ids).size!==ids.length)
    throw new DeploymentSafetyError('BACKFILL_SCOPE_INVALID','Approval must contain unique, positive BIGINT asset IDs (maximum 1000).');
  return [...ids].sort((a,b)=>BigInt(a)<BigInt(b)?-1:1);
}
export function loadBackfillApproval(env,target) {
  const {profile,sourceSha256}=loadBackfillProfile();
  if(!env.ASSET_QR_BACKFILL_PROFILE_APPROVAL)throw new DeploymentSafetyError('BACKFILL_PROFILE_NOT_APPROVED','The scoped backfill profile needs a reviewed, target-bound approval file.');
  const a=JSON.parse(readFileSync(env.ASSET_QR_BACKFILL_PROFILE_APPROVAL,'utf8'));
  if(a.status!=='USER_APPROVED_BACKFILL_PROFILE'||a.profile!==BACKFILL_PROFILE||a.sourceSha256!==sourceSha256||typeof a.userStatement!=='string'||!a.userStatement.trim()
    ||a.targetBinding!==backfillTargetBinding(target,a.administratorRole)||a.operationOnly!==true||a.productionReleaseApproved!==false
    ||['host','port','database','username'].some(k=>a.target?.[k]!==target[k])
    ||a.acceptExistingRuntimeSecurityForThisOperation!==true||a.acceptInheritedPublicTemporary!==true||a.acceptToolingRiskForThisOperation!==true)
    throw new DeploymentSafetyError('BACKFILL_PROFILE_NOT_APPROVED','Scoped backfill approval, target binding, profile hash or explicit operation risk decisions are missing.');
  if(target.username!==profile.role&&!target.username.startsWith(profile.role+'.'))
    throw new DeploymentSafetyError('BACKFILL_IDENTITY_INVALID','Use the dedicated backfill database identity.');
  let origin;try{origin=new URL(a.qrBaseUrl);}catch{throw new DeploymentSafetyError('BACKFILL_ORIGIN_INVALID','The approved QR origin must be a canonical HTTPS origin.');}
  if(origin.protocol!=='https:'||origin.origin!==a.qrBaseUrl||env.ASSET_QR_BASE_URL!==a.qrBaseUrl)
    throw new DeploymentSafetyError('BACKFILL_ORIGIN_INVALID','ASSET_QR_BASE_URL must match the explicitly approved canonical HTTPS origin.');
  if(!['127.0.0.1','localhost','::1','[::1]'].includes(target.host)){
    const url=new URL(target.connectionString);
    if(!['require','verify-ca','verify-full'].includes(url.searchParams.get('sslmode'))||url.searchParams.has('sslaccept'))
      throw new DeploymentSafetyError('BACKFILL_TLS_REQUIRED','Use the approved encrypted backfill connection without TLS overrides.');
  }
  return {...a,assetIds:validateApprovedAssetIds(a.assetIds)};
}

export async function readBackfillSecurity(db) {
  const {profile:{role}}=loadBackfillProfile();
  const [identity]=await db.$queryRaw`SELECT current_user AS current_role,session_user AS session_role,current_database() AS database`;
  const [attributes]=await db.$queryRaw`SELECT oid,rolname,rolsuper,rolbypassrls,rolcreatedb,rolcreaterole,rolreplication,rolinherit,rolcanlogin FROM pg_roles WHERE rolname=${role}`;
  const memberships=await db.$queryRaw`SELECT parent.rolname AS parent,member.rolname AS member FROM pg_auth_members m JOIN pg_roles parent ON parent.oid=m.roleid JOIN pg_roles member ON member.oid=m.member WHERE parent.rolname=${role} OR member.rolname=${role} ORDER BY 1,2`;
  const relationGrants=await db.$queryRaw`SELECT n.nspname||'.'||c.relname AS object,c.relkind::text AS kind,pg_get_userbyid(c.relowner) AS owner,
    CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee,a.privilege_type AS privilege,a.is_grantable,
    EXISTS(SELECT 1 FROM pg_depend dep JOIN pg_extension ext ON ext.oid=dep.refobjid WHERE dep.classid='pg_class'::regclass AND dep.objid=c.oid AND dep.deptype='e' AND ext.extname='pg_stat_statements') AS monitoring_extension
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault(CASE WHEN c.relkind='S' THEN 'S'::"char" ELSE 'r'::"char" END,c.relowner))) a
    WHERE n.nspname NOT LIKE 'pg_%' AND n.nspname<>'information_schema' AND c.relkind IN ('r','p','v','m','f','S') AND (a.grantee=0 OR a.grantee=(SELECT oid FROM pg_roles WHERE rolname=${role})) ORDER BY 1,4,5`;
  const columnGrants=await db.$queryRaw`SELECT n.nspname||'.'||c.relname||':'||col.attname AS object,a.privilege_type AS privilege,a.is_grantable,
    CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee
    FROM pg_attribute col JOIN pg_class c ON c.oid=col.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN LATERAL aclexplode(col.attacl) a
    WHERE n.nspname NOT LIKE 'pg_%' AND n.nspname<>'information_schema' AND (a.grantee=0 OR a.grantee=(SELECT oid FROM pg_roles WHERE rolname=${role})) ORDER BY 1,2`;
  const functions=await db.$queryRaw`SELECT n.nspname||'.'||p.proname||'('||oidvectortypes(p.proargtypes)||')' AS object,p.prosecdef AS security_definer,t.typname AS return_type,
    CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee,a.privilege_type AS privilege,a.is_grantable
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_type t ON t.oid=p.prorettype CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
    WHERE n.nspname NOT LIKE 'pg_%' AND n.nspname<>'information_schema'
      AND ((n.nspname='public' AND a.grantee=0) OR a.grantee=(SELECT oid FROM pg_roles WHERE rolname=${role})) ORDER BY 1,4`;
  const policies=await db.$queryRaw`SELECT tablename AS "table",policyname AS name,cmd AS command,qual AS "using",with_check AS "check",roles::text AS roles
    FROM pg_policies WHERE schemaname='public' AND tablename IN ('assets','asset_qr_codes','_prisma_migrations') AND (${role}::name=ANY(roles) OR 'public'::name=ANY(roles)) ORDER BY tablename,policyname`;
  const [capabilities]=await db.$queryRaw`SELECT has_database_privilege(${role},current_database(),'CREATE') AS database_create,has_database_privilege(${role},current_database(),'TEMP') AS database_temp,
    EXISTS(SELECT 1 FROM pg_database WHERE datdba=(SELECT oid FROM pg_roles WHERE rolname=${role})) AS owns_database,
    EXISTS(SELECT 1 FROM pg_namespace WHERE nspname NOT LIKE 'pg_%' AND nspname<>'information_schema' AND (nspowner=(SELECT oid FROM pg_roles WHERE rolname=${role}) OR has_schema_privilege(${role},oid,'CREATE'))) AS schema_create,
    EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname NOT LIKE 'pg_%' AND n.nspname<>'information_schema' AND c.relowner=(SELECT oid FROM pg_roles WHERE rolname=${role})) AS owns_relation,
    EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname NOT LIKE 'pg_%' AND n.nspname<>'information_schema' AND p.proowner=(SELECT oid FROM pg_roles WHERE rolname=${role})) AS owns_function`;
  const databaseGrants=await db.$queryRaw`SELECT CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee,a.privilege_type AS privilege,a.is_grantable
    FROM pg_database d CROSS JOIN LATERAL aclexplode(coalesce(d.datacl,acldefault('d',d.datdba))) a WHERE d.datname=current_database() AND (a.grantee=0 OR a.grantee=(SELECT oid FROM pg_roles WHERE rolname=${role})) ORDER BY 1,2`;
  const schemaGrants=await db.$queryRaw`SELECT a.privilege_type AS privilege,a.is_grantable FROM pg_namespace n CROSS JOIN LATERAL aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) a WHERE n.nspname='public' AND a.grantee=(SELECT oid FROM pg_roles WHERE rolname=${role}) ORDER BY 1`;
  const defaults=await db.$queryRaw`SELECT count(*)::int AS count FROM pg_default_acl d CROSS JOIN LATERAL aclexplode(d.defaclacl) a WHERE a.grantee=(SELECT oid FROM pg_roles WHERE rolname=${role}) AND d.defaclrole<>a.grantee`;
  const tables=await db.$queryRaw`SELECT c.relname,c.relrowsecurity,c.relforcerowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname IN ('assets','asset_qr_codes','_prisma_migrations') ORDER BY 1`;
  return {identity,attributes,memberships,relationGrants,columnGrants,functions,policies,capabilities,databaseGrants,schemaGrants,defaults:defaults[0].count,tables};
}
const same=(a,b)=>JSON.stringify([...a].sort())===JSON.stringify([...b].sort());
export function evaluateBackfillSecurity(s,administratorRole) {
  const {profile:p}=loadBackfillProfile(),errors=[],r=s.attributes;
  if(s.identity.current_role!==p.role||s.identity.session_role!==p.role)errors.push('connected-identity');
  if(!r||r.rolname!==p.role||!r.rolcanlogin||['rolsuper','rolbypassrls','rolcreatedb','rolcreaterole','rolreplication','rolinherit'].some(k=>r[k]))errors.push('role-attributes');
  if(s.memberships.some(m=>m.member===p.role||m.parent!==p.role||m.member!==administratorRole))errors.push('role-memberships');
  const relevant=s.relationGrants.filter(g=>!(p.allowedPublicMonitoringViews.includes(g.object)&&g.kind==='v'&&g.monitoring_extension&&g.grantee==='PUBLIC'&&g.privilege==='SELECT'&&!g.is_grantable));
  if(relevant.some(g=>g.is_grantable)||s.columnGrants.some(g=>g.is_grantable))errors.push('grant-option');
  if(relevant.some(g=>g.grantee!==p.role)||s.columnGrants.some(g=>g.grantee!==p.role))errors.push('public-data-grants');
  if(!same(relevant.filter(g=>g.kind!=='S').map(g=>g.object+':'+g.privilege),p.tableGrants))errors.push('table-grants');
  if(!same(relevant.filter(g=>g.kind==='S').map(g=>g.object+':'+g.privilege),p.sequenceGrants))errors.push('sequence-grants');
  if(!same(s.columnGrants.map(g=>g.object+':'+g.privilege),p.columnGrants))errors.push('column-grants');
  const callable=s.functions.filter(f=>!(f.grantee==='PUBLIC'&&['trigger','event_trigger'].includes(f.return_type)));
  if(callable.some(f=>f.grantee!==p.role||f.security_definer||f.is_grantable)||!same(callable.map(f=>f.object+':'+f.privilege),p.functionGrants))errors.push('function-grants');
  const policyKey=x=>JSON.stringify([x.table,x.name,x.command,x.using,x.check,x.roles??'{'+p.role+'}']);
  if(!same(s.policies.map(policyKey),p.policies.map(policyKey)))errors.push('policies');
  if(Object.entries(s.capabilities).some(([key,value])=>key!=='database_temp'&&value))errors.push('ownership-or-create');
  if(s.databaseGrants.some(g=>g.is_grantable||!['CONNECT','TEMPORARY'].includes(g.privilege)||(g.privilege==='TEMPORARY'&&g.grantee!=='PUBLIC'))
    ||!s.databaseGrants.some(g=>g.grantee===p.role&&g.privilege==='CONNECT'))errors.push('database-grants');
  if(!same(s.schemaGrants.map(g=>g.privilege),['USAGE'])||s.schemaGrants.some(g=>g.is_grantable))errors.push('schema-grants');
  if(s.defaults)errors.push('default-grants');
  if(s.tables.length!==3||s.tables.some(t=>!t.relrowsecurity||t.relforcerowsecurity))errors.push('required-rls');
  return {profile:BACKFILL_PROFILE,pass:!errors.length,errors,releaseApproved:false};
}
export async function assertBackfillCatalog(db,count) {
  if(count!==9)throw new DeploymentSafetyError('BACKFILL_STAGE_INVALID','The scoped backfill requires all nine completed migrations.');
  const catalog=await readQrCatalog(db),actual=fingerprintQrCatalog(catalog);
  const expected=JSON.parse(readFileSync(new URL('./qr-catalog-manifest.json',import.meta.url),'utf8')).baselines['9'];
  const errors=['columns','constraints','indexes','triggers','functions'].filter(k=>JSON.stringify(actual[k])!==JSON.stringify(expected[k]));
  const tables=qrProfileExpectations(9).profile.readTables.sort().map(relname=>({relname,relkind:'r',relpersistence:'p',relrowsecurity:true,relforcerowsecurity:false}));
  if(JSON.stringify(catalog.tables)!==JSON.stringify(tables))errors.push('tables/rls');
  if(errors.length)throw new DeploymentSafetyError('CATALOG_DRIFT','Scoped backfill differs from the reviewed canonical catalog: '+errors.join(', ')+'. No backfill started.');
}
export function scopedBackfillCatalogCheck(env,target) {
  const approval=loadBackfillApproval(env,target);
  return {approval,check:async(db,count)=>{
    await assertBackfillCatalog(db,count);
    const result=evaluateBackfillSecurity(await readBackfillSecurity(db),approval.administratorRole);
    if(!result.pass)throw new DeploymentSafetyError('QR_BACKFILL_PROFILE_DRIFT','Scoped backfill profile differs: '+result.errors.join(', ')+'. No backfill started.');
    const missing=await db.$queryRaw`SELECT a.id::text AS id FROM public.assets a WHERE a.deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM public.asset_qr_codes q WHERE q.asset_id=a.id) ORDER BY a.id`;
    if(missing.some(a=>!approval.assetIds.includes(a.id)))throw new DeploymentSafetyError('BACKFILL_SCOPE_CHANGED','Missing QR assets include IDs outside the explicitly approved set.');
  }};
}

export function scopedAssetFilter(assetIds) {
  return assetIds?Prisma.sql`AND a.id IN (${Prisma.join(validateApprovedAssetIds(assetIds).map(BigInt))})`:Prisma.empty;
}
