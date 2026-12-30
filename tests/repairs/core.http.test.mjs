import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { localAuth, freePort } from '../asset-qr/local-auth.mjs';
import { cleanEnv, root } from '../maintenance/work-result-foundation.fixture.mjs';
import { repairFixture } from './fixture.mjs';

const read = file => JSON.parse(readFileSync(file, 'utf8'));
const collection = join(root, 'postman/Repair-API.postman_collection.json');

test('FR-07 core HTTP and Newman on an isolated runtime', { timeout: 240000 }, async t => {
  const f = await repairFixture();
  let auth, server, exit, temporary;
  try {
    const asset = await f.asset(), claim = await f.asset();
    auth = await localAuth();
    const port = await freePort(), base = 'http://127.0.0.1:' + port;
    const db = new URL(f.runtimeUrl);
    assert.equal(db.hostname, '127.0.0.1');
    assert.equal(db.port, '54329');
    assert.equal(db.username, 'ips_app_runtime_v1');
    assert.equal(db.pathname, '/' + f.upgrade.name);
    const env = { ...cleanEnv(), NODE_ENV: 'development', NEXT_TELEMETRY_DISABLED: '1',
      DATABASE_URL: db.href, DIRECT_URL: db.href, SUPABASE_URL: auth.origin, SUPABASE_PUBLISHABLE_KEY: 'local-repair-qa-fixture' };
    server = spawn(process.execPath, [join(root, 'node_modules/next/dist/bin/next'), 'dev', '--webpack', '--hostname', '127.0.0.1', '--port', String(port)], {
      cwd: root, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    });
    let log = '';
    for (const stream of [server.stdout, server.stderr]) stream.on('data', data => { log = (log + data).slice(-3000); });
    exit = new Promise(done => server.once('exit', done));
    let ready = false;
    for (let attempt = 0; attempt < 90 && server.exitCode === null; attempt++) {
      try {
        const response = await fetch(base + '/api/repairs', { signal: AbortSignal.timeout(12000) });
        if (response.status === 401) {
          assert.equal(response.headers.get('www-authenticate'), 'Bearer');
          assert.equal(response.headers.get('cache-control'), 'private, no-store');
          ready = true;
          break;
        }
      } catch (error) {
        if (error instanceof assert.AssertionError) throw error;
      }
      await new Promise(done => setTimeout(done, 300));
    }
    assert.ok(ready, 'Owned Next app did not reach 401.\n' + log);
    const denied = await fetch(base + '/api/repairs', { headers: { Authorization: 'Bearer ' + auth.token(f.admin) } });
    assert.equal(denied.status, 403);
    const inactive = await fetch(base + '/api/repairs', { headers: { Authorization: 'Bearer ' + auth.token(f.tech, { exp: 1 }) } });
    assert.equal(inactive.status, 401);

    temporary = mkdtempSync(join(tmpdir(), 'ips-repair-http-'));
    const environment = join(temporary, 'env.json'), reportPath = join(temporary, 'run.json');
    const vars = {
      baseUrl: base, isolatedTestBaseUrl: base, testTarget: 'isolated-test', autoLogin: 'false',
      allowWriteTests: 'true', databaseIsolatedConfirmed: 'true',
      repairAssetId: String(asset.id), repairClaimAssetId: String(claim.id), repairTechnicianId: String(f.tech.id),
      nvktToken: auth.token(f.tech), nvqltsToken: auth.token(f.manager),
    };
    const template = read(join(root, 'postman/IPS-Shared.template.json'));
    writeFileSync(environment, JSON.stringify({ ...template, values: template.values.map(entry => ({ ...entry, value: vars[entry.key] ?? entry.value })) }));
    const newman = spawn(process.platform === 'win32' ? 'newman.exe' : 'newman',
      ['run', collection, '-e', environment, '--reporters', 'json', '--reporter-json-export', reportPath,
        '--timeout-request', '40000', '--timeout-script', '10000'],
      { cwd: root, windowsHide: true, env: cleanEnv(), stdio: 'ignore' });
    const status = await new Promise((resolve, reject) => {
      newman.once('error', reject);
      newman.once('exit', resolve);
    });
    const { run } = read(reportPath);
    const results = run.executions.map(row => ({ name: row.item.name, status: row.response?.code ?? null }));
    t.diagnostic(JSON.stringify({ requests: run.stats.requests.total, assertions: run.stats.assertions.total,
      failures: run.failures.map(failure => ({ label: failure.error?.test, message: failure.error?.message })), results }));
    assert.equal(status, 0);
    assert.equal(run.stats.requests.total, 16);
    assert.equal(results.filter(row => row.status !== null).length, 16);
    assert.equal(run.failures.length, 0);
    assert.equal(await f.owner.repair.count({ where: { assetId: asset.id } }), 1, 'Repeated create must keep one stored repair');
  } finally {
    if (server && server.exitCode === null) {
      if (process.platform === 'win32') spawnSync('taskkill.exe', ['/PID', String(server.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
      else server.kill('SIGTERM');
      await exit;
    }
    if (auth) await auth.close();
    if (temporary) {
      assert.equal(dirname(temporary), tmpdir());
      assert.match(basename(temporary), /^ips-repair-http-/);
      rmSync(temporary, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
    const cleanup = await f.close();
    assert.equal(cleanup.stopped && cleanup.clusterRemoved, true);
  }
});
