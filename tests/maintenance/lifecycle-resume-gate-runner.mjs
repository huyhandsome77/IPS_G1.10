// Protect the STEP04 fixture's fixed evidence paths with a disposable snapshot.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, realpathSync, symlinkSync, unlinkSync, rmSync, existsSync } from 'node:fs';
import { resolve, dirname, basename, join } from 'node:path';
import { spawnSync } from 'node:child_process';
const root = realpathSync('.'), directory = mkdtempSync(join(root, 'archive/maintenance-step05-gate-'));
const output = join(root, 'docs/reports/evidence/MAINTENANCE-STEP-05'), linked = [];
let exitCode = 1;
try {
  for (const file of ['src', 'prisma', 'scripts', 'tests', 'docs/security', 'package.json', 'package-lock.json', 'tsconfig.json', 'next-env.d.ts'])
    cpSync(join(root, file), join(directory, file), { recursive: true });
  for (const step of ['04', '05']) mkdirSync(join(directory, 'docs/reports/evidence/MAINTENANCE-STEP-' + step), { recursive: true });
  mkdirSync(join(directory, 'archive/qr-postgres'), { recursive: true });
  for (const [target, file] of [[join(root, 'node_modules'), join(directory, 'node_modules')],
    [join(root, 'archive/qr-postgres/pgsql'), join(directory, 'archive/qr-postgres/pgsql')]]) {
    symlinkSync(target, file, 'junction'); linked.push(file);
  }
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(?:PG|DATABASE_URL$|DIRECT_URL$|MAINTENANCE_|NOTIFICATION_TEST_|NOTIFICATION_ALLOW_)/i.test(k)));
  const args = ['--test', '--test-concurrency=1', 'tests/maintenance/lifecycle-resume-gate.test.mjs'];
  const result = spawnSync(process.execPath, args, { cwd: directory, env: { ...env, MAINTENANCE_STEP05_GATE_SNAPSHOT: directory },
    encoding: 'utf8', windowsHide: true, timeout: 210000, maxBuffer: 4 * 1024 * 1024 });
  writeFileSync(join(output, 'native-gate.tap'), result.stdout ?? '');
  const report = join(directory, 'docs/reports/evidence/MAINTENANCE-STEP-05/gate-results.json');
  const data = existsSync(report) ? JSON.parse(readFileSync(report, 'utf8')) : {};
  data.execution = { command: 'node tests/maintenance/lifecycle-resume-gate-runner.mjs', childCommand: 'node ' + args.join(' '),
    exit: result.status, stderr: result.stderr ?? '', error: result.error?.message ?? null, node: process.version };
  writeFileSync(join(output, 'gate-results.json'), JSON.stringify(data, null, 2) + '\n');
  exitCode = result.status ?? 1;
} finally {
  for (const file of linked.reverse()) unlinkSync(file);
  if (dirname(resolve(directory)) !== resolve(root, 'archive') || !basename(directory).startsWith('maintenance-step05-gate-')) throw Error('Unsafe snapshot cleanup');
  rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  const artifact = join(output, 'gate-results.json');
  if (existsSync(artifact)) {
    const data = JSON.parse(readFileSync(artifact, 'utf8')); data.sourceSnapshotRemoved = !existsSync(directory);
    data.historicalEvidenceModified = false; writeFileSync(artifact, JSON.stringify(data, null, 2) + '\n');
  }
}
console.log(JSON.stringify({ exit: exitCode, purpose: 'STEP05 Resume decision gate reproduction' }));
process.exitCode = exitCode;
