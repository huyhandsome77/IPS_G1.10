import './register.mjs';
import { createRequire } from 'node:module';
const load = createRequire(import.meta.url);
const { test } = load('node:test');
const assert = load('node:assert/strict');
const { NextRequest } = load('next/server');
const { assetService } = load('../../src/modules/assets/asset.service.ts');
const { createAssetReadController } = load('../../src/modules/assets/asset-read.controller.ts');
const { CreateAssetSchema, UpdateAssetSchema } = load('../../src/modules/assets/asset.schema.ts');
const { mapAssetEntityToDto } = load('../../src/modules/assets/asset.mapper.ts');
const { AssetRepository } = load('../../src/modules/assets/asset.repository.ts');
const { requireAssetProfileWriteAuthorization } = load('../../src/modules/assets/asset-write-authorization.ts');
const { fixture } = load('./fixture.cjs');
const allowAllPolicy = { authorize: async () => ({ assets: {}, transactions: {} }) };
const GET = createAssetReadController(assetService, allowAllPolicy, {}, async () => 10n).collection;

test('legacy GET /assets without query keeps the Sprint 2 array envelope', async () => {
  const original = assetService.getAssetsList;
  assetService.getAssetsList = async () => [{ id: '101', assetCode: 'TS101' }];
  try {
    const response = await GET(new NextRequest('http://localhost/api/assets'));
    assert.equal(response.status, 200); const json = await response.json();
    assert.deepEqual(json.data, [{ id: '101', assetCode: 'TS101' }]); assert.equal(json.success, true);
  } finally { assetService.getAssetsList = original; }
});
test('legacy code lookup still dispatches to Sprint 2 exact lookup', async () => {
  const original = assetService.getAssetByCode;
  assetService.getAssetByCode = async (code) => ({ id: '101', assetCode: code });
  try {
    const response = await GET(new NextRequest('http://localhost/api/assets?assetCode=TS101'));
    assert.equal((await response.json()).data.assetCode, 'TS101');
  } finally { assetService.getAssetByCode = original; }
});
test('existing create/update validation and response DTO remain compatible', () => {
  assert.equal(CreateAssetSchema.safeParse({ modelId: '12', assetCode: 'TS101', assetName: 'Laptop' }).success, true);
  assert.equal(UpdateAssetSchema.safeParse({ assetName: 'Renamed' }).success, true);
  const f = fixture(); const dto = mapAssetEntityToDto(f.state.asset);
  assert.equal(dto.id, '101'); assert.equal(dto.model.category.id, '3'); assert.equal(dto.lifecycleStatus, 'IN_STOCK');
  assert.equal(dto.receivedDate, null); assert.deepEqual(dto.specifications, []);
});
test('Sprint 2 DELETE rechecks assigned state under asset lock before writing', async () => {
  const f = fixture(); f.state.asset.custodianId = 15n;
  const repo = new AssetRepository(f.db);
  const auth = await requireAssetProfileWriteAuthorization(10n, 'asset.delete', f.db, allowAllPolicy);
  await assert.rejects(repo.softDeleteAssetWithHistory(101n, 10n, auth), { code: 'ASSET_IN_USE', statusCode: 400 });
  assert.match(f.calls[1][1], /public\.assets.*FOR UPDATE/);
  assert.ok(!f.calls.some(([n]) => n === 'asset.update'));
});
test('Sprint 2 PATCH rechecks soft delete under lock', async () => {
  const f = fixture(); f.tx.asset.findFirst = async () => null;
  const repo = new AssetRepository(f.db);
  const auth = await requireAssetProfileWriteAuthorization(10n, 'asset.update', f.db, allowAllPolicy);
  await assert.rejects(repo.updateAssetWithSpecificationsAndHistory(101n, { assetName: 'Renamed' }, 10n, undefined, undefined, auth), { code: 'ASSET_NOT_FOUND' });
  assert.ok(!f.calls.some(([n]) => n === 'asset.update'));
});
