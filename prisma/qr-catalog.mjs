import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Prisma } from '@prisma/client';
import { DeploymentSafetyError } from './deployment-safety.mjs';

const TABLES = ['departments', 'locations', 'users', 'roles', 'permissions', 'user_roles',
  'role_permissions', 'permission_scope_grants', 'asset_categories', 'manufacturers',
  'asset_models', 'assets', 'asset_spec_definitions', 'asset_specifications',
  'asset_histories', 'asset_transactions', 'asset_transaction_items', 'asset_qr_codes'];

// Compare logical catalog objects, independent of owner/OIDs/sequence values and
// environment-specific runtime policies. This detects drift even when migration
// history and checksums are intact. All statements are SELECT-only.
export async function readQrCatalog(db, applicationTables = TABLES) {
  const tables = await db.$queryRaw`SELECT c.relname, c.relkind::text, c.relpersistence::text,
    c.relrowsecurity, c.relforcerowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname IN (${Prisma.join(applicationTables)}) ORDER BY c.relname`;
  const columns = await db.$queryRaw`SELECT c.relname, a.attname,
    format_type(a.atttypid,a.atttypmod) AS type, a.attnotnull, a.attidentity::text,
    pg_get_expr(d.adbin,d.adrelid) AS default_value
    FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum
    WHERE n.nspname='public' AND c.relname IN (${Prisma.join(applicationTables)}) AND a.attnum>0 AND NOT a.attisdropped
    ORDER BY c.relname,a.attname`;
  const constraints = await db.$queryRaw`SELECT c.relname, k.conname, k.convalidated,
    pg_get_constraintdef(k.oid,true) AS definition
    FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname IN (${Prisma.join(applicationTables)}) ORDER BY c.relname,k.conname`;
  const indexes = await db.$queryRaw`SELECT tablename, indexname, indexdef FROM pg_indexes
    WHERE schemaname='public' AND tablename IN (${Prisma.join(applicationTables)}) ORDER BY tablename,indexname`;
  const triggers = await db.$queryRaw`SELECT c.relname, t.tgname, t.tgenabled::text,
    pg_get_triggerdef(t.oid,true) AS definition
    FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname IN (${Prisma.join(applicationTables)}) AND NOT t.tgisinternal
    ORDER BY c.relname,t.tgname`;
  const functions = await db.$queryRaw`SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS arguments,
    p.prosecdef, p.proconfig, p.provolatile::text, l.lanname, p.prosrc
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_language l ON l.oid=p.prolang
    WHERE n.nspname='public' AND (p.proname='insert_asset_qr_code' OR p.oid IN (
      SELECT t.tgfoid FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
      JOIN pg_namespace ns ON ns.oid=c.relnamespace
      WHERE ns.nspname='public' AND c.relname IN (${Prisma.join(applicationTables)}) AND NOT t.tgisinternal))
    ORDER BY p.proname,pg_get_function_identity_arguments(p.oid)`;
  return { tables, columns, constraints, indexes, triggers, functions };
}

export function fingerprintQrCatalog(catalog) {
  return Object.fromEntries(Object.entries(catalog).map(([kind, rows]) => [kind, {
    count: rows.length,
    sha256: createHash('sha256').update(JSON.stringify(rows).replaceAll('\\r\\n', '\\n')).digest('hex'),
  }]));
}

export async function assertQrCatalog(db, appliedCount) {
  const manifest = JSON.parse(readFileSync(new URL('./qr-catalog-manifest.json', import.meta.url), 'utf8'));
  const expected = manifest.baselines[String(appliedCount)];
  const actual = fingerprintQrCatalog(await readQrCatalog(db));
  if (!expected) throw new DeploymentSafetyError('CATALOG_BASELINE_MISSING', 'Missing reviewed catalog fingerprint.');
  const mismatch = Object.keys(expected).filter(kind => JSON.stringify(expected[kind]) !== JSON.stringify(actual[kind]));
  if (mismatch.length) throw new DeploymentSafetyError('CATALOG_DRIFT', `Reviewed database catalog differs: ${mismatch.join(', ')}. No deployment/backfill was started.`);
  return actual;
}
