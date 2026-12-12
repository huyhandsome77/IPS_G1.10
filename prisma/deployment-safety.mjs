import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

export const MIGRATIONS = Object.freeze([
  "20261119050000_init_assets",
  "20261119060000_add_asset_profile_fr01",
  "20261120000000_refine_asset_profile_constraints",
  "20261120010000_link_users_supabase_auth",
  "20261202000000_add_asset_allocation_handover",
]);
export const SECURITY_MIGRATION = "20261204000000_add_rbac";
export const CURRENT_MIGRATIONS = Object.freeze([...MIGRATIONS, SECURITY_MIGRATION]);
export const MOVEMENT_MIGRATION = "20261208000000_add_asset_movement_sprint4";
export const MOVEMENT_EXTENSION_MIGRATION = "20261212000000_extend_movement_audit_and_location_scope";
export const SPRINT4_BASELINE_MIGRATIONS = Object.freeze([...CURRENT_MIGRATIONS, MOVEMENT_MIGRATION]);
export const SPRINT4_MIGRATIONS = Object.freeze([...SPRINT4_BASELINE_MIGRATIONS, MOVEMENT_EXTENSION_MIGRATION]);

export class DeploymentSafetyError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "DeploymentSafetyError";
    this.code = code;
  }
}

function requireSafe(condition, code, message) {
  if (!condition) throw new DeploymentSafetyError(code, message);
}

function required(env, name) {
  const value = env[name];
  requireSafe(typeof value === "string" && value.trim() !== "", "CONFIG_REQUIRED", `Missing required configuration: ${name}.`);
  requireSafe(value === value.trim(), "CONFIG_INVALID", `Remove surrounding whitespace from ${name}.`);
  requireSafe(!/[\x00-\x1f\x7f]/.test(value), "CONFIG_INVALID", `Control characters are not allowed in ${name}.`);
  return value;
}

// A single explicitly approved development endpoint tuple. Never derive approval
// from a filename, host suffix, database privileges or the runtime DATABASE_URL.
export function resolveDeploymentTarget(env) {
  requireSafe(required(env, "DB_MIGRATION_TARGET") === "development", "TARGET_NOT_DEVELOPMENT", "DB_MIGRATION_TARGET must be exactly development.");
  const host = required(env, "DB_MIGRATION_ALLOWED_HOST").toLowerCase();
  const port = required(env, "DB_MIGRATION_ALLOWED_PORT");
  const database = required(env, "DB_MIGRATION_ALLOWED_DB_NAME");
  const username = required(env, "DB_MIGRATION_ALLOWED_DB_USER");
  requireSafe(/^[1-9]\d{0,4}$/.test(port) && Number(port) <= 65535, "CONFIG_INVALID", "DB_MIGRATION_ALLOWED_PORT must be a valid explicit port.");
  let url;
  try {
    url = new URL(required(env, "DIRECT_URL"));
  } catch (error) {
    if (error instanceof DeploymentSafetyError) throw error;
    throw new DeploymentSafetyError("URL_INVALID", "DIRECT_URL is invalid; its value is hidden.");
  }
  requireSafe(["postgres:", "postgresql:"].includes(url.protocol), "URL_INVALID", "DIRECT_URL must use PostgreSQL.");
  requireSafe(!url.hash && url.username && url.password && /^\/[^/]+$/.test(url.pathname), "URL_INVALID", "DIRECT_URL must contain explicit credentials and a single database path, with no fragment.");
  let actualDatabase;
  let actualUsername;
  try {
    actualDatabase = decodeURIComponent(url.pathname.slice(1));
    actualUsername = decodeURIComponent(url.username);
    decodeURIComponent(url.password);
  } catch {
    throw new DeploymentSafetyError("URL_INVALID", "DIRECT_URL contains invalid encoding; its value is hidden.");
  }
  requireSafe(url.hostname.toLowerCase() === host && (url.port || "5432") === port
    && actualDatabase === database && actualUsername === username,
  "TARGET_MISMATCH", "DIRECT_URL does not match the approved development host/port/database/user tuple.");
  requireSafe((url.port || "5432") !== "6543"
    && (!url.hostname.endsWith(".pooler.supabase.com") || (url.port || "5432") === "5432"),
  "TRANSACTION_POOLER_REJECTED", "Use an approved direct endpoint or Session pooler, never the runtime Transaction pooler.");
  const allowedParameters = new Set([
    "schema", "sslmode", "sslaccept", "sslcert", "sslidentity", "sslpassword",
    "connect_timeout", "pool_timeout", "connection_limit", "statement_cache_size",
  ]);
  for (const key of url.searchParams.keys()) {
    requireSafe(allowedParameters.has(key) && url.searchParams.getAll(key).length === 1,
      "URL_PARAMETER_REJECTED", "DIRECT_URL has an unsupported or duplicate parameter; endpoint overrides and transaction-pooler mode are not allowed.");
  }
  requireSafe(!url.searchParams.has("schema") || url.searchParams.get("schema") === "public",
    "SCHEMA_MISMATCH", "Migration schema must be public.");
  // Limits only: no automatic host, port, user or database changes.
  url.searchParams.set("connect_timeout", "10");
  url.searchParams.set("pool_timeout", "10");
  url.searchParams.set("connection_limit", "1");
  return Object.freeze({ host, port, database, username, connectionString: url.toString() });
}

function digest(file) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

export function loadMigrationPlan(projectDirectory) {
  assertReviewedConfiguration(projectDirectory);
  const directory = join(projectDirectory, "prisma", "migrations");
  const names = readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
  requireSafe([MIGRATIONS, CURRENT_MIGRATIONS].some(chain => JSON.stringify(names) === JSON.stringify(chain)),
    "LOCAL_CHAIN_MISMATCH", "The local migration chain differs from the reviewed baseline/RBAC chain. Review before deployment.");
  const lockPath = join(directory, "migration_lock.toml");
  requireSafe(/^\s*provider\s*=\s*"postgresql"\s*$/m.test(readFileSync(lockPath, "utf8")), "PROVIDER_MISMATCH", "Migration provider must be PostgreSQL.");
  const files = [lockPath, join(projectDirectory, "prisma", "schema.prisma"),
    join(projectDirectory, "package.json"), join(projectDirectory, "package-lock.json"),
    ...names.map((name) => join(directory, name, "migration.sql"))];
  const snapshots = files.map((file) => ({ file, checksum: digest(file) }));
  return Object.freeze({
    projectDirectory,
    directory,
    names,
    checksums: Object.fromEntries(names.map((name) => [name, digest(join(directory, name, "migration.sql"))])),
    snapshots,
  });
}

export function assertPlanUnchanged(plan) {
  assertReviewedConfiguration(plan.projectDirectory);
  const names = readdirSync(plan.directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
  requireSafe(JSON.stringify(names) === JSON.stringify(plan.names), "LOCAL_CHAIN_MISMATCH", "The migration directory list changed after preflight started.");
  for (const { file, checksum } of plan.snapshots) {
    requireSafe(digest(file) === checksum, "LOCAL_FILES_CHANGED", "Schema or migration files changed after preflight started; deployment stopped.");
  }
}

function assertReviewedConfiguration(projectDirectory) {
  for (const extension of ["ts", "js", "mjs", "cjs", "mts", "cts"]) {
    requireSafe(!existsSync(join(projectDirectory, `prisma.config.${extension}`))
      && !existsSync(join(projectDirectory, ".config", `prisma.${extension}`)),
    "UNREVIEWED_PRISMA_CONFIG", "An additional Prisma configuration exists; review its datasource and migration paths first.");
  }
}

// Fixed, read-only queries. No SQL is assembled from environment values or database rows.
export const SQL = Object.freeze({
  identity: `SELECT current_database()::text AS database_name,
    current_setting('transaction_read_only') AS read_only`,
  relations: `SELECT t.relname::text AS name, t.relkind::text AS kind,
    t.relpersistence::text AS persistence, t.relrowsecurity AS rls,
    t.relforcerowsecurity AS force_rls, t.relispartition AS partitioned,
    pg_has_role(current_user,t.relowner,'USAGE') AS can_alter
    FROM pg_class t JOIN pg_namespace n ON n.oid=t.relnamespace
    WHERE n.nspname='public' AND t.relname IN ('Asset','_prisma_migrations')`,
  history: `SELECT migration_name, checksum, finished_at IS NOT NULL AS finished,
    rolled_back_at IS NOT NULL AS rolled_back
    FROM public._prisma_migrations ORDER BY started_at`,
  conflicts: `SELECT t.relname::text AS name FROM pg_class t JOIN pg_namespace n ON n.oid=t.relnamespace
    WHERE n.nspname='public' AND t.relname IN ('users','departments','locations',
    'asset_categories','manufacturers','asset_models','assets','asset_spec_definitions',
    'asset_specifications','asset_histories')`,
  columns: `SELECT a.attname::text AS name, t.typname::text AS type, n.nspname::text AS type_schema,
    a.atttypmod AS modifier, a.attnotnull AS not_null,
    a.attidentity::text AS identity, a.attgenerated::text AS generated,
    pg_get_expr(d.adbin,d.adrelid) AS default_expression
    FROM pg_attribute a JOIN pg_type t ON t.oid=a.atttypid
    JOIN pg_namespace n ON n.oid=t.typnamespace
    LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
    WHERE a.attrelid='public."Asset"'::regclass AND a.attnum>0 AND NOT a.attisdropped
    ORDER BY a.attnum`,
  constraints: `SELECT c.conname::text AS name, c.contype::text AS type,
    ARRAY(SELECT a.attname::text FROM unnest(c.conkey) WITH ORDINALITY AS k(num,ord)
      JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=k.num ORDER BY k.ord) AS columns
    FROM pg_constraint c WHERE c.conrelid='public."Asset"'::regclass`,
  indexes: `SELECT idx.relname::text AS name, i.indisunique AS unique, i.indisprimary AS primary,
    i.indisvalid AS valid, i.indisready AS ready, am.amname::text AS method,
    i.indnkeyatts AS key_count, i.indnatts AS attribute_count,
    i.indpred IS NULL AS unfiltered, i.indexprs IS NULL AS simple,
    ARRAY(SELECT a.attname::text FROM unnest(i.indkey) WITH ORDINALITY AS k(num,ord)
      JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=k.num ORDER BY k.ord) AS columns
    FROM pg_index i JOIN pg_class idx ON idx.oid=i.indexrelid
    JOIN pg_am am ON am.oid=idx.relam WHERE i.indrelid='public."Asset"'::regclass`,
  enum: `SELECT e.enumlabel::text AS value FROM pg_enum e JOIN pg_type t ON t.oid=e.enumtypid
    JOIN pg_namespace n ON n.oid=t.typnamespace
    WHERE n.nspname='public' AND t.typname='AssetStatus' ORDER BY e.enumsortorder`,
  references: `SELECT c.conname::text AS name FROM pg_constraint c
    WHERE c.confrelid='public."Asset"'::regclass`,
  empty: `SELECT EXISTS(SELECT 1 FROM public."Asset") AS has_rows`,
  permissions: `SELECT has_schema_privilege(current_user,'public','USAGE') AS public_usage,
    has_schema_privilege(current_user,'public','CREATE') AS public_create,
    has_table_privilege(current_user,'public."Asset"','SELECT') AS asset_select,
    has_table_privilege(current_user,'public._prisma_migrations','SELECT') AS history_select,
    has_table_privilege(current_user,'public._prisma_migrations','INSERT') AS history_insert,
    has_table_privilege(current_user,'public._prisma_migrations','UPDATE') AS history_update`,
  auth: `SELECT t.relkind::text AS kind, a.atttypid='uuid'::regtype AS uuid,
    has_schema_privilege(current_user,n.oid,'USAGE') AS usage,
    has_column_privilege(current_user,t.oid,a.attnum,'REFERENCES') AS references,
    EXISTS(SELECT 1 FROM pg_constraint c WHERE c.conrelid=t.oid AND c.contype='p'
      AND c.conkey=ARRAY[a.attnum]::smallint[]) AS primary_key
    FROM pg_namespace n JOIN pg_class t ON t.relnamespace=n.oid AND t.relname='users'
    JOIN pg_attribute a ON a.attrelid=t.oid AND a.attname='id' AND NOT a.attisdropped
    WHERE n.nspname='auth'`,
});

const BASELINE_COLUMNS = [
  ["id", "text", true], ["assetCode", "text", true], ["name", "text", true],
  ["category", "text", true], ["serial", "text", false], ["macAddress", "text", false],
  ["ipAddress", "text", false], ["location", "text", false],
  ["status", "AssetStatus", true], ["description", "text", false],
  ["createdAt", "timestamp", true], ["updatedAt", "timestamp", true],
];
const BASELINE_INDEXES = [
  ["Asset_pkey", "id", true, true], ["Asset_assetCode_key", "assetCode", true, false],
  ["Asset_serial_key", "serial", true, false], ["Asset_macAddress_key", "macAddress", true, false],
  ["Asset_category_idx", "category", false, false], ["Asset_status_idx", "status", false, false],
  ["Asset_location_idx", "location", false, false],
];

// Legacy FR-01 diagnostic retained for regression coverage. The deployer uses
// inspectReadOnlySprint3 instead and never applies missing Sprint 2 migrations.
export async function inspectReadOnlyBaseline(database, target, plan) {
  const identity = await database.query(SQL.identity);
  requireSafe(identity.length === 1 && identity[0].database_name === target.database
    && identity[0].read_only === "on", "CONNECTED_TARGET_MISMATCH", "Connected database or read-only transaction state does not match approval.");
  const relations = await database.query(SQL.relations);
  // RLS may be enabled on the baseline. The migration role must be able to use
  // the table owner's privileges, and FORCE RLS must be off, so this preflight
  // sees every row when checking that the legacy Asset table is empty.
  requireSafe(relations.length === 2 && ["Asset", "_prisma_migrations"].every((name) =>
    relations.some((row) => row.name === name && row.kind === "r" && row.persistence === "p"
      && row.force_rls === false && row.partitioned === false && row.can_alter === true)),
  "BASELINE_RELATIONS_MISMATCH", "Expected ordinary, persistent baseline tables accessible through the owner role, without forced RLS.");
  const history = await database.query(SQL.history);
  const seen = new Set();
  for (const row of history) {
    requireSafe(!seen.has(row.migration_name) && row.finished === true && row.rolled_back === false,
      "HISTORY_CONFLICT", "Duplicate, incomplete, failed or rolled-back migration records require manual review.");
    seen.add(row.migration_name);
    requireSafe(plan.checksums[row.migration_name] && plan.checksums[row.migration_name] === row.checksum,
      "HISTORY_CHECKSUM_MISMATCH", "An applied migration is unknown or its checksum differs from local files.");
  }
  requireSafe(history.length === 1 && history[0].migration_name === MIGRATIONS[0],
    "BASELINE_HISTORY_MISMATCH", "Only the applied init_assets baseline is supported. Empty, partial or completed FR-01 deployments require review.");
  requireSafe((await database.query(SQL.conflicts)).length === 0, "TARGET_RELATIONS_EXIST", "FR-01 target relations already exist; do not create duplicates or resume automatically.");
  const columns = await database.query(SQL.columns);
  requireSafe(columns.length === BASELINE_COLUMNS.length, "BASELINE_COLUMNS_MISMATCH", "Legacy Asset columns differ from the reviewed baseline.");
  for (const [name, type, notNull] of BASELINE_COLUMNS) {
    const row = columns.find((column) => column.name === name);
    const expectedSchema = type === "AssetStatus" ? "public" : "pg_catalog";
    const expectedModifier = type === "timestamp" ? 3 : -1;
    let validDefault = row?.default_expression === null;
    if (name === "status") validDefault = row?.default_expression === "'ACTIVE'::\"AssetStatus\"";
    if (name === "createdAt") validDefault = /^(CURRENT_TIMESTAMP(?:\(3\))?|now\(\))$/.test(row?.default_expression ?? "");
    requireSafe(row && row.type === type && row.type_schema === expectedSchema
      && row.modifier === expectedModifier && row.not_null === notNull
      && row.identity === "" && row.generated === "" && validDefault,
    "BASELINE_COLUMNS_MISMATCH", "Legacy Asset column types, nullability or defaults differ from the reviewed baseline.");
  }
  const constraints = await database.query(SQL.constraints);
  requireSafe(constraints.length === 1 && constraints[0].name === "Asset_pkey"
    && constraints[0].type === "p" && JSON.stringify(constraints[0].columns) === '["id"]',
  "BASELINE_CONSTRAINTS_MISMATCH", "Legacy Asset constraints differ from the reviewed primary key baseline.");
  const indexes = await database.query(SQL.indexes);
  requireSafe(indexes.length === BASELINE_INDEXES.length, "BASELINE_INDEXES_MISMATCH", "Legacy Asset indexes differ from the reviewed baseline.");
  for (const [name, column, unique, primary] of BASELINE_INDEXES) {
    const row = indexes.find((index) => index.name === name);
    requireSafe(row && row.unique === unique && row.primary === primary && row.valid === true
      && row.ready === true && row.method === "btree" && row.key_count === 1
      && row.attribute_count === 1 && row.unfiltered === true && row.simple === true
      && JSON.stringify(row.columns) === JSON.stringify([column]),
    "BASELINE_INDEXES_MISMATCH", "Legacy Asset index keys, validity or uniqueness differ from the reviewed baseline.");
  }
  requireSafe(JSON.stringify((await database.query(SQL.enum)).map((row) => row.value))
    === '["ACTIVE","INACTIVE","MAINTENANCE","RETIRED"]', "BASELINE_ENUM_MISMATCH", "Legacy AssetStatus differs from the reviewed enum.");
  requireSafe((await database.query(SQL.references)).length === 0, "LEGACY_REFERENCES_EXIST", "Foreign keys reference legacy Asset; an approved ID mapping is required first.");
  const empty = await database.query(SQL.empty);
  requireSafe(empty.length === 1 && empty[0].has_rows === false, "LEGACY_ASSET_NOT_EMPTY", "Legacy Asset is not empty; deployment stopped without modifying data.");
  const permissions = await database.query(SQL.permissions);
  requireSafe(permissions.length === 1 && ["public_usage", "public_create", "asset_select",
    "history_select", "history_insert", "history_update"].every((name) => permissions[0][name] === true),
    "PUBLIC_PRIVILEGES_MISSING", "The migration role lacks required public/history privileges.");
  const auth = await database.query(SQL.auth);
  requireSafe(auth.length === 1 && auth[0].kind === "r" && auth[0].uuid === true
    && auth[0].usage === true && auth[0].references === true && auth[0].primary_key === true,
  "AUTH_PREREQUISITES_MISSING", "Auth UUID primary key or USAGE/REFERENCES privileges are missing. Never skip the Auth FK.");
  return { pending: MIGRATIONS.slice(1, 4) };
}

// Only catalog metadata is inspected. These checks cover drift relevant to the
// new tables: referenced relations/PKs, privileges and generated object names.
// They do not claim a complete audit of unrelated Sprint 2 columns or data.
export const SPRINT3_SQL = Object.freeze({
  relations: `SELECT t.relname::text AS name, t.relkind::text AS kind,
    t.relpersistence::text AS persistence, t.relforcerowsecurity AS force_rls,
    t.relispartition AS partitioned, pg_has_role(current_user,t.relowner,'USAGE') AS can_alter
    FROM pg_class t JOIN pg_namespace n ON n.oid=t.relnamespace
    WHERE n.nspname='public' AND t.relname IN
      ('Asset','_prisma_migrations','users','assets','departments','locations')`,
  conflicts: `SELECT t.relname::text AS name FROM pg_class t
    JOIN pg_namespace n ON n.oid=t.relnamespace WHERE n.nspname='public'
    AND t.relname IN ('asset_transactions','asset_transaction_items',
      'asset_transactions_id_seq','asset_transaction_items_id_seq',
      'asset_transactions_pkey','asset_transaction_items_pkey',
      'asset_transactions_transaction_code_key','asset_transaction_items_transaction_id_asset_id_key',
      'asset_transactions_transaction_type_status_idx','asset_transactions_created_at_idx',
      'asset_transaction_items_asset_id_idx')
    UNION ALL SELECT t.typname::text AS name FROM pg_type t
    JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public'
      AND t.typname IN ('asset_transactions','asset_transaction_items')`,
  keys: `SELECT t.relname::text AS table_name, a.attname::text AS name,
    ty.typname::text AS type, tn.nspname::text AS type_schema,
    a.attnotnull AS not_null, a.attidentity::text AS identity,
    a.attgenerated::text AS generated,
    has_column_privilege(current_user,t.oid,a.attnum,'REFERENCES') AS can_reference,
    EXISTS(SELECT 1 FROM pg_constraint c JOIN pg_index i ON i.indexrelid=c.conindid
      WHERE c.conrelid=t.oid AND c.contype='p' AND c.conkey=ARRAY[a.attnum]::smallint[]
      AND c.convalidated AND NOT c.condeferrable AND i.indisvalid AND i.indisready
      AND i.indisunique AND i.indimmediate AND i.indnkeyatts=1 AND i.indnatts=1
      AND i.indpred IS NULL AND i.indexprs IS NULL) AS primary_key
    FROM pg_class t JOIN pg_namespace n ON n.oid=t.relnamespace
    JOIN pg_attribute a ON a.attrelid=t.oid AND a.attname='id' AND NOT a.attisdropped
    JOIN pg_type ty ON ty.oid=a.atttypid JOIN pg_namespace tn ON tn.oid=ty.typnamespace
    WHERE n.nspname='public' AND t.relname IN ('users','assets','departments','locations')`,
  permissions: `SELECT has_schema_privilege(current_user,'public','USAGE') AS public_usage,
    has_schema_privilege(current_user,'public','CREATE') AS public_create,
    has_table_privilege(current_user,'public._prisma_migrations','SELECT') AS history_select,
    has_table_privilege(current_user,'public._prisma_migrations','INSERT') AS history_insert,
    has_table_privilege(current_user,'public._prisma_migrations','UPDATE') AS history_update`,
});

export function assertSprint3Pending(result) {
  requireSafe(JSON.stringify(result?.pending) === JSON.stringify(MIGRATIONS.slice(4)),
    "SPRINT3_PENDING_MISMATCH", "Only the reviewed G1GO-43 migration may be pending. Do not deploy missing Sprint 2 migrations through this runner.");
}

export async function inspectReadOnlySprint3(database, target, plan) {
  const identity = await database.query(SQL.identity);
  requireSafe(identity.length === 1 && identity[0].database_name === target.database
    && identity[0].read_only === "on", "CONNECTED_TARGET_MISMATCH",
  "Connected database or read-only transaction state does not match approval.");
  const relations = await database.query(SPRINT3_SQL.relations);
  const expected = ["_prisma_migrations", "users", "assets", "departments", "locations"];
  requireSafe(relations.length === expected.length && expected.every((name) => relations.some((r) =>
    r.name === name && r.kind === "r" && r.persistence === "p" && r.partitioned === false
      && (name !== "_prisma_migrations" || (r.force_rls === false && r.can_alter === true)))),
  "SPRINT3_RELATIONS_MISMATCH", "Expected completed FR-01 tables and an owner-visible migration ledger. Missing/legacy/conflicting relations require review.");
  const history = await database.query(SQL.history);
  const seen = new Set();
  for (const row of history) {
    requireSafe(!seen.has(row.migration_name) && row.finished === true && row.rolled_back === false,
      "HISTORY_CONFLICT", "Duplicate, incomplete, failed or rolled-back migration records require manual review.");
    seen.add(row.migration_name);
    requireSafe(plan.checksums[row.migration_name] && plan.checksums[row.migration_name] === row.checksum,
      "HISTORY_CHECKSUM_MISMATCH", "An applied migration is unknown or its checksum differs from local files.");
  }
  requireSafe(history.length === 4 && MIGRATIONS.slice(0, 4).every((name) => seen.has(name)),
    "SPRINT3_HISTORY_MISMATCH", "All four Sprint 2 migrations must be applied successfully; G1GO-43 must not already be applied. No automatic recovery or older deployment.");
  requireSafe((await database.query(SPRINT3_SQL.conflicts)).length === 0,
    "SPRINT3_OBJECTS_EXIST", "A Sprint 3 table, type, sequence or index name already exists. Reconcile schema/history without altering or replacing it.");
  const keys = await database.query(SPRINT3_SQL.keys);
  requireSafe(keys.length === 4 && expected.slice(1).every((name) => keys.some((k) =>
    k.table_name === name && k.name === "id" && k.type === "int8" && k.type_schema === "pg_catalog"
      && k.not_null === true && k.identity === "d" && k.generated === "" && k.primary_key === true)),
  "SPRINT3_SCHEMA_DRIFT", "Referenced BIGINT IDENTITY primary keys differ from the reviewed FR-01 baseline. Stop without changing inherited tables.");
  requireSafe(keys.every((k) => k.can_reference === true), "SPRINT3_REFERENCES_MISSING",
    "The migration role lacks REFERENCES on an inherited primary key.");
  const permissions = await database.query(SPRINT3_SQL.permissions);
  requireSafe(permissions.length === 1 && ["public_usage", "public_create", "history_select",
    "history_insert", "history_update"].every((key) => permissions[0][key] === true),
  "PUBLIC_PRIVILEGES_MISSING", "The migration role lacks required public/history privileges.");
  const result = { pending: MIGRATIONS.slice(4) };
  assertSprint3Pending(result);
  return result;
}

export function loadSprint4MigrationPlan(projectDirectory) {
  assertReviewedConfiguration(projectDirectory);
  const directory = join(projectDirectory, "prisma", "migrations");
  const names = readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
  requireSafe(JSON.stringify(names) === JSON.stringify(SPRINT4_MIGRATIONS),
    "LOCAL_CHAIN_MISMATCH", "The local migration chain differs from the reviewed 8-migration Sprint 4 chain. Review before deployment.");
  const lockPath = join(directory, "migration_lock.toml");
  requireSafe(/^\s*provider\s*=\s*"postgresql"\s*$/m.test(readFileSync(lockPath, "utf8")),
    "PROVIDER_MISMATCH", "Migration provider must be PostgreSQL.");
  const files = [lockPath, join(projectDirectory, "prisma", "schema.prisma"),
    join(projectDirectory, "package.json"), join(projectDirectory, "package-lock.json"),
    ...names.map((name) => join(directory, name, "migration.sql"))];
  const snapshots = files.map((file) => ({ file, checksum: digest(file) }));
  return Object.freeze({
    projectDirectory,
    directory,
    names,
    checksums: Object.fromEntries(names.map((name) => [name, digest(join(directory, name, "migration.sql"))])),
    snapshots,
  });
}

export function assertSprint4PlanUnchanged(plan) {
  assertPlanUnchanged(plan);
}

// Read-only catalog and data-compatibility checks for Migration #8 (Sprint 4 DB extension).
export const SPRINT4_EXTENSION_SQL = Object.freeze({
  version: `SELECT current_setting('server_version_num')::int AS server_version_num`,
  relations: `SELECT t.relname::text AS name, t.relkind::text AS kind,
    t.relpersistence::text AS persistence, t.relrowsecurity AS rls,
    t.relforcerowsecurity AS force_rls, t.relispartition AS partitioned,
    pg_has_role(current_user,t.relowner,'USAGE') AS can_alter
    FROM pg_class t JOIN pg_namespace n ON n.oid=t.relnamespace
    WHERE n.nspname='public' AND t.relname IN (
      '_prisma_migrations','users','departments','locations','assets',
      'asset_histories','asset_transactions','asset_transaction_items',
      'roles','permissions','user_roles','role_permissions','permission_scope_grants'
    )`,
  conflicts: `SELECT table_name::text || '.' || column_name::text AS name
    FROM information_schema.columns
    WHERE table_schema='public' AND (
      (table_name='locations' AND column_name='department_id')
      OR (table_name='permission_scope_grants' AND column_name='location_id')
      OR (table_name='asset_transactions' AND column_name IN (
        'reconciled_by','reconciled_at','reconcile_note',
        'cancelled_by','cancelled_at','cancel_reason','exception_category'
      ))
      OR (table_name='asset_transaction_items' AND column_name IN (
        'inspected_by','inspected_at','inspection_result','inspection_note'
      ))
    )
    UNION ALL
    SELECT c.relname::text AS name FROM pg_class c
    JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname IN (
      'locations_department_id_idx','psg_location_id_idx',
      'asset_transactions_reconciled_by_idx','asset_transactions_cancelled_by_idx',
      'asset_transactions_exception_category_idx','asset_transaction_items_inspected_by_idx'
    )`,
  invalidLocations: `SELECT
    COUNT(*) FILTER (WHERE location_type IS NOT NULL AND location_type NOT IN ('WAREHOUSE','ROOM','AREA'))::int AS invalid_location_type_count,
    COUNT(*) FILTER (WHERE parent_id IS NOT NULL AND parent_id = id)::int AS self_parent_count
    FROM public.locations`,
  invalidGrants: `SELECT
    COUNT(*) FILTER (WHERE scope_type NOT IN ('ALL','DEPARTMENT_TREE','DEPARTMENT','LOCATION_TREE','LOCATION','SELF'))::int AS invalid_scope_type_count,
    COUNT(*) FILTER (WHERE (scope_type IN ('ALL','SELF','LOCATION','LOCATION_TREE') AND department_id IS NOT NULL)
      OR (scope_type IN ('DEPARTMENT','DEPARTMENT_TREE') AND department_id IS NULL))::int AS invalid_department_shape_count
    FROM public.permission_scope_grants`,
  historicalCompatibility: `SELECT
    (SELECT COUNT(*)::int FROM public.asset_histories
      WHERE event_type IS NULL OR event_type NOT IN (
        'CREATED','ALLOCATED','TRANSFERRED','RECOVERED','LOCATION_CHANGED',
        'RECONCILED','MAINTENANCE','REPAIRED','INVENTORIED','RETIRED','UPDATED'
      )) AS invalid_history_event_count,
    (SELECT COUNT(*)::int FROM public.asset_transaction_items
      WHERE condition_after IS NOT NULL AND condition_after NOT IN ('GOOD','DEGRADED','BROKEN','UNKNOWN')) AS invalid_condition_after_count,
    (SELECT COUNT(*)::int FROM public.asset_transactions
      WHERE status NOT IN ('DRAFT','PENDING','COMPLETED','CANCELLED')
        OR (receipt_result IS NOT NULL AND receipt_result NOT IN ('RECEIVED','NOT_RECEIVED'))) AS invalid_transaction_state_count`,
  permissions: SPRINT3_SQL.permissions,
});

const SPRINT4_REQUIRED_TABLES = Object.freeze([
  "_prisma_migrations", "users", "departments", "locations", "assets",
  "asset_histories", "asset_transactions", "asset_transaction_items",
  "roles", "permissions", "user_roles", "role_permissions", "permission_scope_grants",
]);
const SPRINT4_ALTERED_TABLES = new Set([
  "locations", "permission_scope_grants", "asset_transactions", "asset_transaction_items", "asset_histories",
]);
const SPRINT4_RBAC_TABLES = new Set([
  "roles", "permissions", "user_roles", "role_permissions", "permission_scope_grants",
]);

export async function inspectReadOnlySprint4Extension(database, target, plan) {
  requireSafe(JSON.stringify(plan.names) === JSON.stringify(SPRINT4_MIGRATIONS),
    "LOCAL_CHAIN_MISMATCH", "Expected the reviewed 8-migration Sprint 4 chain.");
  const identity = await database.query(SQL.identity);
  requireSafe(identity.length === 1 && identity[0].database_name === target.database
    && identity[0].read_only === "on", "CONNECTED_TARGET_MISMATCH",
  "Connected database or read-only transaction state does not match approval.");
  const version = await database.query(SPRINT4_EXTENSION_SQL.version);
  requireSafe(version.length === 1 && Number(version[0].server_version_num) >= 150000,
    "PG15_REQUIRED", "Sprint 4 extension requires PostgreSQL 15+ for NULLS NOT DISTINCT.");
  const history = await database.query(SQL.history);
  const seen = new Set();
  for (const row of history) {
    requireSafe(!seen.has(row.migration_name) && row.finished === true && row.rolled_back === false,
      "HISTORY_CONFLICT", "Duplicate, incomplete, failed or rolled-back migration records require manual review.");
    seen.add(row.migration_name);
    requireSafe(plan.checksums[row.migration_name] && plan.checksums[row.migration_name] === row.checksum,
      "HISTORY_CHECKSUM_MISMATCH", "An applied migration is unknown or its checksum differs from local files.");
  }
  const appliedNames = [...seen].sort();
  const isBaseline7 = JSON.stringify(appliedNames) === JSON.stringify(SPRINT4_BASELINE_MIGRATIONS);
  const isComplete8 = JSON.stringify(appliedNames) === JSON.stringify(SPRINT4_MIGRATIONS);
  requireSafe(isBaseline7 || isComplete8, "SPRINT4_HISTORY_MISMATCH",
    "Target must have either the exact 7-migration Sprint 4 baseline or the complete 8-migration chain applied.");

  const relations = await database.query(SPRINT4_EXTENSION_SQL.relations);
  requireSafe(relations.length === SPRINT4_REQUIRED_TABLES.length && SPRINT4_REQUIRED_TABLES.every((name) =>
    relations.some((r) =>
      r.name === name && r.kind === "r" && r.persistence === "p" && r.partitioned === false
        && (name !== "_prisma_migrations" || (r.force_rls === false && r.can_alter === true))
        && (!SPRINT4_ALTERED_TABLES.has(name) || r.can_alter === true)
        && (!SPRINT4_RBAC_TABLES.has(name) || r.rls === true))),
  "SPRINT4_RELATIONS_MISMATCH", "Expected completed Sprint 4 baseline tables, owner alter privileges, and RBAC RLS enabled.");

  if (isBaseline7) {
    const conflicts = await database.query(SPRINT4_EXTENSION_SQL.conflicts);
    requireSafe(conflicts.length === 0, "SPRINT4_EXTENSION_OBJECTS_EXIST",
      "A Migration #8 column or index already exists before Migration #8 is recorded in _prisma_migrations.");
  }

  const locCheck = await database.query(SPRINT4_EXTENSION_SQL.invalidLocations);
  requireSafe(locCheck.length === 1
    && Number(locCheck[0].invalid_location_type_count) === 0
    && Number(locCheck[0].self_parent_count) === 0,
  "SPRINT4_LOCATION_DATA_CONFLICT", "Existing locations contain unrecognized location_type values or self-parent cycles.");

  const grantCheck = await database.query(SPRINT4_EXTENSION_SQL.invalidGrants);
  requireSafe(grantCheck.length === 1
    && Number(grantCheck[0].invalid_scope_type_count) === 0
    && Number(grantCheck[0].invalid_department_shape_count) === 0,
  "SPRINT4_GRANT_DATA_CONFLICT", "Existing permission_scope_grants contain invalid scope types or malformed department bindings.");

  const histCheck = await database.query(SPRINT4_EXTENSION_SQL.historicalCompatibility);
  requireSafe(histCheck.length === 1
    && Number(histCheck[0].invalid_history_event_count) === 0
    && Number(histCheck[0].invalid_condition_after_count) === 0
    && Number(histCheck[0].invalid_transaction_state_count) === 0,
  "SPRINT4_HISTORICAL_DATA_CONFLICT", "Existing historical transaction/history rows violate Migration #8 invariants.");

  const permissions = await database.query(SPRINT4_EXTENSION_SQL.permissions);
  requireSafe(permissions.length === 1 && ["public_usage", "public_create", "history_select",
    "history_insert", "history_update"].every((key) => permissions[0][key] === true),
  "PUBLIC_PRIVILEGES_MISSING", "The migration role lacks required public/history privileges.");

  return {
    pending: isBaseline7 ? [MOVEMENT_EXTENSION_MIGRATION] : [],
    applied: appliedNames.length,
    total: SPRINT4_MIGRATIONS.length,
  };
}

export async function readOnlySprint4ExtensionPreflight(target, plan, ClientClass) {
  const PrismaClient = ClientClass ?? (await import("@prisma/client")).PrismaClient;
  const client = new PrismaClient({ datasourceUrl: target.connectionString, log: [] });
  try {
    return await client.$transaction(async (transaction) => {
      await transaction.$executeRawUnsafe("SET TRANSACTION READ ONLY");
      await transaction.$executeRawUnsafe("SET LOCAL search_path = pg_catalog, public");
      await transaction.$executeRawUnsafe("SET LOCAL statement_timeout = '10s'");
      return inspectReadOnlySprint4Extension({ query: (sql) => transaction.$queryRawUnsafe(sql) }, target, plan);
    }, { isolationLevel: "RepeatableRead", maxWait: 10000, timeout: 60000 });
  } catch (error) {
    if (error instanceof DeploymentSafetyError) throw error;
    throw new DeploymentSafetyError("PREFLIGHT_CONNECTION_FAILED", "Read-only preflight could not complete. Database error details and credentials are hidden.");
  } finally {
    await client.$disconnect();
  }
}

// Instantiated only by an explicitly invoked deployer, never by importing this module.
export async function readOnlyPreflight(target, plan, ClientClass) {
  const PrismaClient = ClientClass ?? (await import("@prisma/client")).PrismaClient;
  const client = new PrismaClient({ datasourceUrl: target.connectionString, log: [] });
  try {
    return await client.$transaction(async (transaction) => {
      await transaction.$executeRawUnsafe("SET TRANSACTION READ ONLY");
      await transaction.$executeRawUnsafe("SET LOCAL search_path = pg_catalog, public");
      await transaction.$executeRawUnsafe("SET LOCAL statement_timeout = '10s'");
      return inspectReadOnlySprint3({ query: (sql) => transaction.$queryRawUnsafe(sql) }, target, plan);
    }, { isolationLevel: "RepeatableRead", maxWait: 10000, timeout: 60000 });
  } catch (error) {
    if (error instanceof DeploymentSafetyError) throw error;
    throw new DeploymentSafetyError("PREFLIGHT_CONNECTION_FAILED", "Read-only preflight could not complete. Database error details and credentials are hidden.");
  } finally {
    await client.$disconnect();
  }
}

export function safeFailureMessage(error) {
  return error instanceof DeploymentSafetyError
    ? `${error.code}: ${error.message}`
    : "DEPLOYMENT_STOPPED: Deployment could not complete; sensitive details are hidden.";
}

export function redactDeploymentOutput(output, target) {
  let result = String(output ?? "").replace(/postgres(?:ql)?:\/\/[^\s"'<>]+/gi, "[REDACTED_DATABASE_URL]");
  const url = new URL(target.connectionString);
  for (const value of [target.connectionString, url.password, decodeURIComponent(url.password), url.searchParams.get("sslpassword")]) {
    if (value) result = result.replaceAll(value, "[REDACTED]");
  }
  return result;
}
