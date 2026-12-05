import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { CURRENT_MIGRATIONS } from '../prisma/deployment-safety.mjs';
import { createHash } from 'node:crypto';

const REQUIRED_BUSINESS_TABLES = [
  'users', 'departments', 'locations', 'asset_categories', 'manufacturers', 'asset_models',
  'assets', 'asset_spec_definitions', 'asset_specifications', 'asset_histories',
  'asset_transactions', 'asset_transaction_items',
];
const REQUIRED_RBAC_TABLES = [
  'roles', 'permissions', 'user_roles', 'role_permissions', 'permission_scope_grants',
];
const REQUIRED_RBAC_CONSTRAINTS = [
  'psg_user_role_binding_fkey',
  'psg_role_permission_binding_fkey',
  'psg_scope_type_check',
  'psg_scope_department_check',
];

class ReadinessError extends Error {
  constructor(code) { super(code); this.code = code; }
}
function requireReady(condition, code) { if (!condition) throw new ReadinessError(code); }

// Same local-target/write opt-in restrictions as postgres.test.mjs. No fallback
// to application DATABASE_URL and no target provisioning or database writes.
export function localTestTarget(env) {
  requireReady(Boolean(env.SPRINT3_TEST_DATABASE_URL), 'TEST_DATABASE_NOT_CONFIGURED');
  requireReady(env.SPRINT3_ALLOW_DB_WRITES === 'isolated-local-test', 'WRITE_AUTHORIZATION_REQUIRED');
  let target;
  try { target = new URL(env.SPRINT3_TEST_DATABASE_URL); } catch { throw new ReadinessError('INVALID_TEST_TARGET'); }
  requireReady(['postgres:', 'postgresql:'].includes(target.protocol)
    && ['localhost', '127.0.0.1', '[::1]'].includes(target.hostname)
    && target.pathname === '/ips_sprint3_test' && !target.hash
    && [...target.searchParams].every(([key, value]) => key === 'schema' && value === 'public')
    && target.searchParams.getAll('schema').length <= 1, 'INVALID_TEST_TARGET');
  return target.href;
}

export async function inspectLocalTestReadiness(env = process.env,
  makeClient = (url) => new PrismaClient({ datasourceUrl: url, log: [] })) {
  const url = localTestTarget(env);
  const clients = [];
  try {
    for (let i = 0; i < 3; i++) clients.push(makeClient(url));
    const attempts = await Promise.allSettled(clients.map((client, index) => client.$transaction(async (tx) => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      await tx.$executeRaw`SET LOCAL statement_timeout = '10000ms'`;
      const [session] = await tx.$queryRaw`SELECT pg_backend_pid() AS pid,
        current_database() AS database_name, current_setting('server_version_num')::int AS version,
        current_setting('transaction_read_only') AS read_only`;
      requireReady(session.database_name === 'ips_sprint3_test' && session.read_only === 'on', 'READ_ONLY_TARGET_MISMATCH');
      requireReady(Math.floor(session.version / 10000) === 17, 'POSTGRESQL_17_REQUIRED');
      if (index === 0) {
        const history = await tx.$queryRaw`SELECT migration_name, checksum,
          finished_at IS NOT NULL AS finished, rolled_back_at IS NOT NULL AS rolled_back
          FROM public._prisma_migrations ORDER BY migration_name`;
        requireReady(history.length === CURRENT_MIGRATIONS.length && history.every((row, i) => {
          const name = CURRENT_MIGRATIONS[i];
          if (row.migration_name !== name || !row.finished || row.rolled_back) return false;
          const file = new URL(`../prisma/migrations/${name}/migration.sql`, import.meta.url);
          return row.checksum === createHash('sha256').update(readFileSync(file)).digest('hex');
        }), 'MIGRATION_CHAIN_NOT_READY');
        const tables = await tx.$queryRaw`SELECT c.relname AS name, c.relrowsecurity AS rls,
          pg_get_userbyid(c.relowner) AS owner,
          has_table_privilege(current_user, c.oid, 'SELECT') AS can_select
          FROM pg_class c
          JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'public' AND c.relkind = 'r'`;
        requireReady(REQUIRED_BUSINESS_TABLES.every((name) => tables.some((t) => t.name === name)), 'BUSINESS_TABLES_MISSING');
        const rbacRows = REQUIRED_RBAC_TABLES.map((name) => tables.find((t) => t.name === name));
        requireReady(rbacRows.every(Boolean), 'RBAC_TABLES_MISSING');
        requireReady(rbacRows.every((t) => t.rls === true), 'RBAC_RLS_NOT_ENABLED');
        requireReady(rbacRows.every((t) => t.can_select !== false), 'RBAC_PRIVILEGES_MISSING');
        const [auth] = await tx.$queryRaw`SELECT EXISTS (
          SELECT 1 FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid
          WHERE c.conrelid = to_regclass('auth.users') AND c.contype = 'p'
            AND a.attname = 'id' AND a.atttypid = 'uuid'::regtype AND NOT a.attisdropped
            AND c.conkey = ARRAY[a.attnum]::smallint[]
          ) AS auth_pk_uuid, EXISTS (
          SELECT 1 FROM pg_constraint c
          JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attname = 'auth_user_id'
          JOIN pg_attribute b ON b.attrelid = c.confrelid AND b.attname = 'id'
          WHERE c.conrelid = to_regclass('public.users') AND c.confrelid = to_regclass('auth.users')
            AND c.contype = 'f' AND c.convalidated AND a.atttypid = 'uuid'::regtype
            AND c.conkey = ARRAY[a.attnum]::smallint[] AND c.confkey = ARRAY[b.attnum]::smallint[]
          ) AS mapping_fk`;
        requireReady(auth.auth_pk_uuid && auth.mapping_fk, 'AUTH_UUID_PREREQUISITE_MISSING');
        const rbacConstraints = await tx.$queryRaw`SELECT c.conname AS name
          FROM pg_constraint c
          JOIN pg_namespace n ON n.oid = c.connamespace
          WHERE n.nspname = 'public' AND c.conrelid = to_regclass('public.permission_scope_grants')
            AND c.convalidated`;
        requireReady(REQUIRED_RBAC_CONSTRAINTS.every((name) => rbacConstraints.some((c) => c.name === name)), 'RBAC_CONSTRAINTS_MISSING');
        const [role] = await tx.$queryRaw`SELECT current_user::text AS role_name,
          r.rolsuper AS is_superuser, r.rolbypassrls AS bypass_rls
          FROM pg_roles r WHERE r.rolname = current_user`;
        session.role = role ? {
          isSuperuser: Boolean(role.is_superuser),
          bypassRls: Boolean(role.bypass_rls),
          ownsRbacTables: rbacRows.every((t) => t.owner === role.role_name),
        } : null;
      }
      return session;
    }, { maxWait: 10000, timeout: 30000 })));
    const failed = attempts.find((result) => result.status === 'rejected');
    if (failed) throw failed.reason;
    const sessions = attempts.map((result) => result.value);
    requireReady(new Set(sessions.map((s) => s.pid)).size === 3, 'THREE_INDEPENDENT_CONNECTIONS_REQUIRED');
    return { status: 'READY_READ_ONLY', postgresMajor: 17, independentConnections: 3,
      migrations: CURRENT_MIGRATIONS.length, checksumsMatch: true, authUuidPrerequisite: true,
      rbacTablesReady: true, rbacRlsEnabled: true, rbacConstraintsReady: true,
      connectionRole: sessions[0].role ?? null,
      note: 'Metadata only; does not prove isolation from a tunnel, business acceptance, or grant write approval.' };
  } catch (error) {
    if (error instanceof ReadinessError) throw error;
    throw new ReadinessError('TEST_DATABASE_READINESS_UNAVAILABLE');
  } finally {
    await Promise.allSettled(clients.map((client) => client.$disconnect()));
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  inspectLocalTestReadiness().then((result) => console.log(JSON.stringify(result, null, 2))).catch((error) => {
    console.error(`BLOCKED: ${error instanceof ReadinessError ? error.code : 'TEST_DATABASE_READINESS_UNAVAILABLE'}. Connection details suppressed.`);
    process.exitCode = 1;
  });
}
