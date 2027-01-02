import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { localAuth, freePort } from '../asset-qr/local-auth.mjs';
import { cleanEnv, root } from '../maintenance/work-result-foundation.fixture.mjs';
import { repairFixture } from './fixture.mjs';

const read = file => JSON.parse(readFileSync(file, 'utf8'));
const collection = join(root, 'postman/Repair-API.postman_collection.json');
const require = createRequire(import.meta.url);
const { MaintenanceWorkService } = require('../../src/modules/maintenance/maintenance-work.service.ts');

test('FR-07 core HTTP and Newman on an isolated runtime', { timeout: 240000 }, async t => {
  const f = await repairFixture({ maintenanceHistory: true });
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

    const historyAsset = await f.asset();
    const technician = await f.user('NVKT', 'LOCATION', f.locA.id, ['maintenance.work.read', 'maintenance.inspection.create',
      'maintenance.work.create', 'maintenance.work.execute', 'maintenance.result.create']);
    const maintainer = await f.user('NVQLTS', 'LOCATION', f.locA.id, ['maintenance.work.assign']);
    const outsideHistory = await f.user('NVKT', 'LOCATION', f.locB.id, ['maintenance.work.read']);
    // This adapter only seeds a Maintenance history row in the owned fixture.
    const upkeep = new MaintenanceWorkService(f.runtime, { async inspect() { return { status: 'CLEAR', requiresRecheck: false }; } });
    const inspection = (await upkeep.createInspection(technician.actor, { assetId: String(historyAsset.id),
      observedAt: new Date().toISOString(), observation: 'Synthetic inspection', finding: 'MAINTENANCE_NEEDED', requestKey: 'repair-history-inspect' })).data;
    const [{ instant }] = await f.owner.$queryRaw`SELECT clock_timestamp() AS instant`;
    const dueDate = new Date(instant.valueOf() + 31 * 3600000).toISOString().slice(0, 10);
    const work = (await upkeep.createConditionWork(technician.actor, { inspectionId: inspection.id, dueDate,
      checklist: [{ key: 'inspect', label: 'Synthetic check', required: true, measurementRequired: true }],
      reason: 'Synthetic history fixture', requestKey: 'repair-history-create' })).data;
    const assigned = await upkeep.assignWork(maintainer.actor, BigInt(work.id),
      { assignedTo: String(technician.id), expectedWorkVersion: work.version, reason: 'Synthetic assignment' });
    const started = await upkeep.startWork(technician.actor, BigInt(work.id), { expectedWorkVersion: assigned.version });
    const saved = (await upkeep.recordResult(technician.actor, BigInt(work.id), 'repair-history-result', {
      expectedWorkVersion: started.version, performedAt: new Date().toISOString(), content: 'Synthetic',
      items: [{ key: 'inspect', completed: true, measurement: 1 }],
      outcome: 'FOLLOW_UP', conditionAfter: 'UNKNOWN', outstanding: 'Synthetic outstanding',
    })).data;
    const historyPath = base + '/api/maintenance/assets/' + historyAsset.id + '/history';
    const historyRequest = who => fetch(historyPath, { headers: who ? { Authorization: 'Bearer ' + auth.token(who) } : {} });
    const historyResponse = await historyRequest(technician);
    assert.equal(historyResponse.status, 200);
    const history = await historyResponse.json();
    assert.equal(history.pagination.total, 1);
    assert.equal(history.data[0].id, saved.id);
    assert.equal(history.data[0].outcome, 'FOLLOW_UP');
    assert.equal((await historyRequest(outsideHistory)).status, 404);
    assert.equal((await historyRequest(f.admin)).status, 403);
    assert.equal((await historyRequest()).status, 401);
    t.diagnostic('Maintenance asset history on stage #17: 200 with original result, 404 outside scope, 403 without grant, 401 without token');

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
    assert.equal(run.stats.requests.total, 19);
    assert.equal(results.filter(row => row.status !== null).length, 19);
    assert.equal(results.find(row => row.name.startsWith('REPAIR-18:')).status, 503);
    assert.equal(await f.owner.repairResult.count(), 0);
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
