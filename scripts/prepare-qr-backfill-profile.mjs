// Produce review artifacts only. No connection, role change or QR insertion here.
import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {resolveDeploymentTarget,DeploymentSafetyError,safeFailureMessage} from '../prisma/deployment-safety.mjs';
import {loadQrMigrationPlan} from '../prisma/qr-deployment-safety.mjs';
import {BACKFILL_PROFILE,loadBackfillProfile,backfillTargetBinding,validateApprovedAssetIds} from '../prisma/qr-backfill-profile.mjs';
const identifier=value=>{
  if(!/^[a-z_][a-z_0-9]*$/.test(value))throw new DeploymentSafetyError('SQL_IDENTIFIER_INVALID','Expected a reviewed SQL identifier.');
  return '"'+value+'"';
};
const literal=value=>value===null?'NULL':"'"+String(value).replaceAll("'","''")+"'";
export function renderQrBackfillProfile({target,administratorRole,backfillUsername,assetIds,qrBaseUrl,root=process.cwd()}) {
  const {profile:p,sourceSha256}=loadBackfillProfile();
  identifier(target.database);identifier(administratorRole);
  if(backfillUsername!==p.role&&!new RegExp('^'+p.role+'\\.[a-z0-9]+$').test(backfillUsername))
    throw new DeploymentSafetyError('BACKFILL_IDENTITY_INVALID','Specify the dedicated SQL role or its exact Session-pooler username.');
  const role=identifier(p.role),backfillTarget={...target,username:backfillUsername};
  const binding=backfillTargetBinding(backfillTarget,administratorRole),plan=loadQrMigrationPlan(root);
  const approval={status:'PENDING_APPROVAL',profile:BACKFILL_PROFILE,sourceSha256,targetBinding:binding,
    target:{host:target.host,port:target.port,database:target.database,username:backfillUsername},administratorRole,
    assetIds:validateApprovedAssetIds(assetIds),qrBaseUrl,userStatement:'',operationOnly:true,productionReleaseApproved:false,
    acceptExistingRuntimeSecurityForThisOperation:false,acceptInheritedPublicTemporary:false,acceptToolingRiskForThisOperation:false};
  const sql=[
    '-- PENDING APPROVAL: least-privilege QR backfill only, not runtime cutover.',
    '-- This changes only grants for ips_qr_backfill_v1 and its five policies.',
    '-- No owner/schema/migration changes, PUBLIC revokes, passwords or QR insertion.',
    '-- Execute only after reviewing the profile, explicit operation exceptions and target.',
    `-- Target binding: ${binding}; profile SHA256: ${sourceSha256}.`,
    'BEGIN;',"SET LOCAL lock_timeout='5s';","SET LOCAL statement_timeout='30s';",
    `DO $$ BEGIN
  IF current_database()<>${literal(target.database)} OR session_user<>${literal(administratorRole)}
    OR current_setting('ips.qr_backfill_profile_target',true) IS DISTINCT FROM ${literal(binding)} THEN
    RAISE EXCEPTION 'Wrong backfill target/session binding';
  END IF;
  IF (SELECT count(*) FROM public._prisma_migrations)<>9
    OR EXISTS(SELECT 1 FROM public._prisma_migrations WHERE finished_at IS NULL OR rolled_back_at IS NOT NULL)
    OR EXISTS(SELECT migration_name,checksum FROM public._prisma_migrations EXCEPT SELECT * FROM (VALUES
      ${plan.names.map(name=>'('+literal(name)+','+literal(plan.checksums[name])+')').join(',\n      ')}
    ) AS expected(name,checksum)) THEN RAISE EXCEPTION 'Migration history/checksum mismatch'; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=${literal(p.role)} AND NOT (rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolreplication OR rolinherit)) THEN
    RAISE EXCEPTION 'Dedicated backfill role missing or unsafe'; END IF;
  IF EXISTS(SELECT 1 FROM pg_auth_members m JOIN pg_roles parent ON parent.oid=m.roleid JOIN pg_roles member ON member.oid=m.member
    WHERE member.rolname=${literal(p.role)} OR (parent.rolname=${literal(p.role)} AND member.rolname<>${literal(administratorRole)})) THEN
    RAISE EXCEPTION 'Unexpected backfill role membership'; END IF;
  IF (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'
      AND c.relname IN ('assets','asset_qr_codes','_prisma_migrations') AND c.relrowsecurity AND NOT c.relforcerowsecurity)<>3 THEN
    RAISE EXCEPTION 'Expected existing RLS configuration on assets, QR and history'; END IF;
  IF EXISTS(SELECT 1 FROM pg_proc WHERE oid IN ('public.insert_asset_qr_code(bigint,uuid)'::regprocedure,'public.protect_asset_qr_code()'::regprocedure) AND prosecdef) THEN
    RAISE EXCEPTION 'Unexpected SECURITY DEFINER QR helper'; END IF;
END $$;`,
    `GRANT CONNECT ON DATABASE ${identifier(target.database)} TO ${role};`,
    `GRANT USAGE ON SCHEMA public TO ${role};`,
    `GRANT SELECT ON TABLE public._prisma_migrations,public.assets,public.asset_qr_codes TO ${role};`,
    `GRANT UPDATE (id) ON TABLE public.assets TO ${role};`,
    `GRANT INSERT ON TABLE public.asset_qr_codes TO ${role};`,
    `GRANT USAGE ON SEQUENCE public.asset_qr_codes_id_seq TO ${role};`,
    `GRANT EXECUTE ON FUNCTION public.insert_asset_qr_code(bigint,uuid) TO ${role};`
  ];
  for(const policy of p.policies){
    sql.push(`DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=${literal(policy.table)} AND policyname=${literal(policy.name)}) THEN
    IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=${literal(policy.table)} AND policyname=${literal(policy.name)}
      AND permissive='PERMISSIVE' AND roles::text=${literal('{'+p.role+'}')} AND cmd=${literal(policy.command)}
      AND qual IS NOT DISTINCT FROM ${literal(policy.using)} AND with_check IS NOT DISTINCT FROM ${literal(policy.check)}) THEN
      RAISE EXCEPTION 'Existing backfill policy differs; review instead of replacing it'; END IF;
  ELSE
    CREATE POLICY ${identifier(policy.name)} ON public.${identifier(policy.table)} FOR ${policy.command} TO ${role}${policy.using===null?'':` USING (${policy.using})`}${policy.check===null?'':` WITH CHECK (${policy.check})`};
  END IF;
END $$;`);
  }
  sql.push('-- Read-only verification as the dedicated role must pass before dry-run/apply.','COMMIT;');
  return {sql:sql.join('\n')+'\n',approval,binding};
}
async function main(){
  const args=process.argv.slice(2),values={};
  const allowed=new Set(['--out','--admin-role','--backfill-user','--asset-ids']);
  if(args.length!==8)throw new DeploymentSafetyError('ARGUMENT_INVALID','Use --out new-directory --admin-role reviewed-role --backfill-user exact-username --asset-ids comma-separated-IDs.');
  for(let i=0;i<args.length;i+=2){if(!allowed.has(args[i])||values[args[i]])throw new DeploymentSafetyError('ARGUMENT_INVALID','Unknown or duplicate preparation argument.');values[args[i]]=args[i+1];}
  const target=resolveDeploymentTarget(process.env),out=resolve(values['--out']);
  const result=renderQrBackfillProfile({target,administratorRole:values['--admin-role'],backfillUsername:values['--backfill-user'],assetIds:values['--asset-ids'].split(','),qrBaseUrl:process.env.ASSET_QR_BASE_URL});
  mkdirSync(out,{recursive:true});
  writeFileSync(resolve(out,'backfill-role.sql'),result.sql,{flag:'wx'});
  writeFileSync(resolve(out,'approval.pending.json'),JSON.stringify(result.approval,null,2)+'\n',{flag:'wx'});
  console.log(JSON.stringify({sqlOnly:true,databaseConnections:0,profile:BACKFILL_PROFILE,status:'PENDING_APPROVAL',out}));
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(error=>{console.error(safeFailureMessage(error));process.exitCode=1;});
