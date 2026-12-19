// READ ONLY catalog inspection; never accepts or applies a replacement baseline.
import { PrismaClient, Prisma } from '@prisma/client';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveDeploymentTarget, safeFailureMessage } from '../prisma/deployment-safety.mjs';
import { loadQrMigrationPlan, inspectQrHistory } from '../prisma/qr-deployment-safety.mjs';
import { readQrCatalog, fingerprintQrCatalog } from '../prisma/qr-catalog.mjs';

export const APPLICATION_TABLES = Object.freeze(['asset_categories','asset_histories','asset_models','asset_qr_codes',
  'asset_spec_definitions','asset_specifications','asset_transaction_items','asset_transactions','assets','departments',
  'locations','manufacturers','permission_scope_grants','permissions','role_permissions','roles','user_roles','users']);

export async function readSecurityProfile(tx, applicationTables = APPLICATION_TABLES) {
  const tables = await tx.$queryRaw`SELECT c.relname AS table_name, pg_get_userbyid(c.relowner) AS owner,
    c.relrowsecurity AS rls, c.relforcerowsecurity AS force_rls
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname IN (${Prisma.join(applicationTables)}) ORDER BY c.relname`;
  const policies = await tx.$queryRaw`SELECT tablename, policyname, permissive, roles::text, cmd, qual, with_check
    FROM pg_policies WHERE schemaname='public' AND tablename IN (${Prisma.join(applicationTables)}) ORDER BY tablename,policyname`;
  const tableGrants = await tx.$queryRaw`SELECT c.relname AS table_name,
    CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee,
    a.privilege_type, a.is_grantable FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a
    WHERE n.nspname='public' AND c.relname IN (${Prisma.join(applicationTables)}) ORDER BY 1,2,3`;
  const columnGrants = await tx.$queryRaw`SELECT c.relname AS table_name, col.attname AS column_name,
    CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee, a.privilege_type,a.is_grantable
    FROM pg_attribute col JOIN pg_class c ON c.oid=col.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    CROSS JOIN LATERAL aclexplode(col.attacl) a
    WHERE n.nspname='public' AND c.relname IN (${Prisma.join(applicationTables)}) ORDER BY 1,2,3,4`;
  const sequences = await tx.$queryRaw`SELECT c.relname, pg_get_userbyid(c.relowner) AS owner,
    CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee, a.privilege_type,a.is_grantable
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault('S',c.relowner))) a
    WHERE n.nspname='public' AND c.relkind='S' AND c.relname IN (${Prisma.join(applicationTables.map(table=>table+'_id_seq'))})
    ORDER BY 1,3,4`;
  const functions = await tx.$queryRaw`SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS arguments,
    pg_get_userbyid(p.proowner) AS owner, p.prosecdef AS security_definer, p.proconfig,
    CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee, a.privilege_type,a.is_grantable
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
    WHERE n.nspname='public' AND (p.proname='insert_asset_qr_code' OR p.oid IN (
      SELECT t.tgfoid FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace ns ON ns.oid=c.relnamespace
      WHERE ns.nspname='public' AND c.relname IN (${Prisma.join(applicationTables)}) AND NOT t.tgisinternal))
    ORDER BY 1,2,6`;
  const roles = await tx.$queryRaw`SELECT rolname, rolsuper, rolinherit, rolcreaterole, rolcreatedb, rolcanlogin, rolbypassrls, rolreplication
    FROM pg_roles WHERE rolname=current_user OR rolname IN ('anon','authenticated','service_role')
      OR rolname LIKE 'ips%v1' ORDER BY rolname`;
  const memberships = await tx.$queryRaw`SELECT parent.rolname AS granted_role, member.rolname AS member_role, m.admin_option
    FROM pg_auth_members m JOIN pg_roles parent ON parent.oid=m.roleid JOIN pg_roles member ON member.oid=m.member
    WHERE member.rolname=current_user OR member.rolname IN ('anon','authenticated','service_role')
      OR member.rolname LIKE 'ips%v1' OR parent.rolname LIKE 'ips%v1' ORDER BY 1,2`;
  const [session] = await tx.$queryRaw`SELECT current_user AS role, current_setting('transaction_read_only') AS read_only`;
  const schemaGrants=await tx.$queryRaw`SELECT n.nspname AS schema_name,pg_get_userbyid(n.nspowner) AS owner,
    CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee,a.privilege_type,a.is_grantable
    FROM pg_namespace n CROSS JOIN LATERAL aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) a
    WHERE n.nspname IN ('public','auth') ORDER BY 1,3,4`;
  const databaseGrants=await tx.$queryRaw`SELECT pg_get_userbyid(d.datdba) AS owner,
    CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee,a.privilege_type,a.is_grantable
    FROM pg_database d CROSS JOIN LATERAL aclexplode(coalesce(d.datacl,acldefault('d',d.datdba))) a
    WHERE d.datname=current_database() ORDER BY 2,3`;
  const defaultPrivileges=await tx.$queryRaw`SELECT pg_get_userbyid(d.defaclrole) AS owner,n.nspname AS schema_name,
    d.defaclobjtype::text AS object_type,CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee,a.privilege_type
    FROM pg_default_acl d LEFT JOIN pg_namespace n ON n.oid=d.defaclnamespace CROSS JOIN LATERAL aclexplode(d.defaclacl) a
    WHERE n.nspname='public' OR d.defaclnamespace=0 ORDER BY 1,2,3,4,5`;
  return { session, tables, policies, tableGrants, columnGrants, sequences, functions, roles, memberships, schemaGrants, databaseGrants, defaultPrivileges };
}

async function main() {
  const args=process.argv.slice(2);
  if(args.length!==2||args[0]!=='--out') throw Error('Use --out evidence.json');
  const target=resolveDeploymentTarget(process.env);
  const db=new PrismaClient({datasourceUrl:target.connectionString,log:[]});
  try {
    const result=await db.$transaction(async tx=>{
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      await tx.$executeRaw`SET LOCAL statement_timeout='15s'`;
      const profile=await readSecurityProfile(tx), catalog=await readQrCatalog(tx);
      let preflight;try{preflight={pass:true,...await inspectQrHistory(tx,loadQrMigrationPlan(process.cwd()))};}
      catch(e){preflight={pass:false,code:e.code??'PREFLIGHT_FAILED'};}
      const capturedAt=new Date().toISOString();
      return {date:capturedAt.slice(0,10),capturedAt,writesPerformed:false,profile,catalog,fingerprint:fingerprintQrCatalog(catalog),preflight};
    },{isolationLevel:'RepeatableRead',timeout:45000});
    // Runtime credentials are used only for an independent READ ONLY role check.
    const runtime=new PrismaClient({datasourceUrl:process.env.DATABASE_URL,log:[]});
    try {result.runtime=await runtime.$transaction(async tx=>{
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      await tx.$executeRaw`SET LOCAL statement_timeout='10s'`;
      const [role]=await tx.$queryRaw`SELECT r.rolname,r.rolsuper,r.rolbypassrls,r.rolcreaterole,r.rolcreatedb,
        EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
          WHERE n.nspname='public' AND c.relname IN (${Prisma.join(APPLICATION_TABLES)}) AND pg_has_role(current_user,c.relowner,'USAGE')) AS owns_application_tables
        FROM pg_roles r WHERE r.rolname=current_user`;
      return role;
    },{timeout:15000});}finally{await runtime.$disconnect();}
    writeFileSync(resolve(args[1]),JSON.stringify(result,null,2)+'\n');
    console.log(JSON.stringify({readOnly:result.profile.session.read_only,tables:result.profile.tables.length,
      rls:result.profile.tables.filter(t=>t.rls).length,policies:result.profile.policies.length,preflight:result.preflight,runtime:result.runtime}));
  } finally {await db.$disconnect();}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)) main().catch(e=>{
  console.error(e?.name==='DeploymentSafetyError'?safeFailureMessage(e):'Read-only security inspection failed; connection and provider details hidden.');process.exitCode=1;
});
