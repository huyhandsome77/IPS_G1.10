// Narrow DDL operation selected by the user; this is not runtime-profile approval.
import { readFileSync } from 'node:fs';
import { DeploymentSafetyError } from './deployment-safety.mjs';
import { readQrCatalog, fingerprintQrCatalog } from './qr-catalog.mjs';
import { qrProfileExpectations, loadApprovedQrProfile } from './qr-runtime-profile.mjs';
import { readSecurityProfile } from '../scripts/inspect-database-security-profile.mjs';

export function schemaOnlyRequested(env) {
  if(!env.ASSET_QR_MIGRATION_SCOPE)return false;
  if(env.ASSET_QR_MIGRATION_SCOPE!=='schema-only')
    throw new DeploymentSafetyError('QR_SCOPE_UNKNOWN','Unknown QR migration scope.');
  if(env.ASSET_QR_SECURITY_PROFILE)
    throw new DeploymentSafetyError('QR_SCOPE_CONFLICT','Select schema-only preservation or runtime profile rollout, not both.');
  const decision=JSON.parse(readFileSync(new URL('../docs/security/qr-migration9-schema-only-decision.json',import.meta.url)));
  if(decision.status!=='USER_AUTHORIZED_SCHEMA_ONLY'||decision.migration!=='20261216000000_add_asset_qr_codes'
    ||!decision.backupWaivedForThisMigration||decision.existingDataChangesAllowed||decision.existingSecurityChangesAllowed||decision.releaseBlockersClosed)
    throw new DeploymentSafetyError('QR_SCOPE_NOT_AUTHORIZED','The narrow schema-only operation is not authorized.');
  loadApprovedQrProfile(); // Retain the reviewed RLS=true / FORCE=false specification.
  return true;
}

export async function assertSchemaOnlyCatalog(db,count) {
  const {profile:p}=qrProfileExpectations(count);
  const actual=await readQrCatalog(db),fingerprint=fingerprintQrCatalog(actual);
  const expected=JSON.parse(readFileSync(new URL('./qr-catalog-manifest.json',import.meta.url))).baselines[String(count)];
  const mismatch=['columns','constraints','indexes','triggers','functions'].filter(kind=>JSON.stringify(fingerprint[kind])!==JSON.stringify(expected[kind]));
  const tables=[...p.readTables].sort().map(relname=>({relname,relkind:'r',relpersistence:'p',relrowsecurity:true,relforcerowsecurity:false}));
  if(JSON.stringify(actual.tables)!==JSON.stringify(tables))mismatch.push('tables/rls');
  if(mismatch.length)throw new DeploymentSafetyError('CATALOG_DRIFT',`Schema-only catalog differs: ${mismatch.join(', ')}. No new migration was started.`);
  if(count===8){
    const conflicts=await db.$queryRaw`SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relname IN ('asset_qr_codes','asset_qr_codes_id_seq','asset_qr_codes_pkey','asset_qr_codes_asset_id_key','asset_qr_codes_token_key')`;
    const routines=await db.$queryRaw`SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='public' AND p.proname IN ('insert_asset_qr_code','protect_asset_qr_code')`;
    if(conflicts.length||routines.length)throw new DeploymentSafetyError('QR_SCHEMA_CONFLICT','Existing QR objects conflict with pending migration #9.');
  }
}

export async function captureExistingQrState(db) {
  await db.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
  const security=await readSecurityProfile(db);
  security.session={role:security.session.role};
  // Only objects created by unchanged #9 are excluded from the before/after comparison.
  security.tables=security.tables.filter(r=>r.table_name!=='asset_qr_codes');
  security.policies=security.policies.filter(r=>r.tablename!=='asset_qr_codes');
  for(const key of ['tableGrants','columnGrants'])security[key]=security[key].filter(r=>r.table_name!=='asset_qr_codes');
  security.sequences=security.sequences.filter(r=>r.relname!=='asset_qr_codes_id_seq');
  security.functions=security.functions.filter(r=>!['insert_asset_qr_code','protect_asset_qr_code'].includes(r.proname));
  const data=[],sequences=[];
  for(const table of qrProfileExpectations(8).profile.readTables){
    if(!/^[a-z_]+$/.test(table))throw new DeploymentSafetyError('QR_IDENTIFIER_INVALID','Unexpected table identifier.');
    // PostgreSQL hashes rows internally; user records/credentials never leave the database.
    const [rows]=await db.$queryRawUnsafe(`SELECT count(*)::text AS count,
      encode(sha256(convert_to(coalesce(string_agg(encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex'),'' ORDER BY id),''),'UTF8')),'hex') AS sha256
      FROM public."${table}" t`);
    const [sequence]=await db.$queryRawUnsafe(`SELECT last_value::text AS last_value,is_called FROM public."${table}_id_seq"`);
    data.push({table,...rows});sequences.push({name:table+'_id_seq',...sequence});
  }
  return {security,data,sequences};
}

export function assertExistingQrStateUnchanged(before,after) {
  const changed=['security','data','sequences'].filter(key=>JSON.stringify(before[key])!==JSON.stringify(after[key]));
  if(changed.length)throw new DeploymentSafetyError('QR_POSTDEPLOY_STATE_CHANGED',`Migration completed, but existing ${changed.join(', ')} changed during the verification window. Stop and inspect; do not retry automatically.`);
}

export async function verifyNewQrClientDenials(db) {
  const grants=await db.$queryRaw`SELECT c.relname,a.privilege_type FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault(CASE WHEN c.relkind='S' THEN 'S'::"char" ELSE 'r'::"char" END,c.relowner))) a
    LEFT JOIN pg_roles r ON r.oid=a.grantee WHERE n.nspname='public' AND c.relname IN ('asset_qr_codes','asset_qr_codes_id_seq')
    AND (a.grantee=0 OR r.rolname IN ('anon','authenticated'))`;
  const routines=await db.$queryRaw`SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a LEFT JOIN pg_roles r ON r.oid=a.grantee
    WHERE n.nspname='public' AND p.proname IN ('insert_asset_qr_code','protect_asset_qr_code') AND (a.grantee=0 OR r.rolname IN ('anon','authenticated'))`;
  if(grants.length||routines.length)throw new DeploymentSafetyError('QR_POSTDEPLOY_CLIENT_ACCESS','Migration completed but QR client-deny verification failed. Stop and inspect.');
}
