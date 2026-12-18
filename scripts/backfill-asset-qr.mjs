import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveDeploymentTarget, DeploymentSafetyError, safeFailureMessage } from '../prisma/deployment-safety.mjs';
import { inspectQrHistory, loadQrMigrationPlan } from '../prisma/qr-deployment-safety.mjs';
import { approvedQrCatalogCheck } from '../prisma/qr-runtime-profile.mjs';
import { BACKFILL_PROFILE, scopedBackfillCatalogCheck, scopedAssetFilter } from '../prisma/qr-backfill-profile.mjs';

export function resolveBackfillOptions(env, args = []) {
  if (args.some(arg => arg !== '--apply' && arg !== '--dry-run') || new Set(args).size !== args.length || args.length > 1)
    throw new DeploymentSafetyError('ARGUMENT_INVALID', 'Use --dry-run (default) or --apply.');
  // Deliberately never fall back to application DATABASE_URL or load .env.
  const target = resolveDeploymentTarget({ ...env, DIRECT_URL: env.ASSET_QR_BACKFILL_DATABASE_URL });
  const apply = args.includes('--apply');
  if (apply && (env.ASSET_QR_BACKFILL_APPROVAL !== 'approved-backfill' || env.ASSET_QR_BACKFILL_CONFIRM_DB !== target.database))
    throw new DeploymentSafetyError('BACKFILL_NOT_APPROVED', 'Writing requires explicit backfill approval and matching database confirmation.');
  return { target, apply };
}

const tokenCollision = error => error?.code === 'P2010' && error.meta?.code === 'PQR01';

export async function qrBackfillStats(db) {
  const [row] = await db.$queryRaw`SELECT count(*)::int AS total,
    count(*) FILTER (WHERE q.id IS NOT NULL)::int AS "alreadyHasQr",
    count(*) FILTER (WHERE q.id IS NULL)::int AS missing
    FROM public.assets a LEFT JOIN public.asset_qr_codes q ON q.asset_id = a.id WHERE a.deleted_at IS NULL`;
  return row;
}

export async function backfillAssetQr(db, { apply = false, batchSize = 100, generateToken = randomUUID, assetIds } = {}) {
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 1000)
    throw new DeploymentSafetyError('BATCH_INVALID', 'Batch size must be between 1 and 1000.');
  const before = await qrBackfillStats(db);
  const assetFilter=scopedAssetFilter(assetIds);
  let inserted = 0, errors = 0, lastId = 0n;
  if (apply) {
    // Bounded keyset traversal: no infinite retries and no recurring failed rows.
    const [limit] = await db.$queryRaw`SELECT COALESCE(MAX(id), 0) AS id FROM public.assets`;
    while (lastId < limit.id) {
      const rows = await db.$queryRaw`SELECT a.id FROM public.assets a
        WHERE a.id > ${lastId} AND a.id <= ${limit.id} AND a.deleted_at IS NULL
          AND NOT EXISTS (SELECT 1 FROM public.asset_qr_codes q WHERE q.asset_id = a.id)
          ${assetFilter}
        ORDER BY a.id LIMIT ${batchSize}`;
      if (!rows.length) break;
      for (const row of rows) {
        lastId = row.id;
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            // The invoker function locks against soft deletion, uses ON CONFLICT
            // (asset_id) DO NOTHING, and identifies token collisions via SQLSTATE.
            const result = await db.$transaction(async tx => {
              await tx.$executeRaw`SET LOCAL lock_timeout = '5s'`;
              await tx.$executeRaw`SET LOCAL statement_timeout = '10s'`;
              return tx.$queryRaw`SELECT id FROM public.insert_asset_qr_code(${row.id}, ${generateToken()}::uuid)`;
            }, { maxWait: 10000, timeout: 15000 });
            inserted += result.length;
            break;
          } catch (error) {
            if (tokenCollision(error) && attempt < 2) continue;
            errors++;
            break;
          }
        }
      }
    }
  }
  const after = await qrBackfillStats(db);
  return { dryRun: !apply, ...before, inserted, errors, missingAfter: after.missing };
}

export async function runBackfill({ env = process.env, args = process.argv.slice(2), ClientClass, log = console.log } = {}) {
  const { target, apply } = resolveBackfillOptions(env, args);
  const scoped = env.ASSET_QR_SECURITY_PROFILE===BACKFILL_PROFILE ? scopedBackfillCatalogCheck(env,target) : null;
  if(scoped&&env.ASSET_QR_MIGRATION_SCOPE)
    throw new DeploymentSafetyError('QR_SCOPE_CONFLICT','Scoped backfill cannot be combined with a migration scope.');
  const plan = loadQrMigrationPlan(fileURLToPath(new URL('../', import.meta.url)));
  const Client = ClientClass ?? (await import('@prisma/client')).PrismaClient;
  const db = new Client({ datasourceUrl: target.connectionString, log: [] });
  try {
    await db.$transaction(async tx => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      await tx.$executeRaw`SET LOCAL statement_timeout = '15s'`;
      const [identity] = await tx.$queryRaw`SELECT current_database() AS name`;
      if (identity?.name !== target.database)
        throw new DeploymentSafetyError('CONNECTED_TARGET_MISMATCH', 'Connected database differs from the confirmed target.');
      await inspectQrHistory(tx, plan, true, scoped?.check??approvedQrCatalogCheck(env));
    }, { isolationLevel: 'RepeatableRead', timeout: 45000 });
    const result = apply ? await backfillAssetQr(db, { apply,assetIds:scoped?.approval.assetIds }) : await db.$transaction(async tx => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      return backfillAssetQr(tx);
    });
    log(JSON.stringify(result));
    return result.errors || (apply && result.missingAfter) ? 1 : 0;
  } finally { await db.$disconnect(); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runBackfill().then(status => { process.exitCode = status; }).catch(error => {
    console.error(safeFailureMessage(error)); process.exitCode = 1;
  });
}
