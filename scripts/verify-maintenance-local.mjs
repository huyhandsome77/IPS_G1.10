// Explicit local target only. Never falls back to DATABASE_URL or DIRECT_URL.
import { PrismaClient } from '@prisma/client';
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fail, loadMaintenanceMigrationPlan, inspectMaintenanceHistory } from '../prisma/maintenance-deployment-safety.mjs';

export function resolveMaintenanceLocalTarget(env) {
  let url;
  try { url = new URL(env.MAINTENANCE_REVIEW_DATABASE_URL); } catch { fail('LOCAL_TARGET_REQUIRED', 'Explicit isolated Maintenance target required.'); }
  if (url.protocol !== 'postgresql:' || url.hostname !== '127.0.0.1' || url.port !== '54329'
    || !/^\/ips_maintenance_[a-z0-9_]+$/.test(url.pathname) || url.username !== 'maintenance_local_admin'
    || url.password || url.search || url.hash || !env.MAINTENANCE_REVIEW_DATA_DIR)
    fail('LOCAL_TARGET_REQUIRED', 'Expected the dedicated loopback :54329 Maintenance database and exact data-directory fingerprint.');
  return { url, directory: realpathSync(env.MAINTENANCE_REVIEW_DATA_DIR) };
}

export async function assertMaintenanceLocalConnection(db, target) {
  const [row] = await db.$queryRaw`SELECT current_database() AS database,session_user AS role,
    host(inet_server_addr()) AS host,inet_server_port() AS port,current_setting('data_directory') AS directory`;
  if (row.database !== target.url.pathname.slice(1) || row.role !== 'maintenance_local_admin'
    || row.host !== '127.0.0.1' || row.port !== 54329 || realpathSync(row.directory) !== target.directory)
    fail('LOCAL_TARGET_MISMATCH', 'Isolated server fingerprint mismatch.');
}

export async function verifyMaintenanceLocal({ env = process.env, args = [], root = process.cwd() } = {}) {
  if (args.length) fail('ARGUMENT_INVALID', 'Read-only verification accepts no write or override flags.');
  const target = resolveMaintenanceLocalTarget(env), plan = loadMaintenanceMigrationPlan(root);
  const db = new PrismaClient({ datasourceUrl: target.url.toString(), log: [] });
  try {
    await assertMaintenanceLocalConnection(db, target);
    return await db.$transaction(async tx => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      await tx.$executeRaw`SET LOCAL statement_timeout='20s'`;
      return inspectMaintenanceHistory(tx, plan, { runtimeProfile: true });
    }, { isolationLevel: 'RepeatableRead', timeout: 45000 });
  } finally { await db.$disconnect(); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  verifyMaintenanceLocal({ args: process.argv.slice(2) }).then(v => console.log(JSON.stringify(v)))
    .catch(e => { console.error(`${e.code ?? 'LOCAL_VERIFICATION_FAILED'}: Local verification stopped; connection details hidden.`); process.exitCode = 1; });
}
