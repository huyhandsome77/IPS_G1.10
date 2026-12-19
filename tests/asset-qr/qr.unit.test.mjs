import '../allocation/register.mjs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveBackfillOptions, backfillAssetQr } from '../../scripts/backfill-asset-qr.mjs';
import { loadQrMigrationPlan, inspectQrHistory, QR_MIGRATIONS } from '../../prisma/qr-deployment-safety.mjs';
import { fileURLToPath } from 'node:url';
import { stageQrBaseline } from '../movement/sprint4-baseline.mjs';

const require = createRequire(import.meta.url);
const { NextRequest } = require('next/server');
const { Prisma } = require('@prisma/client');
const { PNG } = require('pngjs');
const QRCode = require('qrcode');
const { AppError, UnauthorizedError } = require('../../src/lib/errors.ts');
const { generateQrToken, qrOrigin, buildQrUrl, generateQrImage } = require('../../src/modules/asset-qr/qr.generator.ts');
const { QrTokenSchema, QrAssetIdSchema, parseQrQuery } = require('../../src/modules/asset-qr/qr.schema.ts');
const { qrFilename } = require('../../src/modules/asset-qr/qr.mapper.ts');
const { mapQrDatabaseError, QrRepository } = require('../../src/modules/asset-qr/qr.repository.ts');
const { QrService } = require('../../src/modules/asset-qr/qr.service.ts');
const { createQrController } = require('../../src/modules/asset-qr/qr.controller.ts');
const { requireAssetReadAuthorization } = require('../../src/modules/assets/asset-write-authorization.ts');
const { requireQrReadAuthorization } = require('../../src/modules/asset-qr/qr.policy.ts');
const { CreateAssetSchema } = require('../../src/modules/assets/asset.schema.ts');
const origin = 'https://assets.example.com';
const token = generateQrToken();
const allow = { authorize: async () => ({ assets: { departmentId: 3n }, transactions: {} }) };
const readAuth = await requireAssetReadAuthorization(10n, {}, allow);
const auth = await requireQrReadAuthorization(10n, {}, allow);

test('QR UUID v4, HTTPS origin, canonical URL and numeric route ID validation', () => {
  for (let i = 0; i < 50; i++) assert.ok(QrTokenSchema.safeParse(generateQrToken()).success);
  assert.equal(buildQrUrl(token, origin), `${origin}/qr/${token}`);
  for (const bad of ['', 'http://assets.example.com', 'https://u:p@assets.example.com', `${origin}/path`, `${origin}?x=1`, `${origin}#x`, ` ${origin}`])
    assert.throws(() => qrOrigin(bad), { code: 'INTERNAL_SERVER_ERROR' });
  for (const bad of ['TS101', '0', '-1', '1.2', '9223372036854775808']) assert.equal(QrAssetIdSchema.safeParse(bad).success, false);
  assert.ok(QrAssetIdSchema.safeParse('9223372036854775807').success);
  for (const bad of ['bad', '00000000-0000-1000-8000-000000000000']) assert.equal(QrTokenSchema.safeParse(bad).success, false);
});

test('QR query defaults, exact enums, duplicates, unknown fields and client QR fields rejected', () => {
  assert.deepEqual(parseQrQuery(new URLSearchParams(), true), { format: 'png', download: false });
  assert.deepEqual(parseQrQuery(new URLSearchParams('format=svg&download=true'), true), { format: 'svg', download: true });
  for (const query of ['format=jpg', 'download=1', 'format=png&format=svg', 'size=99999', 'url=https://evil.invalid', 'token=x', '__proto__=x'])
    assert.throws(() => parseQrQuery(new URLSearchParams(query), true), { code: 'VALIDATION_ERROR' });
  assert.throws(() => parseQrQuery(new URLSearchParams('format=png')), { code: 'VALIDATION_ERROR' });
  for (const field of ['token', 'qrId', 'assetId', 'qr']) assert.equal(CreateAssetSchema.safeParse({
    modelId: '1', assetCode: 'QR101', assetName: 'Laptop', [field]: token,
  }).success, false);
});

test('PNG is 512px and encodes the official URL with Q correction and four module quiet zone', async () => {
  const image = PNG.sync.read(Buffer.from(await generateQrImage(token, 'png', origin)));
  assert.equal(image.width, 512); assert.equal(image.height, 512);
  const matrix = QRCode.create(buildQrUrl(token, origin), { errorCorrectionLevel: 'Q' }).modules;
  const span = matrix.size + 8;
  for (let row = -4; row < matrix.size + 4; row++) for (let col = -4; col < matrix.size + 4; col++) {
    const x = Math.floor((col + 4.5) * 512 / span), y = Math.floor((row + 4.5) * 512 / span);
    const black = row >= 0 && col >= 0 && row < matrix.size && col < matrix.size && matrix.get(row, col);
    const offset = (y * 512 + x) * 4;
    assert.equal(image.data[offset], black ? 0 : 255); assert.equal(image.data[offset + 3], 255);
  }
  const svg = await generateQrImage(token, 'svg', origin);
  assert.match(svg, /<svg[^>]*width="512"[^>]*height="512"/);
  assert.match(svg, /#ffffff/i); assert.match(svg, /#000000/i);
});

test('Generator failures are sanitized; filenames reject CRLF, quotes and unsafe characters', async () => {
  const original = QRCode.toBuffer;
  QRCode.toBuffer = async () => { throw new Error('sensitive detail'); };
  try { await assert.rejects(generateQrImage(token, 'png', origin), error => error.code === 'INTERNAL_SERVER_ERROR' && !error.message.includes('sensitive')); }
  finally { QRCode.toBuffer = original; }
  assert.equal(qrFilename('TS"\r\nX/ệ', 'svg'), 'TS___X__-qr.svg');
});

test('Database error mapping distinguishes asset_id, token and transaction conflicts', () => {
  const failure = (code, target) => new Prisma.PrismaClientKnownRequestError('hidden', { code, clientVersion: '6.19.3', meta: { target } });
  assert.equal(mapQrDatabaseError(failure('P2002', ['asset_id'])).code, 'QR_ASSET_CONFLICT');
  assert.equal(mapQrDatabaseError(failure('P2002', ['token'])).code, 'QR_TOKEN_CONFLICT');
  assert.equal(mapQrDatabaseError(failure('P2034')).statusCode, 409);
  const raw = code => new Prisma.PrismaClientKnownRequestError('hidden', { code: 'P2010', clientVersion: '6.19.3', meta: { code } });
  assert.equal(mapQrDatabaseError(raw('PQR01')).code, 'QR_TOKEN_CONFLICT');
  assert.equal(mapQrDatabaseError(raw('40P01')).statusCode, 409);
  assert.equal(mapQrDatabaseError(raw('08006')).statusCode, 503);
  const unknown = failure('P2002', ['asset_code']); assert.equal(mapQrDatabaseError(unknown), unknown);
});

test('Repository requires branded authorization and filters scope + soft deletion in both lookups', async () => {
  const queries = [];
  const repository = new QrRepository({ asset: { findFirst: async q => { queries.push(q); return null; } },
    assetQrCode: { findFirst: async q => { queries.push(q); return null; } } });
  await assert.rejects(repository.findByToken(token, { assets: {} }), { code: 'AUTHORIZATION_NOT_CONFIGURED' });
  await repository.findByToken(token, readAuth); await repository.findByAssetId(101n, auth);
  assert.deepEqual(queries[0].where.AND, [{ departmentId: 3n }, { deletedAt: null, qrCode: { is: { token } } }]);
  assert.deepEqual(queries[1].where.asset.is.AND, [{ deletedAt: null }, { AND: [{ departmentId: 3n }, { departmentId: 3n }] }]);
});

test('Service uses existing scoped asset lookup, never creates missing QR and resolves minimal identifiers', async () => {
  const repository = { findByAssetId: async () => null, findByToken: async () => ({ id: 101n, assetCode: 'TS101' }) };
  const service = new QrService(repository, { getAssetById: async () => ({ assetCode: 'TS101' }) });
  await assert.rejects(service.metadata('101', auth), { code: 'QR_NOT_FOUND' });
  await assert.rejects(service.metadata('TS101', auth), { code: 'VALIDATION_ERROR' });
  assert.deepEqual(await service.resolve(token, readAuth), { assetId: '101', assetCode: 'TS101' });
  repository.findByToken = async () => null;
  await assert.rejects(service.resolve(token, readAuth), { code: 'QR_NOT_FOUND' });
});

test('Controller authentication, authorization, error envelope, private headers and binary image disposition', async () => {
  const request = query => new NextRequest(`http://untrusted.invalid/api/assets/101/qr/image${query}`);
  const context = { params: Promise.resolve({ id: '101' }) };
  const service = { image: async () => ({ assetCode: 'TS101', body: '<svg/>' }) };
  const controller = createQrController(service, allow, {}, async () => 10n);
  const response = await controller.image(request('?format=svg&download=true'), context);
  assert.equal(response.status, 200); assert.equal(await response.text(), '<svg/>');
  assert.equal(response.headers.get('content-type'), 'image/svg+xml');
  assert.match(response.headers.get('content-disposition'), /^attachment; filename="TS101-qr.svg"$/);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(response.headers.get('vary'), 'Authorization'); assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  const badQuery = await controller.image(request('?size=99999'), context);
  assert.equal(badQuery.status, 400); assert.equal((await badQuery.json()).error.code, 'VALIDATION_ERROR');
  const denied = createQrController(service, { authorize: async () => { throw new AppError('Denied', 403, 'FORBIDDEN'); } }, {}, async () => 10n);
  assert.equal((await denied.image(request(''), context)).status, 403);
  const anonymous = createQrController(service, allow, {}, async () => { throw new UnauthorizedError(); });
  const missing = await anonymous.image(request(''), context);
  assert.equal(missing.status, 401); assert.equal(missing.headers.get('www-authenticate'), 'Bearer');
  service.image = async () => { throw new Error('postgres://sensitive'); };
  const internal = await controller.image(request(''), context);
  assert.equal(internal.status, 500); assert.ok(!(await internal.text()).includes('sensitive'));
});

test('Backfill defaults to dry-run, requires approved exact target for writes, rejects unsafe arguments', () => {
  const env = { DB_MIGRATION_TARGET: 'development', DB_MIGRATION_ALLOWED_HOST: '127.0.0.1', DB_MIGRATION_ALLOWED_PORT: '54324',
    DB_MIGRATION_ALLOWED_DB_NAME: 'ips_sprint3_test', DB_MIGRATION_ALLOWED_DB_USER: 'qr_admin',
    ASSET_QR_BACKFILL_DATABASE_URL: 'postgresql://qr_admin:local-test@127.0.0.1:54324/ips_sprint3_test' };
  assert.equal(resolveBackfillOptions(env).apply, false);
  assert.throws(() => resolveBackfillOptions(env, ['--apply']), { code: 'BACKFILL_NOT_APPROVED' });
  assert.ok(resolveBackfillOptions({ ...env, ASSET_QR_BACKFILL_APPROVAL: 'approved-backfill', ASSET_QR_BACKFILL_CONFIRM_DB: 'ips_sprint3_test' }, ['--apply']).apply);
  assert.throws(() => resolveBackfillOptions({ ...env, DB_MIGRATION_ALLOWED_HOST: 'other.invalid' }), { code: 'TARGET_MISMATCH' });
  assert.throws(() => resolveBackfillOptions(env, ['--dry-run', '--apply']), { code: 'ARGUMENT_INVALID' });
  assert.throws(() => resolveBackfillOptions({ DATABASE_URL: env.ASSET_QR_BACKFILL_DATABASE_URL }), { code: 'CONFIG_REQUIRED' });
});

test('Migration #9 chain preflight requires completed history and matching checksums', async () => {
  const plan = loadQrMigrationPlan(stageQrBaseline(fileURLToPath(new URL('../../', import.meta.url))));
  const rows = QR_MIGRATIONS.map(migration_name => ({ migration_name, checksum: plan.checksums[migration_name], finished_at: new Date(), rolled_back_at: null }));
  const fixture = history => {
    const responses = [history, [{ columns: 2, rls: 5 }]];
    return { $queryRaw: async () => {
      assert.ok(responses.length, 'Unexpected preflight query');
      return responses.shift();
    } };
  };
  assert.deepEqual(await inspectQrHistory(fixture(rows.slice(0, 8)), plan, false, async () => {}), { pending: [QR_MIGRATIONS[8]] });
  assert.deepEqual(await inspectQrHistory(fixture(rows), plan, true, async () => {}), { pending: [] });
  await assert.rejects(inspectQrHistory({ $queryRaw: async () => rows.slice(0, 8) }, plan, true), { code: 'HISTORY_CONFLICT' });
  await assert.rejects(inspectQrHistory({ $queryRaw: async () => [{ ...rows[0], checksum: 'changed' }, ...rows.slice(1)] }, plan), { code: 'HISTORY_CONFLICT' });
});

test('Backfill dry-run performs no inserts and reports bounded batch errors', async () => {
  const calls = [];
  const db = { $queryRaw: async (sql) => { calls.push(sql.join('?')); return [{ total: 3, alreadyHasQr: 1, missing: 2 }]; } };
  assert.deepEqual(await backfillAssetQr(db), { dryRun: true, total: 3, alreadyHasQr: 1, missing: 2, inserted: 0, errors: 0, missingAfter: 2 });
  assert.ok(calls.every(sql => sql.includes('SELECT')));
  await assert.rejects(backfillAssetQr(db, { batchSize: 0 }), { code: 'BATCH_INVALID' });
});
