import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { grant } from './fixture.mjs';
import { qrHttpFixture } from './http.fixture.mjs';

test('Asset QR authorization HTTP matrix: independent permissions, intersected scopes, creation and resolve', {
  skip: !process.env.SPRINT5_TEST_DATABASE_URL && 'Requires explicit isolated PostgreSQL and production build', timeout: 120000,
}, async t => {
  const f = await qrHttpFixture(); const { api } = f;
  try {
    const created = await api('/api/assets', { method: 'POST', body: { modelId: f.model.id.toString(), assetCode: `${f.marker}-subject`, assetName: 'QR authorization', conditionStatus: 'GOOD' } });
    assert.equal(created.status, 201, JSON.stringify(created.json));
    const asset = created.json.data; const qr = asset.qr; assert.ok(qr);
    const deptB = await f.db.department.create({ data: { departmentCode: `${f.marker}-DB`, departmentName: 'B' } });
    const roomB = await f.db.location.create({ data: { locationCode: `${f.marker}-RB`, locationName: 'B', locationType: 'ROOM', departmentId: deptB.id } });
    const npt = await f.actor('npt', ['asset.read', 'asset.transfer.receive'], 'NPT', 'SELF');
    await f.db.asset.update({ where: { id: BigInt(asset.id) }, data: { departmentId: f.department.id, locationId: f.room.id, custodianId: npt.id, lifecycleStatus: 'IN_USE' } });
    const other = await f.asset('other', { departmentId: deptB.id, locationId: roomB.id });
    await f.db.assetQrCode.create({ data: { assetId: other.id, token: randomUUID() } });
    const readOnly = await f.actor('read-only', ['asset.read']);
    const qrOnly = await f.actor('qr-only', ['asset.qr.read']);
    const labels = async (actor, expected, id = asset.id, token) => {
      for (const suffix of ['qr', 'qr/image?format=png', 'qr/image?format=svg&download=true']) {
        const result = await api(`/api/assets/${id}/${suffix}`, { actor, token });
        assert.equal(result.status, expected, `${suffix}: ${JSON.stringify(result.json)}`);
        assert.equal(result.response.headers.get('cache-control'), 'private, no-store');
        assert.match(result.response.headers.get('vary'), /Authorization/i);
        assert.equal(result.response.headers.get('x-content-type-options'), 'nosniff');
        if (expected !== 200) {
          assert.ok(result.json); assert.equal(result.json.success, false);
          for (const hidden of ['asset.qr.read', 'NVQLTS', 'SELECT ', qr.token]) assert.ok(!JSON.stringify(result.json).includes(hidden));
        } else if (suffix.includes('image')) {
          assert.equal(result.json, null);
          assert.equal(result.response.headers.get('content-type'), suffix.includes('svg') ? 'image/svg+xml' : 'image/png');
          if (suffix.includes('svg')) assert.match(result.buffer.toString(), /<svg/);
          else { assert.equal(result.buffer.readUInt32BE(16), 512); assert.equal(result.buffer.readUInt32BE(20), 512); }
        } else assert.equal(result.json.data.assetId, String(id));
      }
    };
    await t.test('QR-AUTH-01 unauthenticated metadata and image', () => labels(f.manager, 401, asset.id, null));
    await t.test('QR-AUTH-02 asset.read without asset.qr.read', () => labels(readOnly, 403));
    await t.test('QR-AUTH-03 asset.qr.read without asset.read', () => labels(qrOnly, 403));
    await t.test('QR-AUTH-04 both permissions and both scopes, real PNG/SVG', () => labels(f.manager, 200));
    const readerOutside = await f.actor('outside-read', ['asset.read'], 'NVQLTS', 'DEPARTMENT', { departmentId: deptB.id });
    await grant(f.db, readerOutside, 'asset.qr.read', 'DEPARTMENT', { departmentId: f.department.id });
    await t.test('QR-AUTH-05 outside asset.read scope', () => labels(readerOutside, 404));
    const qrOutside = await f.actor('outside-qr', ['asset.read'], 'NVQLTS', 'DEPARTMENT', { departmentId: f.department.id });
    await grant(f.db, qrOutside, 'asset.qr.read', 'DEPARTMENT', { departmentId: deptB.id });
    await t.test('QR-AUTH-06 outside asset.qr.read scope', () => labels(qrOutside, 404));
    const disjoint = await f.actor('disjoint', ['asset.read'], 'NVQLTS', 'DEPARTMENT', { departmentId: deptB.id });
    await grant(f.db, disjoint, 'asset.qr.read', 'LOCATION', { locationId: f.room.id });
    await t.test('QR-AUTH-07 disjoint permission scopes never form OR', async () => { await labels(disjoint, 404); await labels(disjoint, 404, other.id); });
    const technician = await f.actor('nvkt', ['asset.read'], 'NVKT', 'DEPARTMENT', { departmentId: f.department.id });
    await grant(f.db, technician, 'asset.qr.read', 'ALL', {}, 'NVKT');
    await t.test('QR-AUTH-08 NVKT read and stale QR grant cannot access labels', () => labels(technician, 403));
    await t.test('QR-AUTH-09 NPT resolves own asset without label permission', async () => {
      assert.equal((await api(`/api/qr/${qr.token}`, { actor: npt })).status, 200); await labels(npt, 403);
    });
    const nql = await f.actor('nql', ['asset.read'], 'NQL', 'DEPARTMENT', { departmentId: deptB.id });
    await t.test('QR-AUTH-10 NQL resolve outside current scope', async () => {
      const result = await api(`/api/qr/${qr.token}`, { actor: nql }); assert.equal(result.status, 404); assert.equal(result.json.error.code, 'QR_NOT_FOUND');
    });
    const admin = await f.actor('admin', ['asset.read', 'asset.qr.read'], 'ADMIN');
    await t.test('QR-AUTH-11 pure ADMIN stale ALL is denied', async () => { await labels(admin, 403); assert.equal((await api(`/api/qr/${qr.token}`, { actor: admin })).status, 403); });
    const dual = await f.actor('dual', ['asset.read', 'asset.qr.read'], 'NVQLTS', 'DEPARTMENT', { departmentId: f.department.id });
    for (const p of ['asset.read', 'asset.qr.read']) await grant(f.db, dual, p, 'ALL', {}, 'ADMIN');
    await t.test('QR-AUTH-12 ADMIN plus NVQLTS uses only the valid role scope', async () => { await labels(dual, 200); await labels(dual, 404, other.id); });
    const revocable = await f.actor('revocable', ['asset.read']); const edge = await grant(f.db, revocable, 'asset.qr.read');
    await t.test('QR-AUTH-13 revoke QR after login applies on next request; resolve remains allowed', async () => {
      const token = f.auth.token(revocable); await labels(revocable, 200, asset.id, token);
      await f.db.permissionScopeGrant.update({ where: { id: edge.id }, data: { revokedAt: new Date() } });
      await labels(revocable, 403, asset.id, token); assert.equal((await api(`/api/qr/${qr.token}`, { token })).status, 200);
    });
    const receiver = await f.actor('receiver', ['asset.read', 'asset.transfer.receive'], 'NPT', 'SELF');
    await f.db.user.update({ where: { id: receiver.id }, data: { departmentId: deptB.id } });
    const movingReader = await f.actor('move-reader', ['asset.read']);
    await grant(f.db, movingReader, 'asset.qr.read', 'DEPARTMENT', { departmentId: f.department.id });
    await t.test('QR-AUTH-14 actual transfer receipt moves asset outside QR scope without changing UUID', async () => {
      await labels(movingReader, 200);
      for (const p of ['asset.transfer.create', 'asset.transfer.read', 'asset.transfer.deliver']) await grant(f.db, f.manager, p);
      const draft = await api('/api/transfers', { method: 'POST', body: { assetId: asset.id, departmentId: deptB.id.toString(),
        custodianId: receiver.id.toString(), locationId: roomB.id.toString(), reason: 'QR scope transition' } });
      assert.equal(draft.status, 201, JSON.stringify(draft.json));
      const delivered = await api(`/api/transfers/${draft.json.data.id}/deliver`, { method: 'POST', body: { handoverBy: npt.id.toString(), expectedHandoverAt: '2026-12-17T08:00:00Z' } });
      assert.equal(delivered.status, 200, JSON.stringify(delivered.json));
      const received = await api(`/api/transfers/${draft.json.data.id}/receipt`, { method: 'POST', actor: receiver, body: { result: 'RECEIVED', conditionAfter: 'GOOD' } });
      assert.equal(received.status, 200, JSON.stringify(received.json));
      await labels(movingReader, 404);
      assert.equal((await api(`/api/qr/${qr.token}`, { actor: movingReader })).status, 200);
      assert.equal((await f.db.assetQrCode.findUniqueOrThrow({ where: { assetId: BigInt(asset.id) } })).token, qr.token);
    });
    await t.test('QR-AUTH-15 soft-deleted asset is hidden even with both permissions', async () => {
      await f.db.asset.update({ where: { id: other.id }, data: { deletedAt: new Date() } }); await labels(f.manager, 404, other.id);
    });
    let sequence = 0;
    const create = async (actor, expectQr) => {
      const result = await api('/api/assets', { method: 'POST', actor, body: { modelId: f.model.id.toString(), assetCode: `${f.marker}-create-${++sequence}`, assetName: 'Creation authorization' } });
      assert.equal(result.status, 201, JSON.stringify(result.json));
      const stored = await f.db.assetQrCode.findUniqueOrThrow({ where: { assetId: BigInt(result.json.data.id) } });
      if (expectQr) assert.equal(result.json.data.qr.token, stored.token);
      else {
        assert.equal(result.json.data.qr, undefined); assert.ok(!JSON.stringify(result.json).includes(stored.token));
        for (const key of ['token', 'qrUrl', 'imageUrl', 'qrId']) assert.equal(result.json.data[key], undefined);
      }
    };
    await t.test('QR-AUTH-16 create-only commits QR but omits metadata', async () => create(await f.actor('create-only', ['asset.create']), false));
    await t.test('QR-AUTH-17 create plus asset.read without QR permission omits metadata', async () => create(await f.actor('create-read', ['asset.create', 'asset.read']), false));
    await t.test('QR-AUTH-18 creation with both read permissions and matching scopes returns metadata', async () => create(f.manager, true));
    await t.test('QR-AUTH-19 full permissions but QR scope misses new unassigned asset still returns 201 without metadata', async () => {
      const creator = await f.actor('create-scoped', ['asset.create', 'asset.read']);
      await grant(f.db, creator, 'asset.qr.read', 'DEPARTMENT', { departmentId: f.department.id }); await create(creator, false);
    });
    await t.test('QR-AUTH-20 scan works for valid NVQLTS/NVKT/NPT/NQL asset.read without asset.qr.read', async () => {
      const techB = await f.actor('tech-b', ['asset.read'], 'NVKT', 'DEPARTMENT', { departmentId: deptB.id });
      for (const actor of [readOnly, techB, receiver, nql]) assert.equal((await api(`/api/qr/${qr.token}`, { actor })).status, 200);
      assert.equal((await api(`/api/qr/${qr.token}`, { actor: npt })).status, 404);
    });
    await t.test('QR-AUTH-21 disabled user with both permissions gets 401 on direct metadata/image', async () => {
      const disabled = await f.actor('disabled', ['asset.read', 'asset.qr.read']);
      await f.db.user.update({ where: { id: disabled.id }, data: { isActive: false } }); await labels(disabled, 401);
    });
    await t.test('QR-AUTH-22 profile detail/list never returns QR metadata for either privileged or ordinary reader', async () => {
      for (const actor of [f.manager, readOnly]) for (const path of [`/api/assets/${asset.id}`, `/api/assets?assetCode=${asset.assetCode}`]) {
        const result = await api(path, { actor }); assert.equal(result.status, 200); assert.equal(result.json.data.qr, undefined);
        assert.ok(!JSON.stringify(result.json).includes(qr.token));
      }
    });
  } finally { await f.close(); }
});
