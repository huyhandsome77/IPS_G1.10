// Owned source snapshot prevents unchanged fixtures overwriting old evidence.
import { cpSync, mkdirSync, mkdtempSync, realpathSync, readFileSync, writeFileSync, symlinkSync, unlinkSync, rmSync, existsSync } from 'node:fs';
import { join, resolve, dirname, basename } from 'node:path';
import { spawnSync } from 'node:child_process';
const root = realpathSync('.'), directory = mkdtempSync(join(root, 'archive/maintenance-step0521-review-'));
const linked = [], result = { scope: 'TEST_ONLY_NOT_PRODUCTION_ACCEPTANCE', attempts: [], userProcessesStopped: false };
const out = join(root, 'docs/reports/evidence/MAINTENANCE-STEP-05.2.1/native-results.json');
let code = 1;
function copy(p) { mkdirSync(dirname(join(directory, p)), { recursive: true }); cpSync(join(root, p), join(directory, p), { recursive: true }); }
try {
  for (const p of ['src', 'prisma', 'scripts', 'tests', 'docs/security', 'package.json', 'package-lock.json', 'tsconfig.json', 'next-env.d.ts']) copy(p);
  for (const step of ['02', '04', '05.2.1']) mkdirSync(join(directory, 'docs/reports/evidence/MAINTENANCE-STEP-' + step), { recursive: true });
  mkdirSync(join(directory, 'archive/qr-postgres'), { recursive: true });
  for (const [target, link] of [[join(root, 'node_modules'), join(directory, 'node_modules')], [join(root, 'archive/qr-postgres/pgsql'), join(directory, 'archive/qr-postgres/pgsql')]]) {
    symlinkSync(target, link, 'junction'); linked.push(link);
  }
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(?:PG|DATABASE_URL$|DIRECT_URL$|MAINTENANCE_|ASSET_QR_|SUPABASE_)/i.test(k)));
  const args = ['tests/maintenance/global-end-native.mjs'];
  const r = spawnSync(process.execPath, args, { cwd: directory, env, encoding: 'utf8', windowsHide: true, timeout: 180000, maxBuffer: 8 * 1024 * 1024 });
  result.attempts.push({ command: 'node ' + args.join(' '), exit: r.status, stdout: r.stdout, stderr: r.stderr, error: r.error?.message ?? null });
  for (const [key, path] of [['native', '05.2.1/native-results.json'], ['profile', '04/runtime-preflight.json'], ['cleanup', '04/cleanup.json']]) {
    const p = join(directory, 'docs/reports/evidence/MAINTENANCE-STEP-' + path);
    result[key] = existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null;
  }
  code = r.status === 0 && result.cleanup?.stopped && result.cleanup?.clusterFilesRemoved ? 0 : 1;
  console.log(JSON.stringify({ exit: r.status, cases: result.native?.cases?.map(x => ({ name: x.name, pass: x.pass, result: x.result?.kind ?? x.result })), cleanup: result.cleanup }));
} finally {
  for (const link of linked.reverse()) unlinkSync(link);
  if (dirname(resolve(directory)) !== resolve(root, 'archive') || !basename(directory).startsWith('maintenance-step0521-review-')) throw Error('Unsafe snapshot cleanup');
  // Never recursively delete a running cluster if child failed during cleanup.
  if (existsSync(join(directory, 'archive'))) {
    const { readdirSync } = await import('node:fs');
    for (const entry of readdirSync(join(directory, 'archive'))) {
      if (entry.startsWith('maintenance-step02-') && existsSync(join(directory, 'archive', entry, 'data/postmaster.pid'))) throw Error('Cluster still present; preserve snapshot for owned cleanup');
    }
  }
  rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  result.sourceSnapshotRemoved = !existsSync(directory);
  const prior = existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : null;
  if (prior) result.previousAttempts = [...(prior.previousAttempts ?? []), prior];
  writeFileSync(out, JSON.stringify(result, null, 2) + '\n');
}
process.exitCode = code;
