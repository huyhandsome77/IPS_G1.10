import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { isolatedQrUrls, qrFixture, grant } from './fixture.mjs';
import { localAuth, freePort } from './local-auth.mjs';

test('QR production HTTP integration using real JWT, non-owner PostgreSQL, FR-02 and FR-03', {
  skip: !process.env.SPRINT5_TEST_DATABASE_URL && 'Requires explicit isolated PostgreSQL configuration and production build',
  timeout: 120000,
}, async t => {
  assert.ok(existsSync('.next/BUILD_ID'), 'Run production build first');
  const urls = isolatedQrUrls();
  const f = await qrFixture(urls);
  const auth = await localAuth();
  const port = await freePort(), base = `http://127.0.0.1:${port}`;
  const logs = [];
  const app = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', String(port)], {
    cwd: resolve('.'), env: { ...process.env, NODE_ENV: 'production', DATABASE_URL: urls.runtime, DIRECT_URL: urls.runtime,
      SUPABASE_URL: auth.origin, NEXT_PUBLIC_SUPABASE_URL: auth.origin,
      SUPABASE_PUBLISHABLE_KEY: 'qr-local-test', NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'qr-local-test',
      ASSET_QR_BASE_URL: 'https://assets.example.com' }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  app.stdout.on('data', d => logs.push(d.toString())); app.stderr.on('data', d => logs.push(d.toString()));
  const managerToken = auth.token(f.manager);
  const api = async (path, { token = managerToken, method = 'GET', body, headers = {} } = {}) => {
    const response = await fetch(`${base}${path}`, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
    assert.match(response.headers.get('cache-control'), /no-store/); assert.match(response.headers.get('vary'), /Authorization/i);
    const buffer = Buffer.from(await response.arrayBuffer());
    const json = response.headers.get('content-type')?.includes('application/json') ? JSON.parse(buffer.toString()) : null;
    return { response, status: response.status, buffer, json };
  };
  let asset, qr;
  try {
    const deadline = Date.now() + 45000;
    while (true) {
      try { if ((await fetch(`${base}/api/health/db`)).ok) break; } catch { /* starting */ }
      if (Date.now() > deadline || app.exitCode !== null) throw new Error(`Local test server failed to start: ${logs.join('').slice(-1500)}`);
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    await t.test('POST creates an asset and QR atomically, preserving the FR-01 fields', async () => {
      const result = await api('/api/assets', { method: 'POST', body: { modelId: f.model.id.toString(), assetCode: `${f.marker}-new`, assetName: 'QR HTTP', conditionStatus: 'GOOD' } });
      assert.equal(result.status, 201, JSON.stringify(result.json)); asset = result.json.data; qr = asset.qr;
      assert.equal(result.response.headers.get('x-content-type-options'), 'nosniff');
      assert.ok(qr); assert.equal(qr.assetId, asset.id); assert.equal(qr.imageUrl, `/api/assets/${asset.id}/qr/image`);
      assert.equal(qr.qrUrl, `https://assets.example.com/qr/${qr.token}`);
      assert.equal(await f.db.assetQrCode.count({ where: { assetId: BigInt(asset.id) } }), 1);
    });
    await t.test('metadata + scan return matching IDs; Host header cannot control QR URL', async () => {
      const metadata = await api(`/api/assets/${asset.id}/qr`, { headers: { Host: 'attacker.invalid' } });
      assert.equal(metadata.status, 200); assert.deepEqual(metadata.json.data, qr);
      const scan = await api(`/api/qr/${qr.token}`); assert.equal(scan.status, 200);
      assert.deepEqual(scan.json.data, { assetId: asset.id, assetCode: asset.assetCode });
    });
    await t.test('PNG/SVG downloads, inline display, private headers and reprint stability', async () => {
      for (const [format, download] of [['png', false], ['svg', true], ['png', true]]) {
        const result = await api(`${qr.imageUrl}?format=${format}&download=${download}`);
        assert.equal(result.status, 200); assert.equal(result.json, null);
        assert.equal(result.response.headers.get('content-type'), format === 'png' ? 'image/png' : 'image/svg+xml');
        assert.equal(result.response.headers.get('x-content-type-options'), 'nosniff');
        assert.equal(result.response.headers.get('cache-control'), 'private, no-store');
        assert.match(result.response.headers.get('content-disposition'), download ? /^attachment;/ : /^inline;/);
        if (format === 'png') { assert.equal(result.buffer.readUInt32BE(16), 512); assert.equal(result.buffer.readUInt32BE(20), 512); }
        else assert.match(result.buffer.toString(), /<svg/);
      }
      assert.equal((await api(`/api/assets/${asset.id}/qr`)).json.data.token, qr.token);
    });
    await t.test('strict UUID/path/query validation returns JSON 400', async () => {
      for (const path of ['/api/qr/not-a-uuid', `/api/assets/${asset.assetCode}/qr`, '/api/assets/9223372036854775808/qr',
        `${qr.imageUrl}?format=jpg`, `${qr.imageUrl}?size=1024`, `${qr.imageUrl}?format=png&format=svg`,
        `${qr.imageUrl}?download=1`, `/api/assets/${asset.id}/qr?x=1`, `/api/qr/${qr.token}?url=https://evil.invalid`]) {
        const result = await api(path); assert.equal(result.status, 400, path); assert.equal(result.json.error.code, 'VALIDATION_ERROR');
      }
    });
    await t.test('anonymous, invalid and expired JWTs rejected on all new endpoints', async () => {
      for (const path of [`/api/assets/${asset.id}/qr`, qr.imageUrl, `/api/qr/${qr.token}`]) {
        for (const token of [null, 'bad.token.value', auth.token(f.manager, { exp: 1 })]) {
          const result = await api(path, { token }); assert.equal(result.status, 401); assert.ok(result.json.error.code.startsWith('AUTH_'));
          assert.equal(result.response.headers.get('www-authenticate'), 'Bearer');
        }
      }
    });
    await t.test('pure ADMIN with stale ALL grant is denied; inactive internal user is rejected', async () => {
      const admin = await f.actor('admin', ['asset.read'], 'ADMIN');
      for (const path of [`/api/assets/${asset.id}/qr`, qr.imageUrl, `/api/qr/${qr.token}`])
        assert.equal((await api(path, { token: auth.token(admin) })).status, 403);
      const inactive = await f.actor('inactive', ['asset.read']);
      await f.db.user.update({ where: { id: inactive.id }, data: { isActive: false } });
      assert.equal((await api(qr.imageUrl, { token: auth.token(inactive) })).status, 401);
    });
    const oldCustodian = await f.actor('old', ['asset.read', 'asset.handover.receive', 'asset.transfer.receive'], 'NPT', 'SELF');
    const newCustodian = await f.actor('new', ['asset.read', 'asset.transfer.receive'], 'NPT', 'SELF');
    await t.test('outside scope and missing resources return indistinguishable not-found responses', async () => {
      const token = auth.token(oldCustodian);
      const missing = await api(`/api/qr/${randomUUID()}`, { token });
      const hidden = await api(`/api/qr/${qr.token}`, { token });
      assert.equal(hidden.status, 404); assert.deepEqual(hidden.json, missing.json);
      // NPT now lacks the independently required label permission. Resolve
      // still exercises scoped 404; dedicated authorization tests cover both
      // metadata/image scope failures for callers who hold both permissions.
      assert.equal((await api(`/api/assets/${asset.id}/qr`, { token })).status, 403);
      assert.equal((await api(qr.imageUrl, { token })).status, 403);
    });
    await t.test('creating without asset.read does not disclose QR metadata; QR still persisted', async () => {
      const creator = await f.actor('create-only', ['asset.create']);
      const result = await api('/api/assets', { method: 'POST', token: auth.token(creator), body: {
        modelId: f.model.id.toString(), assetCode: `${f.marker}-createonly`, assetName: 'Create only',
      } });
      assert.equal(result.status, 201); assert.equal(result.json.data.qr, undefined);
      assert.equal(await f.db.assetQrCode.count({ where: { assetId: BigInt(result.json.data.id) } }), 1);
      assert.equal((await api(`/api/assets/${result.json.data.id}/qr`, { token: auth.token(creator) })).status, 403);
    });
    await t.test('POST rejects client QR fields and duplicate asset code; QR failure rolls back over HTTP', async () => {
      const body = { modelId: f.model.id.toString(), assetCode: asset.assetCode, assetName: 'Duplicate' };
      assert.equal((await api('/api/assets', { method: 'POST', body: { ...body, token: qr.token } })).status, 400);
      assert.equal((await api('/api/assets', { method: 'POST', body })).status, 409);
      await f.db.$executeRawUnsafe(`CREATE FUNCTION public.qr_http_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'private SQL detail'; END $$`);
      await f.db.$executeRawUnsafe('CREATE TRIGGER qr_http_fail BEFORE INSERT ON public.asset_qr_codes FOR EACH ROW EXECUTE FUNCTION public.qr_http_fail()');
      try {
        const result = await api('/api/assets', { method: 'POST', body: { ...body, assetCode: `${f.marker}-rollback` } });
        assert.equal(result.status, 500); assert.ok(!JSON.stringify(result.json).includes('private SQL'));
        assert.equal(await f.db.asset.count({ where: { assetCode: `${f.marker}-rollback` } }), 0);
      } finally {
        await f.db.$executeRawUnsafe('DROP TRIGGER qr_http_fail ON public.asset_qr_codes');
        await f.db.$executeRawUnsafe('DROP FUNCTION public.qr_http_fail()');
      }
    });
    await t.test('FR-02 allocation and handover preserve UUID and give custodian SELF access', async () => {
      for (const p of ['asset.allocation.create', 'asset.handover.deliver', 'asset.handover.read', 'asset.allocation.read', 'asset.handover.create']) await grant(f.db, f.manager, p);
      const result = await api('/api/allocations', { method: 'POST', body: { assetId: asset.id, allocationType: 'INDIVIDUAL',
        custodianId: oldCustodian.id.toString(), locationId: f.room.id.toString(), mode: 'SUBMIT',
        handoverBy: f.manager.id.toString(), expectedHandoverAt: '2026-12-16T08:00:00Z' } });
      assert.equal(result.status, 201, JSON.stringify(result.json));
      const received = await api(`/api/handovers/${result.json.data.id}/receipt`, { method: 'POST', token: auth.token(oldCustodian), body: { result: 'RECEIVED', conditionAfter: 'GOOD' } });
      assert.equal(received.status, 200, JSON.stringify(received.json));
      const scan = await api(`/api/qr/${qr.token}`, { token: auth.token(oldCustodian) }); assert.equal(scan.status, 200);
      assert.equal((await api(`/api/assets/${asset.id}/qr`)).json.data.token, qr.token);
    });
    await t.test('FR-03 transfer preserves token; former custodian loses scope immediately after receipt', async () => {
      for (const p of ['asset.transfer.create', 'asset.transfer.read', 'asset.transfer.deliver']) await grant(f.db, f.manager, p);
      const draft = await api('/api/transfers', { method: 'POST', body: { assetId: asset.id, departmentId: null,
        custodianId: newCustodian.id.toString(), locationId: f.room.id.toString(), reason: 'QR transfer verification' } });
      assert.equal(draft.status, 201, JSON.stringify(draft.json));
      const delivered = await api(`/api/transfers/${draft.json.data.id}/deliver`, { method: 'POST', body: {
        handoverBy: oldCustodian.id.toString(), expectedHandoverAt: '2026-12-16T09:00:00Z' } });
      assert.equal(delivered.status, 200, JSON.stringify(delivered.json));
      const received = await api(`/api/transfers/${draft.json.data.id}/receipt`, { method: 'POST', token: auth.token(newCustodian), body: { result: 'RECEIVED', conditionAfter: 'GOOD' } });
      assert.equal(received.status, 200, JSON.stringify(received.json));
      assert.equal((await api(`/api/qr/${qr.token}`, { token: auth.token(oldCustodian) })).status, 404);
      assert.equal((await api(`/api/qr/${qr.token}`, { token: auth.token(newCustodian) })).status, 200);
      assert.equal((await api(`/api/assets/${asset.id}/qr`)).json.data.token, qr.token);
    });
    await t.test('FR-03 location change and recovery preserve UUID', async () => {
      for (const p of ['asset.relocation.create', 'asset.recovery.create', 'asset.recovery.read', 'asset.recovery.deliver', 'asset.recovery.receive']) await grant(f.db, f.manager, p);
      const anotherRoom = await f.db.location.create({ data: { locationCode: `${f.marker}-R2`, locationName: 'Room 2', locationType: 'ROOM' } });
      const moved = await api(`/api/assets/${asset.assetCode}/location-change`, { method: 'POST', body: { locationId: anotherRoom.id.toString(), reason: 'QR location verification' } });
      assert.equal(moved.status, 201, JSON.stringify(moved.json));
      const draft = await api('/api/recoveries', { method: 'POST', body: { assetId: asset.id, departmentId: null,
        locationId: f.warehouse.id.toString(), expectedReceiverId: f.manager.id.toString(), expectedHandoverAt: '2026-12-16T10:00:00Z', reason: 'QR recovery verification' } });
      assert.equal(draft.status, 201, JSON.stringify(draft.json));
      const delivered = await api(`/api/recoveries/${draft.json.data.id}/deliver`, { method: 'POST', body: {
        handoverBy: newCustodian.id.toString(), expectedHandoverAt: '2026-12-16T10:00:00Z' } });
      assert.equal(delivered.status, 200, JSON.stringify(delivered.json));
      const received = await api(`/api/recoveries/${draft.json.data.id}/receipt`, { method: 'POST', body: { result: 'RECEIVED', conditionAfter: 'GOOD' } });
      assert.equal(received.status, 200, JSON.stringify(received.json));
      assert.equal((await api(`/api/assets/${asset.id}/qr`)).json.data.token, qr.token);
      assert.equal((await api(`/api/qr/${qr.token}`, { token: auth.token(newCustodian) })).status, 404);
    });
    await t.test('soft-deleted asset, missing QR and revoked grants produce expected safe errors', async () => {
      const legacy = await f.asset('missing');
      assert.equal((await api(`/api/assets/${legacy.id}/qr`)).json.error.code, 'QR_NOT_FOUND');
      assert.equal(await f.db.assetQrCode.count({ where: { assetId: legacy.id } }), 0);
      const reader = await f.actor('revocable'); const edge = await grant(f.db, reader, 'asset.read');
      assert.equal((await api(`/api/qr/${qr.token}`, { token: auth.token(reader) })).status, 200);
      await f.db.permissionScopeGrant.update({ where: { id: edge.id }, data: { revokedAt: new Date() } });
      assert.equal((await api(`/api/qr/${qr.token}`, { token: auth.token(reader) })).status, 403);
      await f.db.asset.update({ where: { id: BigInt(asset.id) }, data: { deletedAt: new Date() } });
      assert.equal((await api(`/api/qr/${qr.token}`)).json.error.code, 'QR_NOT_FOUND');
      assert.equal((await api(qr.imageUrl)).json.error.code, 'ASSET_NOT_FOUND');
    });
  } finally {
    const exited = app.exitCode === null ? once(app, 'exit') : Promise.resolve(); app.kill(); await exited;
    await auth.close(); await f.close();
  }
});
