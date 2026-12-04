import assert from "node:assert/strict";
import { test, after } from "node:test";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { tmpdir } from "node:os";
import {
  assertPlanUnchanged, assertSprint3Pending, DeploymentSafetyError, inspectReadOnlyBaseline, inspectReadOnlySprint3, loadMigrationPlan,
  MIGRATIONS, readOnlyPreflight, redactDeploymentOutput, resolveDeploymentTarget,
  safeFailureMessage, SQL, SPRINT3_SQL,
} from "./deployment-safety.mjs";
import { deployMigrations as deployCurrentMigrations } from "./migrate.mjs";

// All responses are in memory. No live client, subprocess or SQL deployment is used.
const projectRoot = fileURLToPath(new URL("../", import.meta.url));
// Preserve tests of the historical five-migration deployer using its exact chain.
// The real six-migration workspace is tested by security deployment tests.
const root = mkdtempSync(join(tmpdir(), "ips-legacy-deploy-"));
mkdirSync(join(root, "prisma", "migrations"), { recursive: true });
for (const name of MIGRATIONS) cpSync(join(projectRoot, "prisma/migrations", name), join(root, "prisma/migrations", name), { recursive: true });
for (const file of ["prisma/schema.prisma", "prisma/migrations/migration_lock.toml", "package.json", "package-lock.json"])
  cpSync(join(projectRoot, file), join(root, file));
after(() => {
  assert.equal(dirname(resolve(root)), resolve(tmpdir()));
  assert.ok(basename(root).startsWith("ips-legacy-deploy-"));
  rmSync(root, { recursive: true, force: true });
});
const deployMigrations = options => deployCurrentMigrations({ ...options, projectDirectory: root });
function approvedEnvironment() {
  return {
    DB_MIGRATION_TARGET: "development",
    DB_MIGRATION_ALLOWED_HOST: "session.dev.invalid",
    DB_MIGRATION_ALLOWED_PORT: "5432",
    DB_MIGRATION_ALLOWED_DB_NAME: "fr01_dev",
    DB_MIGRATION_ALLOWED_DB_USER: "postgres.project-dev",
    DIRECT_URL: "postgresql://postgres.project-dev:unit-test-only@session.dev.invalid:5432/fr01_dev?schema=public",
    DATABASE_URL: "postgresql://runtime:unused@runtime.invalid:6543/another_database",
  };
}
const baselinePlan = loadMigrationPlan(root);

function fixture(plan = baselinePlan) {
  const columns = [
    ["id", true], ["assetCode", true], ["name", true], ["category", true],
    ["serial", false], ["macAddress", false], ["ipAddress", false], ["location", false],
    ["status", true], ["description", false], ["createdAt", true], ["updatedAt", true],
  ].map(([name, not_null]) => ({
    name, not_null, type: name === "status" ? "AssetStatus" : name.endsWith("At") ? "timestamp" : "text",
    type_schema: name === "status" ? "public" : "pg_catalog",
    modifier: name.endsWith("At") ? 3 : -1, identity: "", generated: "",
    default_expression: name === "status" ? "'ACTIVE'::\"AssetStatus\"" : name === "createdAt" ? "CURRENT_TIMESTAMP" : null,
  }));
  const indexes = [
    ["Asset_pkey", "id", true, true], ["Asset_assetCode_key", "assetCode", true, false],
    ["Asset_serial_key", "serial", true, false], ["Asset_macAddress_key", "macAddress", true, false],
    ["Asset_category_idx", "category", false, false], ["Asset_status_idx", "status", false, false],
    ["Asset_location_idx", "location", false, false],
  ].map(([name, column, unique, primary]) => ({
    name, unique, primary, valid: true, ready: true, method: "btree", key_count: 1,
    attribute_count: 1, unfiltered: true, simple: true, columns: [column],
  }));
  return {
    identity: [{ database_name: "fr01_dev", read_only: "on" }],
    relations: ["Asset", "_prisma_migrations"].map((name) => ({
      name, kind: "r", persistence: "p", rls: true, force_rls: false, partitioned: false, can_alter: true,
    })),
    history: [{ migration_name: MIGRATIONS[0], checksum: plan.checksums[MIGRATIONS[0]], finished: true, rolled_back: false }],
    conflicts: [], columns, constraints: [{ name: "Asset_pkey", type: "p", columns: ["id"] }], indexes,
    enum: ["ACTIVE", "INACTIVE", "MAINTENANCE", "RETIRED"].map((value) => ({ value })),
    references: [], empty: [{ has_rows: false }],
    permissions: [{ public_usage: true, public_create: true, asset_select: true,
      history_select: true, history_insert: true, history_update: true }],
    auth: [{ kind: "r", uuid: true, usage: true, references: true, primary_key: true }],
  };
}

function mockDatabase(rows) {
  const calls = [];
  return {
    calls,
    async query(sql) {
      calls.push(sql);
      const name = Object.keys(SQL).find((key) => SQL[key] === sql);
      assert.ok(name, "Only reviewed fixed SELECT statements may be submitted");
      return structuredClone(rows[name]);
    },
  };
}
function errorCode(code) {
  return (error) => error instanceof DeploymentSafetyError && error.code === code;
}

test("requires explicit DIRECT_URL; never falls back to runtime DATABASE_URL", () => {
  const env = approvedEnvironment(); delete env.DIRECT_URL;
  assert.throws(() => resolveDeploymentTarget(env), errorCode("CONFIG_REQUIRED"));
});

for (const key of ["DB_MIGRATION_TARGET", "DB_MIGRATION_ALLOWED_HOST", "DB_MIGRATION_ALLOWED_PORT", "DB_MIGRATION_ALLOWED_DB_NAME", "DB_MIGRATION_ALLOWED_DB_USER"]) {
  test(`missing ${key} fails closed`, () => {
    const env = approvedEnvironment(); delete env[key];
    assert.throws(() => resolveDeploymentTarget(env), errorCode("CONFIG_REQUIRED"));
  });
}

test("target flag does not accept production even with matching endpoint values", () => {
  assert.throws(() => resolveDeploymentTarget({ ...approvedEnvironment(), DB_MIGRATION_TARGET: "production" }), errorCode("TARGET_NOT_DEVELOPMENT"));
});

for (const [label, replacement] of [
  ["host", "postgresql://postgres.project-dev:fake@production.invalid:5432/fr01_dev"],
  ["database", "postgresql://postgres.project-dev:fake@session.dev.invalid:5432/production"],
  ["port", "postgresql://postgres.project-dev:fake@session.dev.invalid:6543/fr01_dev"],
  ["Supabase project/user", "postgresql://postgres.project-production:fake@session.dev.invalid:5432/fr01_dev"],
]) {
  test(`rejects mismatched ${label}; no automatic endpoint rewriting`, () => {
    assert.throws(() => resolveDeploymentTarget({ ...approvedEnvironment(), DIRECT_URL: replacement }), errorCode("TARGET_MISMATCH"));
  });
}

for (const parameter of ["host=override.invalid", "options=unsafe", "pgbouncer=true", "schema=public&schema=public"]) {
  test(`rejects unsupported/duplicate URL parameter: ${parameter.split("=")[0]}`, () => {
    const env = approvedEnvironment(); env.DIRECT_URL += `&${parameter}`;
    assert.throws(() => resolveDeploymentTarget(env), errorCode("URL_PARAMETER_REJECTED"));
  });
}

test("rejects non-public migration schema and invalid URL without leaking values", () => {
  const env = approvedEnvironment();
  assert.throws(() => resolveDeploymentTarget({ ...env, DIRECT_URL: env.DIRECT_URL.replace("schema=public", "schema=auth") }), errorCode("SCHEMA_MISMATCH"));
  assert.throws(() => resolveDeploymentTarget({ ...env, DIRECT_URL: "invalid-secret-url" }), (error) => !error.message.includes("invalid-secret-url"));
});

test("initial baseline passes while users/departments/locations do not yet exist", async () => {
  const database = mockDatabase(fixture());
  const result = await inspectReadOnlyBaseline(database, resolveDeploymentTarget(approvedEnvironment()), baselinePlan);
  assert.deepEqual(result.pending, MIGRATIONS.slice(1, 4));
  assert.equal(database.calls.length, Object.keys(SQL).length);
  assert.ok(database.calls.every((sql) => sql.trimStart().startsWith("SELECT ")));
});

const badStates = [
  ["connected database differs", "CONNECTED_TARGET_MISMATCH", (f) => { f.identity[0].database_name = "production"; }],
  ["transaction is not read-only", "CONNECTED_TARGET_MISMATCH", (f) => { f.identity[0].read_only = "off"; }],
  ["missing applied baseline", "BASELINE_HISTORY_MISMATCH", (f) => { f.history = []; }],
  ["checksum differs", "HISTORY_CHECKSUM_MISMATCH", (f) => { f.history[0].checksum = "0".repeat(64); }],
  ["failed migration", "HISTORY_CONFLICT", (f) => { f.history[0].finished = false; }],
  ["rolled-back migration", "HISTORY_CONFLICT", (f) => { f.history[0].rolled_back = true; }],
  ["duplicate history record", "HISTORY_CONFLICT", (f) => { f.history.push({ ...f.history[0] }); }],
  ["unknown migration", "HISTORY_CHECKSUM_MISMATCH", (f) => { f.history[0].migration_name = "unknown"; }],
  ["partially deployed FR-01", "BASELINE_HISTORY_MISMATCH", (f) => { f.history.push({ migration_name: MIGRATIONS[1], checksum: baselinePlan.checksums[MIGRATIONS[1]], finished: true, rolled_back: false }); }],
  ["conflicting users relation", "TARGET_RELATIONS_EXIST", (f) => { f.conflicts = [{ name: "users" }]; }],
  ["forced RLS can hide rows from the migration owner", "BASELINE_RELATIONS_MISMATCH", (f) => { f.relations[0].force_rls = true; }],
  ["unexpected ID type", "BASELINE_COLUMNS_MISMATCH", (f) => { f.columns[0].type = "int8"; }],
  ["unexpected default", "BASELINE_COLUMNS_MISMATCH", (f) => { f.columns[8].default_expression = "'RETIRED'::\"AssetStatus\""; }],
  ["serial uniqueness lost", "BASELINE_INDEXES_MISMATCH", (f) => { f.indexes[2].unique = false; }],
  ["unexpected primary key", "BASELINE_CONSTRAINTS_MISMATCH", (f) => { f.constraints[0].columns = ["assetCode"]; }],
  ["enum differs", "BASELINE_ENUM_MISMATCH", (f) => { f.enum.pop(); }],
  ["external FK", "LEGACY_REFERENCES_EXIST", (f) => { f.references = [{ name: "external_fk" }]; }],
  ["legacy Asset has data", "LEGACY_ASSET_NOT_EMPTY", (f) => { f.empty[0].has_rows = true; }],
  ["missing public CREATE", "PUBLIC_PRIVILEGES_MISSING", (f) => { f.permissions[0].public_create = false; }],
  ["Auth UUID type differs", "AUTH_PREREQUISITES_MISSING", (f) => { f.auth[0].uuid = false; }],
  ["Auth primary key missing", "AUTH_PREREQUISITES_MISSING", (f) => { f.auth[0].primary_key = false; }],
  ["Auth USAGE missing", "AUTH_PREREQUISITES_MISSING", (f) => { f.auth[0].usage = false; }],
  ["Auth REFERENCES missing", "AUTH_PREREQUISITES_MISSING", (f) => { f.auth[0].references = false; }],
];
for (const [label, code, mutate] of badStates) {
  test(`preflight stops for ${label}`, async () => {
    const rows = fixture(); mutate(rows);
    await assert.rejects(inspectReadOnlyBaseline(mockDatabase(rows), resolveDeploymentTarget(approvedEnvironment()), baselinePlan), errorCode(code));
  });
}

test("read-only wrapper establishes READ ONLY before queries and always disconnects", async () => {
  const calls = [];
  class MockClient {
    constructor(options) { assert.equal(options.log.length, 0); }
    async $transaction(callback, options) {
      assert.equal(options.isolationLevel, "RepeatableRead");
      return callback({
        $executeRawUnsafe: async (sql) => { calls.push(sql); },
        $queryRawUnsafe: async (sql) => {
          assert.deepEqual(calls, [
            "SET TRANSACTION READ ONLY",
            "SET LOCAL search_path = pg_catalog, public",
            "SET LOCAL statement_timeout = '10s'",
          ]);
          return mockSprint3Database(sprint3Fixture()).query(sql);
        },
      });
    }
    async $disconnect() { calls.push("disconnect"); }
  }
  await readOnlyPreflight(resolveDeploymentTarget(approvedEnvironment()), baselinePlan, MockClient);
  assert.equal(calls.at(-1), "disconnect");
});

test("connection errors are sanitized and the mocked client is closed", async () => {
  let disconnected = false;
  class MockClient {
    async $transaction() { throw new Error(approvedEnvironment().DIRECT_URL); }
    async $disconnect() { disconnected = true; }
  }
  await assert.rejects(readOnlyPreflight(resolveDeploymentTarget(approvedEnvironment()), baselinePlan, MockClient), errorCode("PREFLIGHT_CONNECTION_FAILED"));
  assert.equal(disconnected, true);
  assert.ok(!safeFailureMessage(new Error(approvedEnvironment().DIRECT_URL)).includes("unit-test-only"));
});

test("preflight rejection never spawns the migration command", async () => {
  let spawned = false;
  await assert.rejects(deployMigrations({
    env: approvedEnvironment(), log: () => {},
    preflight: async () => { throw new DeploymentSafetyError("AUTH_PREREQUISITES_MISSING", "Mocked refusal"); },
    spawn: () => { spawned = true; },
  }), errorCode("AUTH_PREREQUISITES_MISSING"));
  assert.equal(spawned, false);
});

test("missing confirmation fails before even opening the mocked database", async () => {
  let opened = false;
  await assert.rejects(deployMigrations({ env: {}, preflight: async () => { opened = true; }, log: () => {} }), errorCode("CONFIG_REQUIRED"));
  assert.equal(opened, false);
});

test("file checksum recheck prevents spawn after a changed local plan", async () => {
  let spawned = false;
  await assert.rejects(deployMigrations({
    env: approvedEnvironment(), log: () => {},
    preflight: async (_target, plan) => { plan.snapshots[0].checksum = "changed"; return { pending: MIGRATIONS.slice(4) }; },
    spawn: () => { spawned = true; },
  }), errorCode("LOCAL_FILES_CHANGED"));
  assert.equal(spawned, false);
  assert.doesNotThrow(() => assertPlanUnchanged(loadMigrationPlan(root)));
});

test("mocked Sprint 3 success pins child URLs, preserves parent config and hides connection output", async () => {
  const logs = []; let calls = 0; let preflightPassed = false;
  const env = approvedEnvironment();
  const before = structuredClone(env);
  const target = resolveDeploymentTarget(env);
  const status = await deployMigrations({
    env, log: (message) => logs.push(message),
    preflight: async () => { preflightPassed = true; return { pending: MIGRATIONS.slice(4) }; },
    spawn: (_binary, args, options) => {
      calls++; assert.equal(preflightPassed, true);
      assert.deepEqual(args.slice(1, 4), ["migrate", "deploy", "--schema"]);
      assert.equal(options.env.DATABASE_URL, target.connectionString);
      assert.equal(options.env.DIRECT_URL, target.connectionString);
      assert.equal(resolve(options.cwd), resolve(root));
      return { status: 0, stdout: `${target.connectionString} host=${target.host} database=${target.database}`, stderr: "unit-test-only" };
    },
  });
  assert.equal(status, 0); assert.equal(calls, 1);
  assert.deepEqual(env, before);
  assert.ok(logs[0].includes("connection details are hidden"));
  for (const detail of [target.host, target.database, target.username, target.connectionString]) {
    assert.ok(!logs.join("\n").includes(detail));
  }
  assert.ok(!logs.join("\n").includes("unit-test-only"));
});

test("nonzero mocked deployment is returned without reset, resolve or retry", async () => {
  let calls = 0;
  const status = await deployMigrations({
    env: approvedEnvironment(), log: () => {},
    preflight: async () => ({ pending: MIGRATIONS.slice(4) }),
    spawn: () => { calls++; return { status: 1 }; },
  });
  assert.equal(status, 1); assert.equal(calls, 1);
});

test("redacts decoded and encoded passwords and database URLs", () => {
  const target = resolveDeploymentTarget({ ...approvedEnvironment(), DIRECT_URL: approvedEnvironment().DIRECT_URL.replace("unit-test-only", "unit%40password") });
  const safe = redactDeploymentOutput(`${target.connectionString} unit%40password unit@password`, target);
  assert.ok(!safe.includes("password"));
});

function sprint3Fixture(plan = baselinePlan) {
  return {
    identity: [{ database_name: "fr01_dev", read_only: "on" }],
    relations: ["_prisma_migrations", "users", "assets", "departments", "locations"].map((name) => ({
      name, kind: "r", persistence: "p", force_rls: false, partitioned: false, can_alter: true,
    })),
    history: MIGRATIONS.slice(0, 4).map((migration_name) => ({
      migration_name, checksum: plan.checksums[migration_name], finished: true, rolled_back: false,
    })),
    conflicts: [],
    keys: ["users", "assets", "departments", "locations"].map((table_name) => ({
      table_name, name: "id", type: "int8", type_schema: "pg_catalog", not_null: true,
      identity: "d", generated: "", primary_key: true, can_reference: true,
    })),
    permissions: [{ public_usage: true, public_create: true, history_select: true,
      history_insert: true, history_update: true }],
  };
}

function mockSprint3Database(rows) {
  const calls = [];
  const queries = { identity: SQL.identity, history: SQL.history, ...SPRINT3_SQL };
  return {
    calls,
    async query(sql) {
      calls.push(sql);
      const name = Object.keys(queries).find((key) => queries[key] === sql);
      assert.ok(name, "Only reviewed Sprint 3 SELECT statements may be submitted");
      return structuredClone(rows[name]);
    },
  };
}

test("five local migrations are accepted and four completed FR-01 records leave only G1GO-43 pending", async () => {
  assert.equal(MIGRATIONS.length, 5);
  assert.doesNotThrow(() => assertPlanUnchanged(loadMigrationPlan(root)));
  const database = mockSprint3Database(sprint3Fixture());
  const result = await inspectReadOnlySprint3(database, resolveDeploymentTarget(approvedEnvironment()), baselinePlan);
  assert.deepEqual(result.pending, ["20261202000000_add_asset_allocation_handover"]);
  assert.equal(database.calls.length, 6);
  assert.ok(database.calls.every((sql) => sql.trimStart().startsWith("SELECT ")));
});

test("verified Sprint 2 metadata flows through the read-only wrapper to exactly one mocked deployment", async () => {
  const database = mockSprint3Database(sprint3Fixture());
  let disconnected = false;
  let spawned = 0;
  class MockClient {
    async $transaction(callback) {
      return callback({
        $executeRawUnsafe: async () => {},
        $queryRawUnsafe: (sql) => database.query(sql),
      });
    }
    async $disconnect() { disconnected = true; }
  }
  const status = await deployMigrations({
    env: approvedEnvironment(), log: () => {},
    preflight: (target, plan) => readOnlyPreflight(target, plan, MockClient),
    spawn: () => {
      assert.equal(disconnected, true);
      assert.equal(database.calls.length, 6);
      spawned++;
      return { status: 0 };
    },
  });
  assert.equal(status, 0);
  assert.equal(spawned, 1);
});

const unsafeSprint3States = [
  ["wrong database", "CONNECTED_TARGET_MISMATCH", (f) => { f.identity[0].database_name = "another"; }],
  ["not read-only", "CONNECTED_TARGET_MISMATCH", (f) => { f.identity[0].read_only = "off"; }],
  ["empty history", "SPRINT3_HISTORY_MISMATCH", (f) => { f.history = []; }],
  ["legacy-only history", "SPRINT3_HISTORY_MISMATCH", (f) => { f.history = f.history.slice(0, 1); }],
  ["one missing FR-01 migration", "SPRINT3_HISTORY_MISMATCH", (f) => { f.history.splice(1, 1); }],
  ["changed historical checksum", "HISTORY_CHECKSUM_MISMATCH", (f) => { f.history[2].checksum = "0".repeat(64); }],
  ["failed migration", "HISTORY_CONFLICT", (f) => { f.history[1].finished = false; }],
  ["rolled-back migration", "HISTORY_CONFLICT", (f) => { f.history[1].rolled_back = true; }],
  ["duplicate ledger record", "HISTORY_CONFLICT", (f) => { f.history.push({ ...f.history[0] }); }],
  ["unknown applied migration", "HISTORY_CHECKSUM_MISMATCH", (f) => { f.history[0].migration_name = "unexpected"; }],
  ["G1GO-43 already applied", "SPRINT3_HISTORY_MISMATCH", (f) => { f.history.push({ migration_name: MIGRATIONS[4], checksum: baselinePlan.checksums[MIGRATIONS[4]], finished: true, rolled_back: false }); }],
  ["G1GO-43 failed", "HISTORY_CONFLICT", (f) => { f.history.push({ migration_name: MIGRATIONS[4], checksum: baselinePlan.checksums[MIGRATIONS[4]], finished: false, rolled_back: false }); }],
  ["legacy Asset remains", "SPRINT3_RELATIONS_MISMATCH", (f) => { f.relations.push({ ...f.relations[1], name: "Asset" }); }],
  ["missing referenced table", "SPRINT3_RELATIONS_MISMATCH", (f) => { f.relations.pop(); }],
  ["view instead of table", "SPRINT3_RELATIONS_MISMATCH", (f) => { f.relations[1].kind = "v"; }],
  ["partitioned reference", "SPRINT3_RELATIONS_MISMATCH", (f) => { f.relations[1].partitioned = true; }],
  ["unlogged table", "SPRINT3_RELATIONS_MISMATCH", (f) => { f.relations[1].persistence = "u"; }],
  ["hidden migration ledger", "SPRINT3_RELATIONS_MISMATCH", (f) => { f.relations[0].can_alter = false; }],
  ["forced RLS ledger", "SPRINT3_RELATIONS_MISMATCH", (f) => { f.relations[0].force_rls = true; }],
  ["transactions exists", "SPRINT3_OBJECTS_EXIST", (f) => { f.conflicts = [{ name: "asset_transactions" }]; }],
  ["items exists", "SPRINT3_OBJECTS_EXIST", (f) => { f.conflicts = [{ name: "asset_transaction_items" }]; }],
  ["both Sprint 3 tables exist", "SPRINT3_OBJECTS_EXIST", (f) => { f.conflicts = [{ name: "asset_transactions" }, { name: "asset_transaction_items" }]; }],
  ["orphan sequence name", "SPRINT3_OBJECTS_EXIST", (f) => { f.conflicts = [{ name: "asset_transactions_id_seq" }]; }],
  ["conflicting index name", "SPRINT3_OBJECTS_EXIST", (f) => { f.conflicts = [{ name: "asset_transactions_created_at_idx" }]; }],
  ["missing ID column", "SPRINT3_SCHEMA_DRIFT", (f) => { f.keys.pop(); }],
  ["UUID primary key", "SPRINT3_SCHEMA_DRIFT", (f) => { f.keys[0].type = "uuid"; }],
  ["domain instead of native BIGINT", "SPRINT3_SCHEMA_DRIFT", (f) => { f.keys[0].type_schema = "public"; }],
  ["nullable ID", "SPRINT3_SCHEMA_DRIFT", (f) => { f.keys[0].not_null = false; }],
  ["missing identity", "SPRINT3_SCHEMA_DRIFT", (f) => { f.keys[0].identity = ""; }],
  ["invalid/deferrable/composite PK", "SPRINT3_SCHEMA_DRIFT", (f) => { f.keys[0].primary_key = false; }],
  ["missing REFERENCES", "SPRINT3_REFERENCES_MISSING", (f) => { f.keys[1].can_reference = false; }],
  ["missing public CREATE", "PUBLIC_PRIVILEGES_MISSING", (f) => { f.permissions[0].public_create = false; }],
  ["missing ledger INSERT", "PUBLIC_PRIVILEGES_MISSING", (f) => { f.permissions[0].history_insert = false; }],
];
for (const [label, code, mutate] of unsafeSprint3States) {
  test(`Sprint 3 refuses ${label} before spawning Prisma`, async () => {
    const rows = sprint3Fixture(); mutate(rows);
    let spawned = false;
    await assert.rejects(deployMigrations({ env: approvedEnvironment(), log: () => {},
      preflight: (target, plan) => inspectReadOnlySprint3(mockSprint3Database(rows), target, plan),
      spawn: () => { spawned = true; },
    }), errorCode(code));
    assert.equal(spawned, false);
  });
}

for (const pending of [undefined, [], MIGRATIONS.slice(1), MIGRATIONS.slice(3), ["unexpected"]]) {
  test(`rejects an unapproved pending list: ${JSON.stringify(pending)}`, async () => {
    assert.throws(() => assertSprint3Pending({ pending }), errorCode("SPRINT3_PENDING_MISMATCH"));
    let spawned = false;
    await assert.rejects(deployMigrations({ env: approvedEnvironment(), log: () => {},
      preflight: async () => ({ pending }), spawn: () => { spawned = true; },
    }), errorCode("SPRINT3_PENDING_MISMATCH"));
    assert.equal(spawned, false);
  });
}

test("rejects a matching allowlisted Transaction pooler port", () => {
  const env = approvedEnvironment(); env.DB_MIGRATION_ALLOWED_PORT = "6543";
  env.DIRECT_URL = env.DIRECT_URL.replace(":5432/", ":6543/");
  assert.throws(() => resolveDeploymentTarget(env), errorCode("TRANSACTION_POOLER_REJECTED"));
});

test("accepts the approved Supabase Session pooler and leaves input config unchanged", () => {
  const env = approvedEnvironment(); env.DB_MIGRATION_ALLOWED_HOST = "region.pooler.supabase.com";
  env.DIRECT_URL = env.DIRECT_URL.replace("session.dev.invalid", env.DB_MIGRATION_ALLOWED_HOST);
  const before = structuredClone(env);
  const target = resolveDeploymentTarget(env);
  assert.equal(new URL(target.connectionString).port, "5432");
  assert.deepEqual(env, before);
});

test("checksums detect a locally edited applied migration without touching repository history", async () => {
  const directory = mkdtempSync(join(tmpdir(), "g1go43-runner-"));
  try {
    mkdirSync(join(directory, "prisma", "migrations"), { recursive: true });
    for (const file of ["package.json", "package-lock.json", "prisma/schema.prisma", "prisma/migrations/migration_lock.toml",
      ...MIGRATIONS.map((name) => `prisma/migrations/${name}/migration.sql`)]) {
      mkdirSync(dirname(join(directory, file)), { recursive: true });
      cpSync(join(root, file), join(directory, file));
    }
    const file = join(directory, "prisma", "migrations", MIGRATIONS[0], "migration.sql");
    const goodPlan = loadMigrationPlan(directory);
    writeFileSync(file, `${readFileSync(file, "utf8")}\n-- simulated local edit\n`);
    assert.throws(() => assertPlanUnchanged(goodPlan), errorCode("LOCAL_FILES_CHANGED"));
    await assert.rejects(inspectReadOnlySprint3(mockSprint3Database(sprint3Fixture(goodPlan)),
      resolveDeploymentTarget(approvedEnvironment()), loadMigrationPlan(directory)), errorCode("HISTORY_CHECKSUM_MISMATCH"));
    mkdirSync(join(directory, "prisma", "migrations", "unexpected_migration"));
    assert.throws(() => loadMigrationPlan(directory), errorCode("LOCAL_CHAIN_MISMATCH"));
  } finally {
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()));
    assert.ok(basename(directory).startsWith("g1go43-runner-"));
    rmSync(directory, { recursive: true });
  }
});
