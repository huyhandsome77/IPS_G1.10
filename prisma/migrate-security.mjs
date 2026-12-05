import { PrismaClient } from '@prisma/client';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { CURRENT_MIGRATIONS, MIGRATIONS, SECURITY_MIGRATION, DeploymentSafetyError, loadMigrationPlan,
  assertPlanUnchanged, resolveDeploymentTarget, safeFailureMessage } from './deployment-safety.mjs';

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL('../', import.meta.url));
export function validateSecurityHistory(rows, tables, plan) {
  if (JSON.stringify(plan.names) !== JSON.stringify(CURRENT_MIGRATIONS)) throw new DeploymentSafetyError('LOCAL_CHAIN_MISMATCH', 'Expected the reviewed six-migration chain.');
  const names = rows.map(row => row.migration_name);
  if (![MIGRATIONS, CURRENT_MIGRATIONS].some(chain => JSON.stringify(names) === JSON.stringify(chain)) ||
      rows.some(row => !row.finished || row.rolled_back || row.checksum !== plan.checksums[row.migration_name]))
    throw new DeploymentSafetyError('HISTORY_CONFLICT', 'Migration history/checksums require review; no reset or automatic recovery.');
  const applied = names.includes(SECURITY_MIGRATION);
  if ((!applied && tables.length !== 0) || (applied && tables.length !== 5))
    throw new DeploymentSafetyError('RBAC_RELATIONS_CONFLICT', 'RBAC tables and migration history disagree.');
  return { pending: applied ? [] : [SECURITY_MIGRATION] };
}
export async function securityPreflight(target, plan) {
  const db = new PrismaClient({ datasourceUrl: target.connectionString, log: [] });
  try {
    return await db.$transaction(async tx => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      await tx.$executeRaw`SET LOCAL statement_timeout = '10000ms'`;
      const identity = await tx.$queryRaw`SELECT current_database() AS name, current_setting('transaction_read_only') AS read_only`;
      if (identity[0]?.name !== target.database || identity[0]?.read_only !== 'on') throw new DeploymentSafetyError('TARGET_MISMATCH', 'Connected target differs from approval.');
      const rows = await tx.$queryRaw`SELECT migration_name, checksum, finished_at IS NOT NULL AS finished,
        rolled_back_at IS NOT NULL AS rolled_back FROM public._prisma_migrations ORDER BY migration_name`;
      const tables = await tx.$queryRaw`SELECT tablename FROM pg_tables WHERE schemaname='public'
        AND tablename IN ('roles','permissions','user_roles','role_permissions','permission_scope_grants')`;
      return validateSecurityHistory(rows, tables, plan);
    }, { timeout: 15000 });
  } finally { await db.$disconnect(); }
}
export async function deploySecurity({ env = process.env, apply = false, preflight = securityPreflight,
  spawn = spawnSync, log = console.log } = {}) {
  const target = resolveDeploymentTarget(env);
  const plan = loadMigrationPlan(root);
  const result = await preflight(target, plan);
  assertPlanUnchanged(plan);
  if (JSON.stringify(plan.names) !== JSON.stringify(CURRENT_MIGRATIONS) ||
      ![JSON.stringify([]), JSON.stringify([SECURITY_MIGRATION])].includes(JSON.stringify(result.pending)))
    throw new DeploymentSafetyError('SECURITY_PENDING_MISMATCH', 'Only the single RBAC migration may be pending.');
  log(result.pending.length ? 'Read-only preflight passed: RBAC migration pending.' : 'RBAC migration already applied.');
  if (!apply || !result.pending.length) return 0;
  const resultProcess = spawn(process.execPath, [require.resolve('prisma/build/index.js'), 'migrate', 'deploy', '--schema', resolve(root, 'prisma/schema.prisma')],
    { cwd: root, env: { ...env, DATABASE_URL: target.connectionString, DIRECT_URL: target.connectionString },
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 8 * 1024 * 1024 });
  if (resultProcess.error || resultProcess.signal || resultProcess.status !== 0)
    throw new DeploymentSafetyError('SECURITY_DEPLOY_FAILED', 'RBAC deployment did not succeed. Inspect history before retrying; output hidden.');
  log('RBAC migration applied; no account or permission granted.');
  return 0;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.some(arg => arg !== '--apply')) { console.error('Only --apply is supported; default is read-only.'); process.exitCode = 1; }
  else deploySecurity({ apply: args.includes('--apply') }).catch(error => { console.error(safeFailureMessage(error)); process.exitCode = 1; });
}
