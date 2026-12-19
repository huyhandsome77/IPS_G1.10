// Checks the proposed LOCAL profile. It never approves it or replaces migrate/backfill gates.
import { readFileSync } from 'node:fs';
import { readSecurityProfile } from './inspect-database-security-profile.mjs';
import { readQrCatalog, fingerprintQrCatalog } from '../prisma/qr-catalog.mjs';
export const proposedProfile=JSON.parse(readFileSync(new URL('../docs/security/qr-runtime-profile-v1.json',import.meta.url)));
const sorted=x=>[...x].sort();
const equal=(a,b)=>JSON.stringify(sorted(a))===JSON.stringify(sorted(b));
export async function verifyProposedQrProfile(db) {
  const p=proposedProfile, actual=await readSecurityProfile(db), errors=[];
  const structural=fingerprintQrCatalog(await readQrCatalog(db));
  const expected=JSON.parse(readFileSync(new URL('../prisma/qr-catalog-manifest.json',import.meta.url))).baselines['9'];
  for(const kind of ['columns','constraints','indexes','triggers','functions'])
    if(JSON.stringify(structural[kind])!==JSON.stringify(expected[kind])) errors.push(`structure:${kind}`);
  if(!equal(actual.tables.map(t=>t.table_name),p.readTables)||actual.tables.some(t=>!t.rls||t.force_rls||t.owner!==p.owner)) errors.push('tables/rls/owner');
  const clients=new Set(['PUBLIC',...p.clientRoles]);
  for(const kind of ['tableGrants','columnGrants','sequences','functions'])
    if(actual[kind].some(r=>clients.has(r.grantee)))errors.push(`client:${kind}`);
  const roles=Object.values(p.roles), appRoles=roles.filter(r=>r!==p.roles.migration);
  for(const role of [...roles,p.owner]) {
    const r=actual.roles.find(r=>r.rolname===role);
    if(!r||r.rolsuper||r.rolbypassrls||r.rolcreaterole||r.rolcreatedb||r.rolreplication||(appRoles.includes(role)&&r.rolinherit))errors.push(`role:${role}`);
  }
  if(actual.memberships.some(m=>[...roles,p.owner].includes(m.member_role)&&
    !(m.member_role===p.roles.migration&&m.granted_role===p.owner&&!m.admin_option)))errors.push('memberships');
  const tableExpected={
    [p.roles.runtime]:[...p.readTables.map(t=>`${t}:SELECT`),...p.insertTables.map(t=>`${t}:INSERT`)],
    [p.roles.provisioner]:[...['users','departments','locations','roles','permissions','user_roles','role_permissions','permission_scope_grants'].map(t=>`${t}:SELECT`),
      ...['roles','permissions','user_roles','role_permissions','permission_scope_grants'].map(t=>`${t}:INSERT`)],
    [p.roles.backfill]:['assets:SELECT','asset_qr_codes:SELECT','asset_qr_codes:INSERT']
  };
  const columnExpected={
    [p.roles.runtime]:[...Object.entries(p.updateColumns).flatMap(([t,cols])=>cols.map(c=>`${t}:${c}:UPDATE`)),...p.lockOnlyTables.map(t=>`${t}:id:UPDATE`)],
    [p.roles.provisioner]:['users:auth_user_id:UPDATE','users:updated_at:UPDATE'],
    [p.roles.backfill]:['assets:id:UPDATE']
  };
  const seqExpected={
    [p.roles.runtime]:p.runtimeSequenceUsage.map(s=>`${s}:USAGE`),
    [p.roles.provisioner]:['roles','permissions','user_roles','role_permissions','permission_scope_grants'].map(t=>`${t}_id_seq:USAGE`),
    [p.roles.backfill]:['asset_qr_codes_id_seq:USAGE']
  };
  for(const role of appRoles) {
    if(['tableGrants','columnGrants','sequences','functions'].some(k=>actual[k].some(r=>r.grantee===role&&r.is_grantable)))errors.push(`grantOption:${role}`);
    if(!equal(actual.tableGrants.filter(r=>r.grantee===role).map(r=>`${r.table_name}:${r.privilege_type}`),tableExpected[role]))errors.push(`tableGrants:${role}`);
    if(!equal(actual.columnGrants.filter(r=>r.grantee===role).map(r=>`${r.table_name}:${r.column_name}:${r.privilege_type}`),columnExpected[role]))errors.push(`columnGrants:${role}`);
    if(!equal(actual.sequences.filter(r=>r.grantee===role).map(r=>`${r.relname}:${r.privilege_type}`),seqExpected[role]))errors.push(`sequences:${role}`);
    const functions=actual.functions.filter(r=>r.grantee===role).map(r=>`${r.proname}:${r.privilege_type}`);
    if(!equal(functions,role===p.roles.provisioner?[]:['insert_asset_qr_code:EXECUTE']))errors.push(`execute:${role}`);
  }
  if(actual.functions.some(f=>f.security_definer||f.owner!==p.owner))errors.push('function-security/owner');
  const policies=[];
  const policy=(tables,name,role,cmd,qual,check)=>tables.forEach(t=>policies.push(JSON.stringify([t,name,'PERMISSIVE',`{${role}}`,cmd,qual,check])));
  policy(p.readTables,'ips_v1_runtime_read',p.roles.runtime,'SELECT','true',null);
  policy(p.insertTables,'ips_v1_runtime_insert',p.roles.runtime,'INSERT',null,'true');
  policy(Object.keys(p.updateColumns),'ips_v1_runtime_update',p.roles.runtime,'UPDATE','true','true');
  policy(p.lockOnlyTables,'ips_v1_runtime_lock',p.roles.runtime,'UPDATE','true','false');
  policy(['users','departments','locations','roles','permissions','user_roles','role_permissions','permission_scope_grants'],'ips_v1_provision_read',p.roles.provisioner,'SELECT','true',null);
  policy(['roles','permissions','user_roles','role_permissions','permission_scope_grants'],'ips_v1_provision_insert',p.roles.provisioner,'INSERT',null,'true');
  policy(['users'],'ips_v1_provision_identity',p.roles.provisioner,'UPDATE','true','true');
  policy(['assets','asset_qr_codes'],'ips_v1_backfill_read',p.roles.backfill,'SELECT','true',null);
  policy(['assets'],'ips_v1_backfill_lock',p.roles.backfill,'UPDATE','true','false');
  policy(['asset_qr_codes'],'ips_v1_backfill_insert',p.roles.backfill,'INSERT',null,'true');
  if(!equal(actual.policies.map(r=>JSON.stringify([r.tablename,r.policyname,r.permissive,r.roles,r.cmd,r.qual,r.with_check])),policies)) errors.push('policies');
  return {version:p.version,status:p.status,approved:false,pass:errors.length===0,errors,
    policyCount:actual.policies.length,structuralFingerprint:structural,
    otherTableGrantees:sorted(new Set(actual.tableGrants.map(r=>r.grantee).filter(r=>!appRoles.includes(r)&&r!==p.owner))),
    note:'Local capability check only. Other principals, schema/database/default ACLs and deployment approval need separate review.'};
}
