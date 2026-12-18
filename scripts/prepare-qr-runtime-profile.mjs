// Render reviewable, target-bound SQL only. This program never opens a database.
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadApprovedQrProfile, qrProfileExpectations } from '../prisma/qr-runtime-profile.mjs';
import { resolveDeploymentTarget, DeploymentSafetyError, safeFailureMessage } from '../prisma/deployment-safety.mjs';
import { loadQrMigrationPlan } from '../prisma/qr-deployment-safety.mjs';

const identifier=value=>{
  if(!/^[a-z_][a-z_0-9]*$/.test(value))throw new DeploymentSafetyError('SQL_IDENTIFIER_INVALID','Expected a reviewed SQL identifier.');
  return `"${value}"`;
};
const literal=value=>`'${String(value).replaceAll("'","''")}'`;
export function profileTargetBinding(target,adminRole){
  identifier(target.database);identifier(adminRole);
  return createHash('sha256').update(JSON.stringify({host:target.host,port:target.port,database:target.database,username:target.username,adminRole})).digest('hex');
}
export function renderQrRuntimeProfile({count,target,adminRole,root=process.cwd()}){
  const {approval}=loadApprovedQrProfile(),e=qrProfileExpectations(count),p=e.profile;
  const plan=loadQrMigrationPlan(root),binding=profileTargetBinding(target,adminRole);
  const roles=[p.owner,...Object.values(p.roles)],appRoles=[p.roles.runtime,p.roles.provisioner,p.roles.backfill];
  const sql=[
    '-- Approved target profile v1; deployment/recovery readiness must be verified separately.',
    '-- Review artifact only. No password, business data, QR backfill or permission provisioning.',
    `-- Stage ${count}; target binding ${binding}; approval source SHA256 ${approval.sourceSha256}.`,
    '-- Execution requires a separately verified endpoint and the matching session setting ips.qr_profile_target.',
    'BEGIN;',"SET LOCAL lock_timeout='5s';","SET LOCAL statement_timeout='60s';",
    `DO $$ BEGIN
  IF current_database()<>${literal(target.database)} OR session_user<>${literal(adminRole)}
    OR current_setting('ips.qr_profile_target',true) IS DISTINCT FROM ${literal(binding)} THEN
    RAISE EXCEPTION 'Wrong profile target/session binding';
  END IF;
  IF (SELECT count(*) FROM public._prisma_migrations)<>${count}
    OR EXISTS (SELECT 1 FROM public._prisma_migrations WHERE finished_at IS NULL OR rolled_back_at IS NOT NULL)
    OR EXISTS (SELECT migration_name,checksum FROM public._prisma_migrations EXCEPT SELECT * FROM (VALUES
      ${plan.names.slice(0,count).map(name=>`(${literal(name)},${literal(plan.checksums[name])})`).join(',\n      ')}
    ) AS expected(name,checksum)) THEN RAISE EXCEPTION 'Migration history/checksum mismatch'; END IF;
  IF ${count===8?"to_regclass('public.asset_qr_codes') IS NOT NULL":"to_regclass('public.asset_qr_codes') IS NULL"} THEN
    RAISE EXCEPTION 'Wrong QR schema stage';
  END IF;
END $$;`
  ];
  for(const name of roles){
    sql.push(`DO $$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=${literal(name)}) THEN
    CREATE ROLE ${identifier(name)} NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS ${name===p.roles.migration?'INHERIT':'NOINHERIT'};
  END IF;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=${literal(name)} AND
    (rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolreplication OR rolinherit<>${name===p.roles.migration?'true':'false'}${name===p.owner?' OR rolcanlogin':''}))
    THEN RAISE EXCEPTION 'Unexpected attributes on dedicated identity'; END IF;
  IF EXISTS(SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member JOIN pg_roles parent ON parent.oid=m.roleid
    WHERE r.rolname=${literal(name)} AND NOT (r.rolname=${literal(p.roles.migration)} AND parent.rolname=${literal(p.owner)} AND NOT m.admin_option))
    THEN RAISE EXCEPTION 'Unexpected identity membership'; END IF;
END $$;`);
  }
  sql.push(`GRANT ${identifier(p.owner)} TO ${identifier(p.roles.migration)};`,
    `REVOKE CREATE,TEMPORARY ON DATABASE ${identifier(target.database)} FROM PUBLIC;`,
    'REVOKE CREATE ON SCHEMA public FROM PUBLIC;',
    `GRANT USAGE,CREATE ON SCHEMA public TO ${identifier(p.owner)};`,
    `GRANT USAGE ON SCHEMA public TO ${appRoles.map(identifier).join(',')};`,
    `GRANT CONNECT ON DATABASE ${identifier(target.database)} TO ${[...appRoles,p.roles.migration].map(identifier).join(',')};`);
  for(const table of p.readTables){
    const policyNames=e.policies.filter(r=>r.tablename===table).map(r=>literal(r.policyname));
    sql.push(`DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_class WHERE oid=${literal('public.'+table)}::regclass AND relforcerowsecurity) THEN
    RAISE EXCEPTION 'Unexpected FORCE RLS; stop before security changes'; END IF;
  IF EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=${literal(table)} AND policyname NOT IN (${policyNames.join(',')})) THEN
    RAISE EXCEPTION 'Unexpected existing policy; review before replacement'; END IF;
END $$;`,
      `ALTER TABLE public.${identifier(table)} OWNER TO ${identifier(p.owner)};`,
      `ALTER TABLE public.${identifier(table)} ENABLE ROW LEVEL SECURITY;`);
    for(const role of ['PUBLIC',...p.clientRoles,...appRoles]){
      const name=role==='PUBLIC'?'PUBLIC':identifier(role);
      sql.push(`REVOKE ALL ON TABLE public.${identifier(table)} FROM ${name};`,
        `REVOKE ALL ON SEQUENCE public.${identifier(table+'_id_seq')} FROM ${name};`,
        `DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid=${literal('public.'+table)}::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM ${name}',cols,${literal(table)});
END $$;`);
    }
  }
  for(const [role,grants] of Object.entries(e.tableGrants))for(const grant of grants){
    const [table,privilege]=grant.split(':');sql.push(`GRANT ${privilege} ON TABLE public.${identifier(table)} TO ${identifier(role)};`);
  }
  for(const [role,grants] of Object.entries(e.columnGrants))for(const grant of grants){
    const [table,column,privilege]=grant.split(':');sql.push(`GRANT ${privilege} (${identifier(column)}) ON TABLE public.${identifier(table)} TO ${identifier(role)};`);
  }
  for(const [role,grants] of Object.entries(e.sequences))for(const grant of grants){
    const [sequence,privilege]=grant.split(':');sql.push(`GRANT ${privilege} ON SEQUENCE public.${identifier(sequence)} TO ${identifier(role)};`);
  }
  for(const policy of e.policies){
    const role=policy.roles.slice(1,-1);
    sql.push(`DROP POLICY IF EXISTS ${identifier(policy.policyname)} ON public.${identifier(policy.tablename)};`,
      `CREATE POLICY ${identifier(policy.policyname)} ON public.${identifier(policy.tablename)} FOR ${policy.cmd} TO ${identifier(role)}${policy.qual===null?'':` USING (${policy.qual})`}${policy.with_check===null?'':` WITH CHECK (${policy.with_check})`};`);
  }
  const functions=['check_asset_movement_pending_header()','check_asset_movement_pending_item()',...(count===9?['insert_asset_qr_code(bigint,uuid)','protect_asset_qr_code()']:[])];
  for(const signature of functions){
    sql.push(`DO $$ BEGIN IF EXISTS(SELECT 1 FROM pg_proc WHERE oid=${literal('public.'+signature)}::regprocedure AND prosecdef) THEN RAISE EXCEPTION 'Unexpected SECURITY DEFINER'; END IF; END $$;`,
      `ALTER FUNCTION public.${signature} OWNER TO ${identifier(p.owner)};`,
      `REVOKE ALL ON FUNCTION public.${signature} FROM PUBLIC,${[...p.clientRoles,...appRoles].map(identifier).join(',')};`);
  }
  if(count===9)sql.push(`GRANT EXECUTE ON FUNCTION public.insert_asset_qr_code(bigint,uuid) TO ${[p.roles.runtime,p.roles.backfill].map(identifier).join(',')};`);
  sql.push(`GRANT SELECT,INSERT,UPDATE,DELETE ON public._prisma_migrations TO ${identifier(p.owner)};`,
    `GRANT SELECT ON public._prisma_migrations TO ${identifier(p.roles.backfill)};`,
    ...[p.owner,p.roles.migration].map(role=>`ALTER DEFAULT PRIVILEGES FOR ROLE ${identifier(role)} REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;`),
    '-- Other existing principals/default ACLs are not silently removed. Exact profile verification must pass before migration/cutover.',
    '-- Identities are not activated here: credentials/LOGIN and service cutover require the reviewed deployment procedure.',
    'COMMIT;');
  return {sql:sql.join('\n')+'\n',binding,expectations:e};
}

async function main(){
  const args=process.argv.slice(2);
  if(args.length!==4||args[0]!=='--out'||args[2]!=='--admin-role')throw new DeploymentSafetyError('ARGUMENT_INVALID','Use --out new-directory --admin-role reviewed-session-role. Generates SQL only.');
  const target=resolveDeploymentTarget(process.env),out=resolve(args[1]);
  mkdirSync(out,{recursive:true});
  const names=[];
  for(const count of [8,9]){
    const result=renderQrRuntimeProfile({count,target,adminRole:args[3]});
    const name=count===8?'maintenance-8':'post-migration-9';
    writeFileSync(resolve(out,name+'.sql'),result.sql,{flag:'wx'});
    writeFileSync(resolve(out,name+'.expectations.json'),JSON.stringify({targetBinding:result.binding,...result.expectations},null,2)+'\n',{flag:'wx'});
    names.push(name);
  }
  console.log(JSON.stringify({sqlOnly:true,databaseConnections:0,out,stages:names}));
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(error=>{
  console.error(error?.name==='DeploymentSafetyError'?safeFailureMessage(error):'SQL preparation failed; existing artifacts were not overwritten.');process.exitCode=1;
});
