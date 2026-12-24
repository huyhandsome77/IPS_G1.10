// Explicit owned disposable target; never reads DATABASE_URL/DIRECT_URL.
import { PrismaClient } from '@prisma/client';
import { readFileSync, realpathSync } from 'node:fs';
import { resolve, dirname, basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fail } from '../prisma/maintenance-deployment-safety.mjs';
import { loadResumeMigrationPlan, inspectResumeHistory } from '../prisma/maintenance-resume-deployment-safety.mjs';
export function resolveResumeLocalTarget(env) {
  let url, runtime;
  try { url = new URL(env.MAINTENANCE_RESUME_REVIEW_DATABASE_URL); runtime = new URL(env.MAINTENANCE_RESUME_REVIEW_RUNTIME_URL); }
  catch { fail('LOCAL_TARGET_REQUIRED', 'Explicit setup and non-owner runtime URLs required.'); }
  const valid = u => u.protocol === 'postgresql:' && u.hostname === '127.0.0.1' && u.port === '54329'
    && /^\/ips_maintenance_resume_[a-z0-9_]+$/.test(u.pathname) && !u.password && !u.search && !u.hash;
  if (!valid(url) || !valid(runtime) || url.username !== 'maintenance_local_admin' || runtime.username !== 'ips_app_runtime_v1'
    || runtime.pathname !== url.pathname || !env.MAINTENANCE_RESUME_REVIEW_DATA_DIR) fail('LOCAL_TARGET_REQUIRED', 'Expected exact isolated Resume identities/target.');
  const directory = realpathSync(env.MAINTENANCE_RESUME_REVIEW_DATA_DIR);
  if (basename(directory) !== 'data' || !/^maintenance-step02-[A-Za-z0-9]+$/.test(basename(dirname(directory)))) fail('LOCAL_TARGET_REQUIRED', 'Owned disposable directory required.');
  let marker;
  try { marker = JSON.parse(readFileSync(join(directory, 'resume-review-owned.json'), 'utf8')); }
  catch { fail('LOCAL_TARGET_REQUIRED', 'Owned resource marker required.'); }
  if (marker.database !== url.pathname.slice(1) || marker.port !== 54329 || marker.directory !== directory
    || typeof marker.systemIdentifier !== 'string') fail('LOCAL_TARGET_REQUIRED', 'Owned resource binding differs.');
  return { url, runtime, directory, marker };
}
export async function assertResumeLocalConnection(db, target) {
  const [r] = await db.$queryRaw`SELECT current_database() AS database,session_user AS role,host(inet_server_addr()) AS host,
    inet_server_port() AS port,current_setting('data_directory') AS directory,current_setting('server_encoding') AS encoding,
    (SELECT system_identifier::text FROM pg_control_system()) AS system_identifier`;
  if (r.database !== target.url.pathname.slice(1) || r.role !== 'maintenance_local_admin' || r.host !== '127.0.0.1'
    || r.port !== 54329 || realpathSync(r.directory) !== target.directory || r.encoding !== 'UTF8'
    || r.system_identifier !== target.marker.systemIdentifier) fail('LOCAL_TARGET_MISMATCH', 'Disposable server fingerprint differs.');
}
export async function assertResumeRuntime(db, target) {
  const [r] = await db.$queryRaw`SELECT current_user AS role,session_user AS session_role,current_database() AS database,
    host(inet_server_addr()) AS host,inet_server_port() AS port,rolsuper,rolbypassrls,rolinherit,rolcreaterole,rolcreatedb,rolreplication,
    pg_has_role(current_user,'ips_migration_owner_v1','MEMBER') AS owner_member,
    EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'
      AND c.relkind IN ('r','p') AND pg_has_role(current_user,c.relowner,'MEMBER')) AS owns
    FROM pg_roles WHERE rolname=current_user`;
  if (r.role !== 'ips_app_runtime_v1' || r.session_role !== r.role || r.database !== target.url.pathname.slice(1)
    || r.host !== '127.0.0.1' || r.port !== 54329 || ['rolsuper','rolbypassrls','rolinherit','rolcreaterole','rolcreatedb','rolreplication','owner_member','owns'].some(k => r[k]))
    fail('UNSAFE_RUNTIME', 'Actual dedicated non-owner runtime required.');
  return r;
}
export async function verifyResumeLocal({ env = process.env, args = [], root = process.cwd() } = {}) {
  if (args.length) fail('ARGUMENT_INVALID', 'Read-only local verification accepts no override/write flags.');
  const target = resolveResumeLocalTarget(env), plan = loadResumeMigrationPlan(root);
  const owner = new PrismaClient({ datasourceUrl: target.url.toString(), log: [] });
  const runtime = new PrismaClient({ datasourceUrl: target.runtime.toString(), log: [] });
  try {
    await assertResumeLocalConnection(owner, target); const role = await assertResumeRuntime(runtime, target);
    const result = await owner.$transaction(async tx => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`; await tx.$executeRaw`SET LOCAL statement_timeout='20s'`;
      return inspectResumeHistory(tx, plan, { runtimeProfile: true });
    }, { isolationLevel: 'RepeatableRead', timeout: 45000 });
    return { ...result, runtime: role };
  } finally { await Promise.allSettled([owner.$disconnect(), runtime.$disconnect()]); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) verifyResumeLocal({ args: process.argv.slice(2) })
  .then(r => console.log(JSON.stringify(r))).catch(e => { console.error(`${e.code ?? 'RESUME_LOCAL_VERIFICATION_FAILED'}: Local verification stopped; sensitive details hidden.`); process.exitCode = 1; });
