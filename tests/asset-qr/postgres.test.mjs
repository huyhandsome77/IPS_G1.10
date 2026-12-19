import '../allocation/register.mjs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { isolatedQrUrls, qrFixture } from './fixture.mjs';
import { backfillAssetQr } from '../../scripts/backfill-asset-qr.mjs';
const require = createRequire(import.meta.url);
const { AssetRepository } = require('../../src/modules/assets/asset.repository.ts');
const { AssetService } = require('../../src/modules/assets/asset.service.ts');
const { requireAssetProfileWriteAuthorization, requireAssetReadAuthorization } = require('../../src/modules/assets/asset-write-authorization.ts');
const { CreateAssetSchema, UpdateAssetSchema } = require('../../src/modules/assets/asset.schema.ts');
const { QrRepository } = require('../../src/modules/asset-qr/qr.repository.ts');
const { QrService } = require('../../src/modules/asset-qr/qr.service.ts');
const { requireQrReadAuthorization } = require('../../src/modules/asset-qr/qr.policy.ts');

test('QR real PostgreSQL transaction, backfill, scope and non-owner security', {
  skip: !process.env.SPRINT5_TEST_DATABASE_URL && 'Requires explicitly configured isolated PostgreSQL',
}, async t => {
  const urls = isolatedQrUrls();
  const f = await qrFixture(urls);
  const service = new AssetService(new AssetRepository(f.runtime));
  const write = await requireAssetProfileWriteAuthorization(f.manager.id, 'asset.create', f.runtime);
  const read = await requireAssetReadAuthorization(f.manager.id, f.runtime);
  const qrRead = await requireQrReadAuthorization(f.manager.id, f.runtime);
  const qr = new QrService(new QrRepository(f.runtime), service);
  process.env.ASSET_QR_BASE_URL = 'https://assets.example.com';
  let created, token;
  try {
    await t.test('non-owner role has no superuser, bypass, ownership or QR UPDATE/DELETE privileges', async () => {
      const [role] = await f.runtime.$queryRaw`SELECT r.rolsuper, r.rolbypassrls, c.relowner = r.oid AS owns, c.relrowsecurity AS rls,
        has_table_privilege(current_user, 'public.asset_qr_codes', 'UPDATE') AS updates,
        has_table_privilege(current_user, 'public.asset_qr_codes', 'DELETE') AS deletes
        FROM pg_roles r CROSS JOIN pg_class c WHERE r.rolname = current_user AND c.oid = 'public.asset_qr_codes'::regclass`;
      assert.deepEqual(role, { rolsuper: false, rolbypassrls: false, owns: false, rls: true, updates: false, deletes: false });
    });
    await t.test('asset + QR + history commit atomically, original fields retained and optional metadata returned', async () => {
      created = await service.createAsset(CreateAssetSchema.parse({ modelId: f.model.id.toString(), assetCode: `${f.marker}-new`, assetName: 'New asset' }), f.manager.id, write, qrRead);
      const record = await f.db.assetQrCode.findUniqueOrThrow({ where: { assetId: BigInt(created.id) } }); token = record.token;
      assert.equal(created.qr.token, token); assert.equal(created.qr.assetId, created.id);
      assert.equal(created.model.id, f.model.id.toString()); assert.equal(created.lifecycleStatus, 'IN_STOCK');
      assert.equal(await f.db.assetHistory.count({ where: { assetId: record.assetId, eventType: 'CREATED' } }), 1);
    });
    await t.test('QR insert failure rolls back asset, specifications and audit', async () => {
      await f.db.$executeRawUnsafe(`CREATE FUNCTION public.qr_test_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test QR failure'; END $$`);
      await f.db.$executeRawUnsafe('CREATE TRIGGER qr_test_fail BEFORE INSERT ON public.asset_qr_codes FOR EACH ROW EXECUTE FUNCTION public.qr_test_fail()');
      try {
        await assert.rejects(service.createAsset(CreateAssetSchema.parse({ modelId: f.model.id.toString(), assetCode: `${f.marker}-rollback`, assetName: 'Rollback' }), f.manager.id, write));
        assert.equal(await f.db.asset.count({ where: { assetCode: `${f.marker}-rollback` } }), 0);
      } finally {
        await f.db.$executeRawUnsafe('DROP TRIGGER qr_test_fail ON public.asset_qr_codes');
        await f.db.$executeRawUnsafe('DROP FUNCTION public.qr_test_fail()');
      }
    });
    await t.test('QR response mapping failure occurs before commit and rolls back creation', async () => {
      const dto = CreateAssetSchema.parse({ modelId: f.model.id.toString(), assetCode: `${f.marker}-mapping-fail`, assetName: 'Mapping rollback' });
      await assert.rejects(new AssetRepository(f.runtime).createAssetWithSpecificationsAndHistory(dto, f.manager.id, [], write, qrRead, 'http://invalid-origin'),
        { code: 'INTERNAL_SERVER_ERROR' });
      assert.equal(await f.db.asset.count({ where: { assetCode: dto.assetCode } }), 0);
    });
    await t.test('asset_id and token uniques, UUID v4 CHECK and foreign key enforced', async () => {
      const other = await f.asset('unique');
      await assert.rejects(f.db.assetQrCode.create({ data: { assetId: BigInt(created.id), token: randomUUID() } }), e => e.code === 'P2002' && e.meta.target.includes('asset_id'));
      await assert.rejects(f.db.assetQrCode.create({ data: { assetId: other.id, token } }), e => e.code === 'P2002' && e.meta.target.includes('token'));
      await assert.rejects(f.db.assetQrCode.create({ data: { assetId: other.id, token: '00000000-0000-1000-8000-000000000000' } }));
      await assert.rejects(f.db.assetQrCode.create({ data: { assetId: 9223372036854775807n, token: randomUUID() } }), { code: 'P2003' });
    });
    await t.test('dry-run does not write; concurrent backfill excludes soft-deleted assets and preserves business rows', async () => {
      await f.asset('legacy1'); await f.asset('legacy2');
      const deleted = await f.asset('deleted', { deletedAt: new Date() });
      const before = await f.db.$queryRaw`SELECT to_jsonb(a) AS row FROM public.assets a ORDER BY id`;
      const histories = await f.db.assetHistory.count();
      const dry = await backfillAssetQr(f.runtime); assert.ok(dry.missing >= 2); assert.equal(dry.inserted, 0);
      const results = await Promise.all([backfillAssetQr(f.runtime, { apply: true, batchSize: 1 }), backfillAssetQr(f.runtime, { apply: true, batchSize: 1 })]);
      assert.ok(results.every(r => r.errors === 0));
      assert.equal((await backfillAssetQr(f.runtime)).missing, 0);
      assert.equal(await f.db.assetQrCode.count({ where: { assetId: deleted.id } }), 0);
      assert.deepEqual(await f.db.$queryRaw`SELECT to_jsonb(a) AS row FROM public.assets a ORDER BY id`, before);
      assert.equal(await f.db.assetHistory.count(), histories);
    });
    await t.test('rerun is idempotent and token collision retries are bounded without masking other errors', async () => {
      const before = await f.db.assetQrCode.findMany({ orderBy: { id: 'asc' } });
      assert.equal((await backfillAssetQr(f.runtime, { apply: true })).inserted, 0);
      assert.deepEqual(await f.db.assetQrCode.findMany({ orderBy: { id: 'asc' } }), before);
      const target = await f.asset('collision'); let attempts = 0;
      const retry = await backfillAssetQr(f.runtime, { apply: true, generateToken: () => ++attempts < 3 ? token : randomUUID() });
      assert.equal(retry.inserted, 1); assert.equal(retry.errors, 0); assert.equal(attempts, 3);
      await f.asset('exhausted'); attempts = 0;
      const failed = await backfillAssetQr(f.runtime, { apply: true, generateToken: () => { attempts++; return token; } });
      assert.equal(failed.errors, 1); assert.equal(attempts, 3);
      await backfillAssetQr(f.runtime, { apply: true });
      assert.ok(await f.db.assetQrCode.findUnique({ where: { assetId: target.id } }));
    });
    await t.test('profile update and repeated PNG/SVG rendering never change UUID', async () => {
      // asset.update is intentionally disabled by the existing runtime contract.
      // Exercise the retained FR-01 service with a test-owned policy, without
      // enabling the HTTP permission or changing the application role contract.
      const update = await requireAssetProfileWriteAuthorization(f.manager.id, 'asset.update', f.runtime,
        { authorize: async () => ({ assets: {}, transactions: {} }) });
      await service.updateAsset(created.id, UpdateAssetSchema.parse({ assetName: 'Renamed' }), f.manager.id, update);
      for (const format of ['png', 'svg', 'png']) assert.ok((await qr.image(created.id, format, qrRead)).body.length > 50);
      assert.equal((await qr.metadata(created.id, qrRead)).token, token);
      assert.equal((await qr.resolve(token, read)).assetId, created.id);
    });
    await t.test('scope changes after asset movement are reflected on the next request', async () => {
      const custodian = await f.actor('custodian', ['asset.read'], 'NPT', 'SELF');
      const self = await requireAssetReadAuthorization(custodian.id, f.runtime);
      await assert.rejects(qr.resolve(token, self), { code: 'QR_NOT_FOUND' });
      await f.db.asset.update({ where: { id: BigInt(created.id) }, data: { custodianId: custodian.id } });
      assert.equal((await qr.resolve(token, self)).assetId, created.id);
      await f.db.asset.update({ where: { id: BigInt(created.id) }, data: { custodianId: null } });
      await assert.rejects(qr.resolve(token, self), { code: 'QR_NOT_FOUND' });
      assert.equal((await qr.metadata(created.id, qrRead)).token, token);
    });
    await t.test('soft-deleted asset and missing QR return scoped not-found errors without lazy writes', async () => {
      const missing = await f.asset('missing-qr');
      await assert.rejects(qr.metadata(missing.id.toString(), qrRead), { code: 'QR_NOT_FOUND' });
      assert.equal(await f.db.assetQrCode.count({ where: { assetId: missing.id } }), 0);
      await f.db.asset.update({ where: { id: BigInt(created.id) }, data: { deletedAt: new Date() } });
      await assert.rejects(qr.resolve(token, read), { code: 'QR_NOT_FOUND' });
      await assert.rejects(qr.metadata(created.id, qrRead), { code: 'ASSET_NOT_FOUND' });
    });
    await t.test('runtime cannot mutate QR links, delete QR or self-grant; no-policy role sees no records', async () => {
      await assert.rejects(f.runtime.assetQrCode.update({ where: { assetId: BigInt(created.id) }, data: { token: randomUUID() } }));
      await assert.rejects(f.runtime.assetQrCode.delete({ where: { assetId: BigInt(created.id) } }));
      await assert.rejects(f.runtime.role.create({ data: { roleCode: `${f.marker}-illegal`, roleName: 'illegal' } }));
      await assert.rejects(f.runtime.role.update({ where: { roleCode: 'NVQLTS' }, data: { roleName: 'illegal' } }));
      const noPolicy = new PrismaClient({ datasourceUrl: urls.noPolicy });
      try { assert.equal(await noPolicy.assetQrCode.count(), 0); } finally { await noPolicy.$disconnect(); }
      // Trigger also protects identifiers from an accidentally overprivileged owner connection.
      await assert.rejects(f.db.assetQrCode.update({ where: { assetId: BigInt(created.id) }, data: { token: randomUUID() } }));
    });
    await t.test('direct runtime INSERT cannot bypass soft-delete rules, helper preserves existing token', async () => {
      const deleted = await f.asset('direct-deleted', { deletedAt: new Date() });
      await assert.rejects(f.runtime.assetQrCode.create({ data: { assetId: deleted.id, token: randomUUID() } }));
      const helper = await f.runtime.$queryRaw`SELECT id FROM public.insert_asset_qr_code(${deleted.id}, ${randomUUID()}::uuid)`;
      assert.equal(helper.length, 0);
      const existing = await f.db.assetQrCode.findFirstOrThrow({ where: { asset: { deletedAt: null } } });
      const collision = await f.runtime.$queryRaw`SELECT id FROM public.insert_asset_qr_code(${existing.assetId}, ${randomUUID()}::uuid)`;
      assert.equal(collision.length, 0);
      assert.equal((await f.db.assetQrCode.findUniqueOrThrow({ where: { assetId: existing.assetId } })).token, existing.token);
    });
    await t.test('soft-delete committed while backfill waits on asset lock prevents QR issue', async () => {
      const target = await f.asset('delete-race');
      let unlock, acquired;
      const locked = new Promise(resolve => { acquired = resolve; });
      const release = new Promise(resolve => { unlock = resolve; });
      const writer = f.db.$transaction(async tx => {
        await tx.$queryRaw`SELECT id FROM public.assets WHERE id=${target.id} FOR UPDATE`;
        acquired(); await release;
        await tx.asset.update({ where: { id: target.id }, data: { deletedAt: new Date() } });
      });
      await locked;
      const pending = f.runtime.$queryRaw`SELECT id FROM public.insert_asset_qr_code(${target.id}, ${randomUUID()}::uuid)`;
      const started = Promise.resolve(pending);
      await new Promise(resolve => setTimeout(resolve, 80));
      unlock(); await writer; assert.equal((await started).length, 0);
      assert.equal(await f.db.assetQrCode.count({ where: { assetId: target.id } }), 0);
    });
    await t.test('legacy assets created beyond the backfill watermark are reported and filled on rerun', async () => {
      await backfillAssetQr(f.runtime, { apply: true });
      await f.asset('before-watermark');
      let createdLate = false;
      const client = {
        $queryRaw: async (...args) => {
          const rows = await f.runtime.$queryRaw(...args);
          if (args[0].join('').includes('MAX(id)') && !createdLate) {
            createdLate = true; await f.asset('after-watermark');
          }
          return rows;
        },
        $transaction: (...args) => f.runtime.$transaction(...args),
      };
      const first = await backfillAssetQr(client, { apply: true });
      assert.equal(first.inserted, 1); assert.equal(first.missingAfter, 1);
      const rerun = await backfillAssetQr(f.runtime, { apply: true });
      assert.equal(rerun.inserted, 1); assert.equal(rerun.missingAfter, 0);
      assert.equal((await backfillAssetQr(f.runtime, { apply: true })).inserted, 0);
    });
  } finally { await f.close(); }
});
