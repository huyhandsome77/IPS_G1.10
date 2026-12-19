import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { resolveDeploymentTarget, DeploymentSafetyError, safeFailureMessage } from './deployment-safety.mjs';
import { inspectQrHistory, loadQrMigrationPlan } from './qr-deployment-safety.mjs';
import { approvedQrCatalogCheck } from './qr-runtime-profile.mjs';
import { schemaOnlyRequested, assertSchemaOnlyCatalog, captureExistingQrState, assertExistingQrStateUnchanged, verifyNewQrClientDenials } from './qr-schema-only.mjs';

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL('../', import.meta.url));
export async function deployQr({ env = process.env, args = process.argv.slice(2), ClientClass, spawn = spawnSync, log = console.log } = {}) {
  if (args.some(arg => arg !== '--apply') || args.length > 1)
    throw new DeploymentSafetyError('ARGUMENT_INVALID', 'Default is read-only; only --apply is supported.');
  const target = resolveDeploymentTarget(env);
  const plan = loadQrMigrationPlan(root);
  const schemaOnly = schemaOnlyRequested(env);
  const catalogCheck = schemaOnly ? assertSchemaOnlyCatalog : approvedQrCatalogCheck(env);
  const Client = ClientClass ?? (await import('@prisma/client')).PrismaClient;
  const db = new Client({ datasourceUrl: target.connectionString, log: [] });
  let result, before;
  try {
    result = await db.$transaction(async tx => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      await tx.$executeRaw`SET LOCAL search_path = pg_catalog, public`;
      await tx.$executeRaw`SET LOCAL statement_timeout = '10s'`;
      const [identity] = await tx.$queryRaw`SELECT current_database() AS name, current_setting('transaction_read_only') AS read_only`;
      if (identity.name !== target.database || identity.read_only !== 'on')
        throw new DeploymentSafetyError('TARGET_MISMATCH', 'Connected database differs from the approved target.');
      const status = await inspectQrHistory(tx, plan, false, catalogCheck);
      const [qr] = await tx.$queryRaw`SELECT to_regclass('public.asset_qr_codes')::text AS name`;
      if (Boolean(qr.name) !== !status.pending.length)
        throw new DeploymentSafetyError('QR_SCHEMA_CONFLICT', 'QR table and migration history disagree.');
      if (schemaOnly && status.pending.length && args.includes('--apply')) before = await captureExistingQrState(tx);
      return status;
    }, { isolationLevel: 'RepeatableRead', timeout: schemaOnly ? 90000 : 20000 });
  } finally { await db.$disconnect(); }
  log(result.pending.length ? 'Read-only preflight passed: QR migration pending.' : 'QR migration already applied.');
  if (!args.includes('--apply') || !result.pending.length) return 0;
  if (env.ASSET_QR_MIGRATION_APPROVAL !== 'approved-migration-9')
    throw new DeploymentSafetyError('QR_MIGRATION_NOT_APPROVED', 'Applying Migration #9 requires separate deployment approval.');
  if (JSON.stringify(plan) !== JSON.stringify(loadQrMigrationPlan(root)))
    throw new DeploymentSafetyError('LOCAL_FILES_CHANGED', 'Migration files changed after preflight.');
  const execution = spawn(process.execPath, [require.resolve('prisma/build/index.js'), 'migrate', 'deploy', '--schema', resolve(root, 'prisma/schema.prisma')],
    { cwd: root, env: { ...env, DATABASE_URL: target.connectionString, DIRECT_URL: target.connectionString }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  if (execution.error || execution.signal || execution.status !== 0)
    throw new DeploymentSafetyError('QR_DEPLOY_FAILED', 'QR deployment failed; inspect migration history before retrying. Details hidden.');
  if (schemaOnly) {
    const verification = new Client({ datasourceUrl: target.connectionString, log: [] });
    try {
      await verification.$transaction(async tx => {
        await tx.$executeRaw`SET TRANSACTION READ ONLY`;
        await tx.$executeRaw`SET LOCAL statement_timeout = '10s'`;
        await inspectQrHistory(tx, plan, true, assertSchemaOnlyCatalog);
        assertExistingQrStateUnchanged(before, await captureExistingQrState(tx));
        await verifyNewQrClientDenials(tx);
        const [rows] = await tx.$queryRaw`SELECT count(*)::int AS count FROM public.asset_qr_codes`;
        if (rows.count !== 0) throw new DeploymentSafetyError('QR_POSTDEPLOY_ROWS_PRESENT', 'Migration completed but QR rows appeared during the verification window; inspect concurrent writers.');
      }, { isolationLevel: 'RepeatableRead', timeout: 90000 });
    } finally { await verification.$disconnect(); }
    log('Schema-only verification passed: existing 17 tables, data, sequences and security unchanged; QR table empty; PUBLIC/anon/authenticated denied.');
  }
  log('QR migration applied. Runtime provisioning and approved backfill are separate steps.');
  return 0;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  deployQr().then(status => { process.exitCode = status; }).catch(error => {
    console.error(safeFailureMessage(error)); process.exitCode = 1;
  });
}
