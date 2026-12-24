// Run unchanged historical suites in a disposable source snapshot. Some old
// suites write evidence at fixed paths: never let them overwrite historical data.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, realpathSync, symlinkSync, unlinkSync, rmSync, existsSync } from 'node:fs';
import { join, resolve, dirname, basename } from 'node:path';
import { spawnSync } from 'node:child_process';
const root = realpathSync('.'), evidence = join(root, 'docs/reports/evidence/MAINTENANCE-STEP-04');
const shadow = mkdtempSync(join(root, 'archive/maintenance-step04-regression-'));
const artifact = join(evidence, 'regression.json');
const results = existsSync(artifact) ? JSON.parse(readFileSync(artifact, 'utf8')) : {};
const linked = [];
let failed = false;
function copy(path) { mkdirSync(dirname(join(shadow, path)), { recursive: true }); cpSync(join(root, path), join(shadow, path), { recursive: true }); }
function run(name, paths, timeout = 180000) {
  const args = ['--test', '--test-concurrency=1', ...paths];
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(?:PG|DATABASE_URL$|DIRECT_URL$|MAINTENANCE_|NOTIFICATION_TEST_|NOTIFICATION_ALLOW_)/i.test(k)));
  const result = spawnSync(process.execPath, args, { cwd: shadow, env, encoding: 'utf8', windowsHide: true, timeout, maxBuffer: 8 * 1024 * 1024 });
  const output = result.stdout ?? '';
  const metric = key => Number(output.match(new RegExp('^# ' + key + ' (\\d+)$', 'm'))?.[1] ?? 0);
  const entry = { name, command: ['node', ...args].join(' '), cwd: 'disposable source snapshot (no environment files)', exit: result.status,
    counts: Object.fromEntries(['tests', 'pass', 'fail', 'skipped', 'cancelled'].map(k => [k, metric(k)])), stdout: output, stderr: result.stderr ?? '',
    error: result.error?.message ?? null };
  (results.historicalRegression ??= []).push(entry);
  if (result.status !== 0 || entry.counts.skipped || entry.counts.cancelled) failed = true;
  console.log(JSON.stringify({ name, exit: entry.exit, ...entry.counts }));
}
try {
  for (const p of ['src', 'prisma', 'scripts', 'tests', 'docs/security', 'package.json', 'package-lock.json', 'tsconfig.json', 'next-env.d.ts']) copy(p);
  for (const dir of ['MAINTENANCE-STEP-02', 'MAINTENANCE-STEP-03']) mkdirSync(join(shadow, 'docs/reports/evidence', dir), { recursive: true });
  copy('docs/reports/evidence/SPRINT-5-QR-AUTHORIZATION/permission-contract-before.json');
  copy('docs/api/openapi.yaml');
  copy('postman/Asset-QR-Sprint5-API.postman_collection.json'); copy('postman/IPS-Shared.template.json');
  copy('postman/Backend-Authorization.postman_collection.json');
  copy('postman/auth-profiles.json');
  mkdirSync(join(shadow, 'archive/qr-postgres'), { recursive: true });
  for (const [target, path] of [[join(root, 'node_modules'), join(shadow, 'node_modules')],
    [join(root, 'archive/qr-postgres/pgsql'), join(shadow, 'archive/qr-postgres/pgsql')]]) {
    symlinkSync(target, path, 'junction'); linked.push(path);
  }
  if (!process.argv.includes('--related-only')) {
  run('STEP02 native fresh/upgrade/profile regression', ['tests/maintenance/database.test.mjs']);
  results.historicalNativeArtifacts = Object.fromEntries(['cleanup.json', 'catalog-verification.json'].map(p => [p,
    existsSync(join(shadow, 'docs/reports/evidence/MAINTENANCE-STEP-02', p)) ? JSON.parse(readFileSync(join(shadow, 'docs/reports/evidence/MAINTENANCE-STEP-02', p), 'utf8')) : null]));
  run('STEP02 permissions/safety and Notification schema', ['tests/maintenance/permissions.test.mjs', 'tests/maintenance/safety.test.mjs', 'tests/notifications/schema.test.mjs']);
  run('STEP03 fixed/generated/timezone/performance', ['tests/maintenance/calendar.test.mjs', 'tests/maintenance/revision.test.mjs', 'tests/maintenance/generated.test.mjs']);
  results.generatedPerformance = JSON.parse(readFileSync(join(shadow, 'docs/reports/evidence/MAINTENANCE-STEP-03/performance.json'), 'utf8'));
  }
  run('Relevant authorization/QR/Notification unit regressions', ['tests/allocation/backend-authorization.test.mjs', 'tests/allocation/location-scope.test.mjs',
    'tests/asset-qr/qr.unit.test.mjs', 'tests/asset-qr/authorization.unit.test.mjs', 'tests/asset-qr/contracts.test.mjs',
    'tests/notifications/core.unit.test.mjs', 'tests/notifications/api.unit.test.mjs', 'tests/notifications/movement-core.unit.test.mjs',
    'tests/notifications/allocation-hooks.unit.test.mjs', 'tests/notifications/movement-hooks.unit.test.mjs', 'tests/notifications/prisma-errors.test.mjs']);
} finally {
  // Unlink junctions first; recursive deletion can never traverse dependencies.
  for (const path of linked.reverse()) unlinkSync(path);
  if (dirname(resolve(shadow)) !== resolve(root, 'archive') || !basename(shadow).startsWith('maintenance-step04-regression-')) throw Error('Unsafe snapshot cleanup');
  rmSync(shadow, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  results.sourceSnapshotRemoved = !existsSync(shadow); results.originalHistoricalEvidenceWritten = false;
  writeFileSync(artifact, JSON.stringify(results, null, 2) + '\n');
}
if (failed) process.exitCode = 1;
