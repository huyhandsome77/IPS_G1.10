import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DeploymentSafetyError } from './deployment-safety.mjs';
import { readQrCatalog, fingerprintQrCatalog } from './qr-catalog.mjs';
import { readSecurityProfile } from '../scripts/inspect-database-security-profile.mjs';

export const APPROVED_QR_PROFILE = 'ips-qr-runtime/1.0.0';
export function loadApprovedQrProfile() {
  const bytes=readFileSync(new URL('../docs/security/qr-runtime-profile-v1.json',import.meta.url));
  const approval=JSON.parse(readFileSync(new URL('../docs/security/qr-runtime-profile-v1.approval.json',import.meta.url)));
  if(approval.version!==APPROVED_QR_PROFILE||approval.status!=='TARGET_APPROVED_PENDING_DEPLOYMENT_VERIFICATION'
    ||approval.sourceSha256!==createHash('sha256').update(bytes).digest('hex'))
    throw new DeploymentSafetyError('QR_PROFILE_APPROVAL_INVALID','Approved profile content changed or approval is missing.');
  return {profile:JSON.parse(bytes),approval};
}
export function qrProfileExpectations(count,profile=loadApprovedQrProfile().profile) {
  if(count!==8&&count!==9)throw new DeploymentSafetyError('QR_PROFILE_STAGE_INVALID','Only maintenance #8 and post-migration #9 are supported.');
  const p=structuredClone(profile), qr=count===9;
  p.readTables=p.readTables.filter(t=>qr||t!=='asset_qr_codes');
  p.insertTables=p.insertTables.filter(t=>qr||t!=='asset_qr_codes');
  p.runtimeSequenceUsage=p.runtimeSequenceUsage.filter(t=>qr||t!=='asset_qr_codes_id_seq');
  const tableGrants={
    [p.roles.runtime]:[...p.readTables.map(t=>`${t}:SELECT`),...p.insertTables.map(t=>`${t}:INSERT`)],
    [p.roles.provisioner]:[...['users','departments','locations','roles','permissions','user_roles','role_permissions','permission_scope_grants'].map(t=>`${t}:SELECT`),...['roles','permissions','user_roles','role_permissions','permission_scope_grants'].map(t=>`${t}:INSERT`)],
    [p.roles.backfill]:['assets:SELECT',...(qr?['asset_qr_codes:SELECT','asset_qr_codes:INSERT']:[])]
  };
  const columnGrants={
    [p.roles.runtime]:[...Object.entries(p.updateColumns).flatMap(([t,cols])=>cols.map(c=>`${t}:${c}:UPDATE`)),...p.lockOnlyTables.map(t=>`${t}:id:UPDATE`)],
    [p.roles.provisioner]:['users:auth_user_id:UPDATE','users:updated_at:UPDATE'],
    [p.roles.backfill]:['assets:id:UPDATE']
  };
  const sequences={
    [p.roles.runtime]:p.runtimeSequenceUsage.map(s=>`${s}:USAGE`),
    [p.roles.provisioner]:['roles','permissions','user_roles','role_permissions','permission_scope_grants'].map(t=>`${t}_id_seq:USAGE`),
    [p.roles.backfill]:qr?['asset_qr_codes_id_seq:USAGE']:[]
  };
  const functions={
    [p.roles.runtime]:qr?['insert_asset_qr_code:EXECUTE']:[],
    [p.roles.provisioner]:[],[p.roles.backfill]:qr?['insert_asset_qr_code:EXECUTE']:[]
  };
  const policies=[];
  const policy=(tables,name,role,cmd,qual,withCheck)=>tables.forEach(t=>policies.push({tablename:t,policyname:name,permissive:'PERMISSIVE',roles:`{${role}}`,cmd,qual,with_check:withCheck}));
  policy(p.readTables,'ips_v1_runtime_read',p.roles.runtime,'SELECT','true',null);
  policy(p.insertTables,'ips_v1_runtime_insert',p.roles.runtime,'INSERT',null,'true');
  policy(Object.keys(p.updateColumns),'ips_v1_runtime_update',p.roles.runtime,'UPDATE','true','true');
  policy(p.lockOnlyTables,'ips_v1_runtime_lock',p.roles.runtime,'UPDATE','true','false');
  policy(['users','departments','locations','roles','permissions','user_roles','role_permissions','permission_scope_grants'],'ips_v1_provision_read',p.roles.provisioner,'SELECT','true',null);
  policy(['roles','permissions','user_roles','role_permissions','permission_scope_grants'],'ips_v1_provision_insert',p.roles.provisioner,'INSERT',null,'true');
  policy(['users'],'ips_v1_provision_identity',p.roles.provisioner,'UPDATE','true','true');
  policy(qr?['assets','asset_qr_codes']:['assets'],'ips_v1_backfill_read',p.roles.backfill,'SELECT','true',null);
  policy(['assets'],'ips_v1_backfill_lock',p.roles.backfill,'UPDATE','true','false');
  if(qr)policy(['asset_qr_codes'],'ips_v1_backfill_insert',p.roles.backfill,'INSERT',null,'true');
  return {profile:p,count,tableGrants,columnGrants,sequences,functions,policies};
}
const equal=(a,b)=>JSON.stringify([...a].sort())===JSON.stringify([...b].sort());
export function evaluateQrSecurityProfile(actual,catalog,count,expectations,structuralManifest) {
  const e=expectations??qrProfileExpectations(count),p=e.profile,errors=[];
  const manifest=structuralManifest??JSON.parse(readFileSync(new URL('./qr-catalog-manifest.json',import.meta.url))).baselines[String(count)];
  const fingerprint=fingerprintQrCatalog(catalog);
  for(const kind of ['columns','constraints','indexes','triggers','functions'])
    if(JSON.stringify(fingerprint[kind])!==JSON.stringify(manifest[kind]))errors.push(`structure:${kind}`);
  const expectedTables=[...p.readTables].sort().map(relname=>({relname,relkind:'r',relpersistence:'p',relrowsecurity:true,relforcerowsecurity:false}));
  if(JSON.stringify(catalog.tables)!==JSON.stringify(expectedTables))errors.push('structure:tables/rls');
  if(!equal(actual.tables.map(t=>t.table_name),p.readTables)||actual.tables.some(t=>!t.rls||t.force_rls||t.owner!==p.owner))errors.push('tables/rls/owner');
  const appRoles=[p.roles.runtime,p.roles.provisioner,p.roles.backfill],identities=[p.owner,...Object.values(p.roles)];
  for(const name of identities){
    const role=actual.roles.find(r=>r.rolname===name);
    if(!role||role.rolsuper||role.rolbypassrls||role.rolcreaterole||role.rolcreatedb||role.rolreplication
      ||role.rolinherit!==(name===p.roles.migration)||(name===p.owner&&role.rolcanlogin))errors.push(`role:${name}`);
  }
  const memberships=actual.memberships.filter(m=>identities.includes(m.member_role)||identities.includes(m.granted_role));
  if(!equal(memberships.map(m=>JSON.stringify([m.granted_role,m.member_role,m.admin_option])),[JSON.stringify([p.owner,p.roles.migration,false])]))errors.push('memberships');
  const clients=new Set(['PUBLIC',...p.clientRoles]);
  for(const kind of ['tableGrants','columnGrants','sequences','functions']){
    if(actual[kind].some(r=>clients.has(r.grantee)))errors.push(`client:${kind}`);
    if(actual[kind].some(r=>r.grantee!==p.owner&&!appRoles.includes(r.grantee)))errors.push(`unreviewed-grantee:${kind}`);
  }
  for(const role of appRoles){
    if(['tableGrants','columnGrants','sequences','functions'].some(k=>actual[k].some(r=>r.grantee===role&&r.is_grantable)))errors.push(`grant-option:${role}`);
    const values={
      tableGrants:actual.tableGrants.filter(r=>r.grantee===role).map(r=>`${r.table_name}:${r.privilege_type}`),
      columnGrants:actual.columnGrants.filter(r=>r.grantee===role).map(r=>`${r.table_name}:${r.column_name}:${r.privilege_type}`),
      sequences:actual.sequences.filter(r=>r.grantee===role).map(r=>`${r.relname}:${r.privilege_type}`),
      functions:actual.functions.filter(r=>r.grantee===role).map(r=>`${r.proname}:${r.privilege_type}`)
    };
    for(const kind of Object.keys(values))if(!equal(values[kind],e[kind][role]))errors.push(`${kind}:${role}`);
  }
  if(actual.sequences.some(r=>r.owner!==p.owner))errors.push('sequence-owner');
  if(actual.functions.some(r=>r.owner!==p.owner||r.security_definer))errors.push('function-owner/security');
  const policyKey=r=>JSON.stringify([r.tablename,r.policyname,r.permissive,r.roles,r.cmd,r.qual,r.with_check]);
  if(!equal(actual.policies.map(policyKey),e.policies.map(policyKey)))errors.push('policies');
  if(actual.schemaGrants.some(r=>r.schema_name==='public'&&r.privilege_type==='CREATE'&&(clients.has(r.grantee)||appRoles.includes(r.grantee))))errors.push('schema-create');
  if(actual.databaseGrants.some(r=>['CREATE','TEMPORARY'].includes(r.privilege_type)&&(clients.has(r.grantee)||appRoles.includes(r.grantee))))errors.push('database-create/temp');
  if(actual.databaseGrants.some(r=>appRoles.includes(r.owner))||actual.schemaGrants.some(r=>appRoles.includes(r.owner)))errors.push('database/schema-owner');
  if([...actual.databaseGrants,...actual.schemaGrants].some(r=>appRoles.includes(r.grantee)&&r.is_grantable))errors.push('database/schema-grant-option');
  for(const role of appRoles){
    if(!actual.schemaGrants.some(r=>r.schema_name==='public'&&r.grantee===role&&r.privilege_type==='USAGE'))errors.push(`schema-usage:${role}`);
    if(!actual.databaseGrants.some(r=>r.grantee===role&&r.privilege_type==='CONNECT'))errors.push(`database-connect:${role}`);
  }
  if(actual.defaultPrivileges.some(r=>[p.owner,p.roles.migration].includes(r.owner)&&r.grantee!==r.owner))errors.push('identity-default-privileges');
  return {version:APPROVED_QR_PROFILE,targetApproved:true,stage:count,pass:errors.length===0,errors,policyCount:actual.policies.length,
    fingerprint,releaseApproved:false,note:'Target approval is not tooling risk acceptance, backup verification, shared deployment approval or runtime activation.'};
}
export async function verifyApprovedQrProfile(db,count){
  loadApprovedQrProfile();
  return evaluateQrSecurityProfile(await readSecurityProfile(db),await readQrCatalog(db),count);
}
export function approvedQrCatalogCheck(env={}){
  if(!env.ASSET_QR_SECURITY_PROFILE)return undefined;
  if(env.ASSET_QR_SECURITY_PROFILE!==APPROVED_QR_PROFILE)throw new DeploymentSafetyError('QR_PROFILE_UNKNOWN','Unknown QR security profile.');
  loadApprovedQrProfile();
  return async(db,count)=>{
    const result=await verifyApprovedQrProfile(db,count);
    if(!result.pass)throw new DeploymentSafetyError('QR_SECURITY_PROFILE_DRIFT',`Approved QR target differs: ${result.errors.join(', ')}. No deployment/backfill was started.`);
  };
}
