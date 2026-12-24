// Preserve historical evidence: unchanged suites execute in an owned snapshot.
import { cpSync, mkdirSync, mkdtempSync, realpathSync, readFileSync, writeFileSync, symlinkSync, unlinkSync, rmSync, existsSync } from 'node:fs';
import { join, resolve, dirname, basename } from 'node:path';
import { spawnSync } from 'node:child_process';
const root = realpathSync('.'), directory = mkdtempSync(join(root, 'archive/maintenance-step052-regression-'));
const output = join(root, 'docs/reports/evidence/MAINTENANCE-STEP-05.2/regression.json'), linked = [], runs = [];
const result = { runs, nativeCoreArtifacts: {}, historicalFilesWritten: false };
let failed = false;
function copy(p) { mkdirSync(dirname(join(directory, p)), { recursive: true }); cpSync(join(root, p), join(directory, p), { recursive: true }); }
function run(name, files, timeout = 180000) {
  const args = ['--test', '--test-concurrency=1', ...files];
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(?:PG|DATABASE_URL$|DIRECT_URL$|MAINTENANCE_|NOTIFICATION_TEST_|NOTIFICATION_ALLOW_)/i.test(k)));
  const r = spawnSync(process.execPath, args, { cwd: directory, env, encoding: 'utf8', windowsHide: true, timeout, maxBuffer: 8 * 1024 * 1024 });
  const tap = r.stdout ?? '', metric = key => Number(tap.match(new RegExp('^# ' + key + ' (\\d+)$', 'm'))?.[1] ?? 0);
  const parents = Math.max(0, [...tap.matchAll(/^\s*1\.\.\d+\s*$/gm)].length - 1);
  const entry = { name, command: 'node ' + args.join(' '), exit: r.status, entries: metric('tests'), parents, leaves: metric('tests') - parents,
    pass: metric('pass'), fail: metric('fail'), skip: metric('skipped'), cancelled: metric('cancelled'), tap, stderr: r.stderr, error: r.error?.message ?? null };
  runs.push(entry); if (r.status !== 0 || entry.skip || entry.cancelled) failed = true;
  console.log(JSON.stringify({ name, exit: r.status, leaves: entry.leaves, parents, fail: entry.fail, skip: entry.skip }));
}
try {
  for (const p of ['src', 'prisma', 'scripts', 'tests', 'docs/security', 'package.json', 'package-lock.json', 'tsconfig.json', 'next-env.d.ts']) copy(p);
  for (const suffix of ['03', '04', '05.1']) mkdirSync(join(directory, 'docs/reports/evidence/MAINTENANCE-STEP-' + suffix), { recursive: true });
  copy('docs/reports/evidence/MAINTENANCE-STEP-05/gate-results.json');
  copy('docs/reports/evidence/SPRINT-5-QR-AUTHORIZATION/permission-contract-before.json'); copy('docs/api/openapi.yaml');
  for (const p of ['Asset-QR-Sprint5-API.postman_collection.json', 'Backend-Authorization.postman_collection.json', 'IPS-Shared.template.json', 'auth-profiles.json']) copy('postman/' + p);
  mkdirSync(join(directory, 'archive/qr-postgres'), { recursive: true });
  for (const [target, link] of [[join(root, 'node_modules'), join(directory, 'node_modules')], [join(root, 'archive/qr-postgres/pgsql'), join(directory, 'archive/qr-postgres/pgsql')]]) {
    symlinkSync(target, link, 'junction'); linked.push(link);
  }
  run('STEP04 native non-owner core/concurrency/rollback', ['tests/maintenance/plan-core.postgres.test.mjs']);
  for (const p of ['cleanup.json', 'runtime-preflight.json', 'regression.json']) {
    const f = join(directory, 'docs/reports/evidence/MAINTENANCE-STEP-04', p);
    result.nativeCoreArtifacts[p] = existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null;
  }
  run('STEP03 fixed/generated/performance/TZ +STEP05.1 prototype +STEP04 unit', ['tests/maintenance/calendar.test.mjs', 'tests/maintenance/revision.test.mjs',
    'tests/maintenance/generated.test.mjs', 'tests/maintenance/resume-scalability.design.test.mjs', 'tests/maintenance/plan-core.unit.test.mjs']);
  run('STEP02 permissions/safety +Notification schema', ['tests/maintenance/permissions.test.mjs', 'tests/maintenance/safety.test.mjs', 'tests/notifications/schema.test.mjs']);
  run('Relevant Auth/Authorization/Asset QR/Notification', ['tests/allocation/backend-authorization.test.mjs', 'tests/allocation/location-scope.test.mjs',
    'tests/asset-qr/qr.unit.test.mjs', 'tests/asset-qr/authorization.unit.test.mjs', 'tests/asset-qr/contracts.test.mjs',
    'tests/notifications/core.unit.test.mjs', 'tests/notifications/api.unit.test.mjs', 'tests/notifications/movement-core.unit.test.mjs',
    'tests/notifications/allocation-hooks.unit.test.mjs', 'tests/notifications/movement-hooks.unit.test.mjs', 'tests/notifications/prisma-errors.test.mjs']);
} finally {
  for (const link of linked.reverse()) unlinkSync(link);
  if (dirname(resolve(directory)) !== resolve(root, 'archive') || !basename(directory).startsWith('maintenance-step052-regression-')) throw Error('Unsafe snapshot cleanup');
  rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  result.sourceSnapshotRemoved = !existsSync(directory); writeFileSync(output, JSON.stringify(result, null, 2) + '\n');
}
process.exitCode = failed ? 1 : 0;
