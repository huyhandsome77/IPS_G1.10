import '../allocation/register.mjs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { provision } from '../../scripts/security-provision.mjs';
import { collectDatabaseInventory } from '../../scripts/authorization-inventory.mjs';
import { isolatedQrUrls, qrFixture, grant } from './fixture.mjs';
const require = createRequire(import.meta.url);
const { requireQrReadAuthorization } = require('../../src/modules/asset-qr/qr.policy.ts');
const { requireAssetReadAuthorization, requireAssetProfileWriteAuthorization } = require('../../src/modules/assets/asset-write-authorization.ts');
const { AssetRepository } = require('../../src/modules/assets/asset.repository.ts');
const { AssetService } = require('../../src/modules/assets/asset.service.ts');
const { CreateAssetSchema } = require('../../src/modules/assets/asset.schema.ts');
const { QrRepository } = require('../../src/modules/asset-qr/qr.repository.ts');
const { QrService } = require('../../src/modules/asset-qr/qr.service.ts');

test('QR permission provisioning, inventory and creation are isolated, idempotent and non-owner enforced', {
  skip: !process.env.SPRINT5_TEST_DATABASE_URL && 'Requires explicit isolated PostgreSQL configuration',
}, async t => {
  const urls = isolatedQrUrls(); const f = await qrFixture(urls);
  try {
    const actor = await f.actor('qr-provision', ['asset.read', 'asset.create']);
    const qr = new QrService(new QrRepository(f.runtime), new AssetService(new AssetRepository(f.runtime)));
    const plan = { userId: actor.id.toString(), authUserId: actor.authUserId, roleCode: 'NVQLTS', roleName: 'Manager',
      grants: [{ permission: 'asset.qr.read', scope: 'LOCATION', locationId: f.room.id.toString() }] };
    const grantRows = () => f.db.$queryRaw`SELECT p.permission_code AS permission, g.scope_type AS scope, g.department_id, g.location_id,
      g.is_active, g.revoked_at, g.expires_at FROM permission_scope_grants g JOIN user_roles ur ON ur.id=g.user_role_id
      JOIN role_permissions rp ON rp.id=g.role_permission_id JOIN permissions p ON p.id=rp.permission_id WHERE ur.user_id=${actor.id} ORDER BY g.id`;
    const before = await grantRows();
    await t.test('declaration is not an actual grant; provisioning one LOCATION grant is idempotent and preserves all old rows', async () => {
      await assert.rejects(requireQrReadAuthorization(actor.id, f.runtime), { code: 'FORBIDDEN' });
      const inventoryBefore = await collectDatabaseInventory(urls.admin);
      const apply = () => f.db.$transaction(async tx => {
        await tx.$queryRaw`SELECT id FROM public.users WHERE id=${actor.id} FOR UPDATE`;
        await provision(tx, structuredClone(plan));
      });
      await apply(); const once = await grantRows(); await apply(); const twice = await grantRows();
      assert.deepEqual(twice, once);
      assert.deepEqual(twice.filter(r => r.permission !== 'asset.qr.read'), before);
      assert.deepEqual(twice.filter(r => r.permission === 'asset.qr.read').map(r => ({ permission: r.permission, scope: r.scope, locationId: r.location_id })),
        [{ permission: 'asset.qr.read', scope: 'LOCATION', locationId: f.room.id }]);
      assert.equal(await f.db.permission.count({ where: { permissionCode: 'asset.qr.read' } }), 1);
      const inventoryAfter = await collectDatabaseInventory(urls.admin);
      assert.equal(inventoryBefore.contractVersion, '1.3.0'); assert.equal(inventoryAfter.contractVersion, '1.3.0');
    });
    await t.test('runtime intersection, revocation and permission scope targets are evaluated on every request', async () => {
      const asset = await f.asset('authorized', { locationId: f.room.id });
      await f.db.assetQrCode.create({ data: { assetId: asset.id, token: '00000000-0000-4000-8000-000000000002' } });
      process.env.ASSET_QR_BASE_URL = 'https://assets.example.com';
      assert.equal((await qr.metadata(asset.id.toString(), await requireQrReadAuthorization(actor.id, f.runtime))).assetId, asset.id.toString());
      const edge = (await grantRows()).find(r => r.permission === 'asset.qr.read'); assert.equal(edge.scope, 'LOCATION');
      const grants = await f.db.permissionScopeGrant.findMany({ where: { userRole: { userId: actor.id }, rolePermission: { permission: { permissionCode: 'asset.qr.read' } } } });
      await f.db.permissionScopeGrant.update({ where: { id: grants[0].id }, data: { revokedAt: new Date() } });
      await assert.rejects(requireQrReadAuthorization(actor.id, f.runtime), { code: 'FORBIDDEN' });
      assert.equal((await qr.resolve('00000000-0000-4000-8000-000000000002', await requireAssetReadAuthorization(actor.id, f.runtime))).assetId, asset.id.toString());
    });
    await t.test('create succeeds without label rights or when label scope misses, even with no image origin configured', async () => {
      delete process.env.ASSET_QR_BASE_URL;
      const service = new AssetService(new AssetRepository(f.runtime));
      const noQr = await f.actor('no-qr', ['asset.create', 'asset.read']);
      const create = async (user, tag, qrAuth) => service.createAsset(CreateAssetSchema.parse({ modelId: f.model.id.toString(), assetCode: `${f.marker}-${tag}`, assetName: tag }), user.id,
        await requireAssetProfileWriteAuthorization(user.id, 'asset.create', f.runtime), qrAuth);
      const a = await create(noQr, 'no-origin-no-qr'); assert.equal(a.qr, undefined);
      await grant(f.db, noQr, 'asset.qr.read', 'LOCATION', { locationId: f.room.id });
      const b = await create(noQr, 'no-origin-outscope', await requireQrReadAuthorization(noQr.id, f.runtime));
      assert.equal(b.qr, undefined);
      for (const asset of [a, b]) assert.ok(await f.db.assetQrCode.findUnique({ where: { assetId: BigInt(asset.id) } }));
    });
  } finally { await f.close(); }
});
