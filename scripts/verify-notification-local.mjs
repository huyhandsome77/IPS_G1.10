// READ ONLY local stage verifier. No migration/apply/backfill capability.
import { PrismaClient } from '@prisma/client';
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DeploymentSafetyError, safeFailureMessage } from '../prisma/deployment-safety.mjs';
import { loadNotificationMigrationPlan, inspectNotificationHistory } from '../prisma/notification-deployment-safety.mjs';

export function resolveNotificationLocalTarget(env) {
  let url;
  try { url = new URL(env.NOTIFICATION_REVIEW_DATABASE_URL); }
  catch { throw new DeploymentSafetyError('LOCAL_TARGET_REQUIRED', 'Set a dedicated local Notification review URL; value hidden.'); }
  if (url.protocol !== 'postgresql:' || url.hostname !== '127.0.0.1' || !url.port || url.password || url.hash || url.search
    || url.username !== 'notification_local_admin' || !/^\/ips_notification_[a-z0-9_]+$/.test(url.pathname)
    || !env.NOTIFICATION_REVIEW_DATA_DIR)
    throw new DeploymentSafetyError('LOCAL_TARGET_REQUIRED', 'Only a fingerprinted isolated loopback Notification cluster is supported.');
  return url;
}

export async function verifyNotificationLocal({ env = process.env, args = process.argv.slice(2), log = console.log } = {}) {
  if (args.length > 1 || args.some(arg => arg !== '--profile'))
    throw new DeploymentSafetyError('ARGUMENT_INVALID', 'Read-only verification only; optional --profile. No --apply.');
  const url = resolveNotificationLocalTarget(env), plan = loadNotificationMigrationPlan(process.cwd());
  const db = new PrismaClient({ datasourceUrl: url.toString(), log: [] });
  try {
    const result = await db.$transaction(async tx => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      await tx.$executeRaw`SET LOCAL statement_timeout='15s'`;
      const [server] = await tx.$queryRaw`SELECT current_setting('data_directory') AS directory,
        host(inet_server_addr()) AS host,inet_server_port() AS port,current_database() AS name,
        current_user AS role,current_setting('transaction_read_only') AS read_only`;
      if (realpathSync(server.directory) !== realpathSync(env.NOTIFICATION_REVIEW_DATA_DIR) || server.host !== '127.0.0.1'
        || server.port !== Number(url.port) || server.name !== url.pathname.slice(1)
        || server.role !== 'notification_local_admin' || server.read_only !== 'on')
        throw new DeploymentSafetyError('LOCAL_TARGET_MISMATCH', 'Local database fingerprint mismatch.');
      return inspectNotificationHistory(tx, plan, { runtimeProfile: args.includes('--profile') });
    }, { isolationLevel: 'RepeatableRead', timeout: 20000 });
    log(JSON.stringify({ readOnly: true, check: args.includes('--profile') ? 'local-runtime-profile' : 'structural-only', ...result }));
    return 0;
  } finally { await db.$disconnect(); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  verifyNotificationLocal().then(code => { process.exitCode = code; })
    .catch(error => { console.error(safeFailureMessage(error)); process.exitCode = 1; });
}
