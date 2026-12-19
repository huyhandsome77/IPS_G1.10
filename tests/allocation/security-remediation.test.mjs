import './register.mjs';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AuthApiError } from '@supabase/auth-js';
import { validateProvision, provision } from '../../scripts/security-provision.mjs';

const require = createRequire(import.meta.url);
const { NextRequest } = require('next/server');
const { fixture } = require('./fixture.cjs');
const { RbacAllocationPolicy } = require('../../src/modules/asset-allocation/allocation.policy.ts');
const { AllocationService } = require('../../src/modules/asset-allocation/allocation.service.ts');
const { createAllocationController } = require('../../src/modules/asset-allocation/allocation.controller.ts');
const { AssetSearchSchema, CreateAllocationSchema } = require('../../src/modules/asset-allocation/allocation.schema.ts');
const { databaseGrantSource } = require('../../src/lib/security/database-grants.ts');
const { loadEffectivePermissionCatalog, PERMISSIONS } = require('../../src/lib/security/grants.ts');
const { AuthService } = require('../../src/modules/auth/auth.service.ts');
const { createAuthController } = require('../../src/modules/auth/auth.controller.ts');
const { appendVaryHeader, errorResponse, paginatedResponse, successResponse } = require('../../src/lib/api-response.ts');
const { BODY_LIMITS, readBoundedJsonBody } = require('../../src/lib/http-body.ts');
const { createAssetReadController } = require('../../src/modules/assets/asset-read.controller.ts');
const { AssetService } = require('../../src/modules/assets/asset.service.ts');
const { AssetRepository } = require('../../src/modules/assets/asset.repository.ts');
const { requireAssetReadAuthorization, requireAssetProfileWriteAuthorization } = require('../../src/modules/assets/asset-write-authorization.ts');
const { matches } = require('./where.cjs');
const { requireCatalogAuthorization } = require('../../src/lib/security/catalog-authorization.ts');
const { CategoryService } = require('../../src/modules/categories/category.service.ts');
const { ModelService } = require('../../src/modules/models/model.service.ts');
const { GET: docsGET } = require('../../src/app/api/docs/route.ts');

const grant = (permission, scope, departmentId) => ({
  permission,
  scope,
  ...(departmentId !== undefined ? { departmentId } : {}),
});

function makeSecurityFixture(grantsFn) {
  const f = fixture();
  f.state.departments = [
    { id: 3n, parentId: null, isActive: true },
    { id: 4n, parentId: 3n, isActive: true },
    { id: 5n, parentId: 4n, isActive: true },
    { id: 9n, parentId: null, isActive: true },
  ];
  f.state.users = [
    { id: 10n, isActive: true, departmentId: 3n },
    { id: 15n, isActive: true, departmentId: 3n },
    { id: 20n, isActive: true, departmentId: 9n },
    { id: 25n, isActive: false, departmentId: 3n },
  ];
  const source = { load: async (_db, actor, permission) => grantsFn(actor, permission) };
  const policy = new RbacAllocationPolicy(source);
  return { ...f, source, policy, service: new AllocationService(f.db, policy, f.notifications) };
}

// ============================================================================
// SEC-H02: Handover SELF authority fail-closed tests
// ============================================================================

test('REG-H02-01: Unrelated SELF deliverer is denied on unassigned warehouse asset with zero mutations', async () => {
  const f = makeSecurityFixture((actor, permission) => {
    if (actor === 10n) return [grant(permission, 'ALL')];
    if (actor === 15n && permission === 'asset.handover.receive') return [grant(permission, 'SELF')];
    if (actor === 20n && permission === 'asset.handover.deliver') return [grant(permission, 'SELF')];
    return [];
  });
  const submit = CreateAllocationSchema.parse({
    mode: 'SUBMIT', assetId: '101', allocationType: 'INDIVIDUAL',
    custodianId: '15', locationId: '8', handoverBy: '20', expectedHandoverAt: '2026-12-07T02:00:00Z',
  });
  await assert.rejects(f.service.create(10n, submit), { statusCode: 403, code: 'AUTHORITY_FORBIDDEN' });
  assert.ok(!f.calls.some(([name]) => ['header.create', 'header.update', 'item.update', 'asset.update'].includes(name)));
});

test('REG-H02-02: Actor with SELF deliver permission cannot self-designate on unassigned warehouse asset', async () => {
  const f = makeSecurityFixture((actor, permission) => {
    if (actor === 10n) {
      if (permission === 'asset.handover.deliver') return [grant(permission, 'SELF')];
      return [grant(permission, 'ALL')];
    }
    if (actor === 15n && permission === 'asset.handover.receive') return [grant(permission, 'SELF')];
    return [];
  });
  const submit = CreateAllocationSchema.parse({
    mode: 'SUBMIT', assetId: '101', allocationType: 'INDIVIDUAL',
    custodianId: '15', locationId: '8', handoverBy: '10', expectedHandoverAt: '2026-12-07T02:00:00Z',
  });
  await assert.rejects(f.service.create(10n, submit), { statusCode: 403, code: 'AUTHORITY_FORBIDDEN' });
  assert.ok(!f.calls.some(([name]) => name === 'header.create'));
});

test('REG-H02-03: Persisted current custodian with SELF deliver is allowed only on their own asset', async () => {
  const f = makeSecurityFixture((actor, permission) => (
    actor === 20n && permission === 'asset.handover.deliver' ? [grant(permission, 'SELF')] : []
  ));
  f.state.asset.custodianId = 20n;
  const ctx = { assetId: 101n, departmentId: 3n, custodianId: 15n, locationId: 8n };
  await f.policy.validateHandover(f.db, 10n, 20n, ctx);

  f.state.asset.custodianId = 15n;
  await assert.rejects(f.policy.validateHandover(f.db, 10n, 20n, ctx), { statusCode: 403, code: 'AUTHORITY_FORBIDDEN' });
});

test('REG-H02-04: Deliverer with DEPARTMENT / DEPARTMENT_TREE / ALL scope covers source or destination dept, rejects cross-dept', async () => {
  const f = makeSecurityFixture((actor, permission) => {
    if (permission !== 'asset.handover.deliver') return [];
    if (actor === 10n) return [grant(permission, 'DEPARTMENT', 3n)];
    if (actor === 15n) return [grant(permission, 'DEPARTMENT_TREE', 3n)];
    if (actor === 20n) return [grant(permission, 'ALL')];
    return [];
  });
  // Destination department match (3n)
  await f.policy.validateHandover(f.db, 20n, 10n, { assetId: 101n, departmentId: 3n, custodianId: 15n, locationId: 8n });
  // Cross-department outside scope (9n) denied for DEPARTMENT(3) and TREE(3)
  await assert.rejects(
    f.policy.validateHandover(f.db, 20n, 10n, { assetId: 101n, departmentId: 9n, custodianId: 15n, locationId: 8n }),
    { statusCode: 403, code: 'AUTHORITY_FORBIDDEN' },
  );
  // DEPARTMENT_TREE covers active descendant 5n (3 -> 4 -> 5)
  await f.policy.validateHandover(f.db, 20n, 15n, { assetId: 101n, departmentId: 5n, custodianId: 15n, locationId: 8n });
  // Source department match: asset is in dept 3n, destination is dept 9n
  f.state.asset.departmentId = 3n;
  await f.policy.validateHandover(f.db, 20n, 10n, { assetId: 101n, departmentId: 9n, custodianId: 15n, locationId: 8n });
  // ALL covers unassigned warehouse asset to individual (both dept null)
  f.state.asset.departmentId = null;
  await f.policy.validateHandover(f.db, 10n, 20n, { assetId: 101n, departmentId: null, custodianId: 15n, locationId: 8n });
});

test('REG-H02-05: Multiple role grants union cleanly; inactive user, revoked grant, and soft-deleted asset deny without mutations', async () => {
  let revoked = false;
  const f = makeSecurityFixture((actor, permission) => {
    if (permission !== 'asset.handover.deliver') return [];
    if (actor === 10n) return revoked ? [] : [grant(permission, 'SELF'), grant(permission, 'DEPARTMENT', 3n)];
    if (actor === 25n) return [grant(permission, 'ALL')];
    return [];
  });
  const ctx = { assetId: 101n, departmentId: 3n, custodianId: 15n, locationId: 8n };
  // Union of SELF + DEPARTMENT(3) allows dept 3n, still denies dept 9n
  await f.policy.validateHandover(f.db, 15n, 10n, ctx);
  await assert.rejects(f.policy.validateHandover(f.db, 15n, 10n, { ...ctx, departmentId: 9n }), { code: 'AUTHORITY_FORBIDDEN' });
  // Inactive deliverer denied
  await assert.rejects(f.policy.validateHandover(f.db, 15n, 25n, ctx), { code: 'AUTHORITY_FORBIDDEN' });
  // Soft-deleted asset denied
  f.state.asset.deletedAt = new Date();
  await assert.rejects(f.policy.validateHandover(f.db, 15n, 10n, ctx), { code: 'AUTHORITY_FORBIDDEN' });
  f.state.asset.deletedAt = null;
  // Revoked grant denied
  revoked = true;
  await assert.rejects(f.policy.validateHandover(f.db, 15n, 10n, ctx), { code: 'FORBIDDEN' });
});

test('REG-H02-06: Submit handover and draft patch revalidate handover authority inside transaction before mutation', async () => {
  const f = makeSecurityFixture((actor, permission) => {
    if (actor === 10n) return [grant(permission, 'ALL')];
    if (actor === 15n && permission === 'asset.handover.receive') return [grant(permission, 'SELF')];
    if (actor === 20n && permission === 'asset.handover.deliver') return [grant(permission, 'SELF')];
    return [];
  });
  f.state.header.status = 'DRAFT';
  f.state.users[2].role = 'ADMIN'; // ADMIN label must never bypass handover SELF authority
  const snapshot = { ...f.state.asset, transactionItems: [] };
  f.state.asset.transactionItems = [{
    ...f.state.item,
    transaction: { ...f.state.header, items: [{ ...f.state.item, asset: snapshot }] },
  }];
  await assert.rejects(
    f.service.submit(10n, { allocationId: '501', handoverBy: '20', expectedHandoverAt: '2026-12-07T02:00:00Z' }),
    { statusCode: 403, code: 'AUTHORITY_FORBIDDEN' },
  );
  await assert.rejects(
    f.service.patch(10n, 501n, { handoverBy: '20' }),
    { statusCode: 403, code: 'AUTHORITY_FORBIDDEN' },
  );
  assert.ok(!f.calls.some(([name]) => ['header.update', 'item.update', 'asset.update'].includes(name)));
});

// ============================================================================
// SEC-M01: Mode B transaction-scope isolation for allocationStatus & filters
// ============================================================================

test('REG-M01-01: Mode A works with asset.read only while Mode B requires BOTH asset.read and asset.allocation.read', async () => {
  const f = makeSecurityFixture((actor, permission) => (
    actor === 15n && permission === 'asset.read' ? [grant(permission, 'ALL')] : []
  ));
  const reads = createAssetReadController(new AssetService(new AssetRepository(f.db)), f.policy, f.db, async () => 15n);
  const modeARes = await reads.collection(new NextRequest('http://localhost/api/assets'));
  assert.equal(modeARes.status, 200);
  const modeACode = await reads.collection(new NextRequest('http://localhost/api/assets?assetCode=TS101'));
  assert.equal(modeACode.status, 200);
  const modeADetail = await reads.detail(new NextRequest('http://localhost/api/assets/101'), { params: Promise.resolve({ id: '101' }) });
  assert.equal(modeADetail.status, 200);

  await assert.rejects(
    f.service.searchAssets(15n, AssetSearchSchema.parse({ search: 'Laptop' })),
    { statusCode: 403, code: 'FORBIDDEN' },
  );
});

test('REG-M01-02: Mode B hides out-of-scope PENDING transaction in filter/list/count/mapper while create still enforces pending eligibility invariant', async () => {
  const f = fixture();
  f.state.asset.custodianId = null;
  // Simulate an out-of-scope PENDING transaction (createdBy=999n, while scope.transactions={ createdBy: 10n })
  const hiddenPendingTx = { ...f.state.header, id: 888n, createdBy: 999n, status: 'PENDING', receiptResult: null };
  f.state.asset.transactionItems = [{ ...f.state.item, transactionId: 888n, transaction: hiddenPendingTx }];
  f.state.pending = true; // DB actually has an active pending transaction on asset 101

  // Wrap asset.findMany so include.transactionItems.where is evaluated just like PostgreSQL/Prisma
  const baseFindMany = f.db.asset.findMany;
  f.db.asset.findMany = async (q) => {
    const rows = await baseFindMany(q);
    const itemFilter = q.include?.transactionItems?.where;
    if (!itemFilter) return rows;
    return rows.map((row) => ({
      ...row,
      transactionItems: (row.transactionItems ?? []).filter((it) => matches(it, itemFilter)),
    }));
  };

  const svc = new AllocationService(f.db, f.policy, f.notifications);
  // 1. Filter allocationStatus=PENDING_RECEIPT must NOT match the asset with only an out-of-scope pending tx
  const pendingSearch = await svc.searchAssets(10n, AssetSearchSchema.parse({ allocationStatus: 'PENDING_RECEIPT' }));
  assert.equal(pendingSearch.pagination.total, 0);
  assert.deepEqual(pendingSearch.data, []);

  // 2. Unfiltered Mode B search returns the asset, and response mapper hides the out-of-scope PENDING tx
  const visibleSearch = await svc.searchAssets(10n, AssetSearchSchema.parse({ search: 'Laptop' }));
  assert.equal(visibleSearch.pagination.total, 1);
  assert.equal(visibleSearch.data[0].allocationStatus, 'UNALLOCATED');
  assert.equal(visibleSearch.data[0].assignmentStartedAt, null);
  const listCall = f.calls.filter(([name]) => name === 'asset.findMany').at(-1)[1];
  assert.deepEqual(listCall.include.transactionItems.where.transaction.AND[0], {
    AND: [f.scope.transactions, f.scope.transactions],
  });

  // 3. Eligibility invariant MUST NOT ignore the out-of-scope pending transaction when creating a new allocation
  const submit = CreateAllocationSchema.parse({
    mode: 'SUBMIT', assetId: '101', allocationType: 'INDIVIDUAL',
    custodianId: '15', locationId: '8', handoverBy: '10', expectedHandoverAt: '2026-12-07T02:00:00Z',
  });
  await assert.rejects(svc.create(10n, submit), { statusCode: 409, code: 'ASSET_PENDING_TRANSACTION' });
  assert.ok(!f.calls.some(([name]) => ['header.create', 'header.update', 'asset.update'].includes(name)));
});

// ============================================================================
// SEC-M02: /api/auth/me batch query & inactive department handling
// ============================================================================

test('REG-M02-01: databaseGrantSource.loadAll uses single read-only query while load() retains FOR SHARE', async () => {
  let loadSql = '';
  let loadAllSql = '';
  let loadAllParams = null;
  const db = {
    $queryRaw: async (parts, ...values) => {
      const sql = parts.join('?');
      if (sql.includes('ANY(')) {
        loadAllSql = sql;
        loadAllParams = values;
        return [{ roleCode: 'NVQLTS', permission: 'asset.read', scope: 'ALL', departmentId: null }];
      }
      loadSql = sql;
      return [{ roleCode: 'NVQLTS', scope: 'ALL', departmentId: null }];
    },
  };
  await databaseGrantSource.load(db, 15n, 'asset.read');
  const all = await databaseGrantSource.loadAll(db, 15n, ['asset.read', 'asset.create']);
  assert.match(loadSql, /FOR SHARE OF g, ur, rp, r, p, u/);
  assert.ok(!loadAllSql.includes('FOR SHARE'), 'read-only batch query for /me must not hold row locks');
  assert.ok(loadAllSql.includes('statement_timestamp()'));
  assert.deepEqual(loadAllParams, [15n, ['asset.read', 'asset.create']]);
  assert.deepEqual(all, [{ permission: 'asset.read', scope: 'ALL', roleCode: 'NVQLTS' }]);
});

test('REG-M02-02: /api/auth/me uses 1 batch grant query, filters inactive departments without expanding to ALL', async () => {
  let grantQueries = 0;
  let deptQueries = 0;
  let userQueries = 0;
  const db = {
    user: {
      findFirst: async () => {
        userQueries++;
        return { id: 15n, fullName: 'Scoped User', email: 'scoped@example.invalid', departmentId: 3n };
      },
    },
    department: {
      findMany: async () => {
        deptQueries++;
        return [
          { id: 3n, isActive: true },
          { id: 4n, isActive: false },
        ];
      },
    },
  };
  const source = {
    load: async () => { throw new Error('Should use batch loadAll instead of per-permission load'); },
    loadAll: async () => {
      grantQueries++;
      return [
        grant('asset.read', 'DEPARTMENT', 3n),
        grant('asset.read', 'DEPARTMENT', 4n), // inactive dept -> must be excluded
        grant('asset.allocation.read', 'DEPARTMENT', 4n), // only inactive dept -> permission omitted
        grant('asset.handover.receive', 'SELF'),
      ];
    },
  };
  const service = new AuthService(db, async () => 15n, undefined, source);
  const result = await service.me(new NextRequest('http://localhost/api/auth/me', { headers: { authorization: 'Bearer a.b.c' } }));
  assert.equal(grantQueries, 1, 'Expected exactly 1 batch grant query');
  assert.equal(deptQueries, 1, 'Expected exactly 1 batch department status query');
  assert.equal(userQueries, 1, 'Expected exactly 1 user query');
  assert.deepEqual(result.permissions, [
    { permission: 'asset.read', scopes: [{ type: 'DEPARTMENT', departmentId: '3' }] },
    { permission: 'asset.handover.receive', scopes: [{ type: 'SELF', departmentId: null }] },
  ]);
  assert.ok(!JSON.stringify(result.permissions).includes('"ALL"'));
});

test('REG-M02-03: /api/auth/me fails closed on malformed grants, missing department row, or department cycle', async () => {
  const activePerms = PERMISSIONS.filter((p) => p !== 'asset.allocation.cancel');
  // Malformed grant (ALL with departmentId)
  await assert.rejects(
    loadEffectivePermissionCatalog({ department: { findMany: async () => [] } }, {
      load: async () => [],
      loadAll: async () => [{ permission: 'asset.read', scope: 'ALL', departmentId: 3n }],
    }, 15n, activePerms),
    { statusCode: 403, code: 'INVALID_SECURITY_GRANT' },
  );
  // Missing department row (integrity error, not merely inactive)
  await assert.rejects(
    loadEffectivePermissionCatalog({ department: { findMany: async () => [] } }, {
      load: async () => [],
      loadAll: async () => [grant('asset.read', 'DEPARTMENT', 999n)],
    }, 15n, activePerms),
    { statusCode: 403, code: 'INVALID_SECURITY_GRANT' },
  );
  // Department tree cycle
  await assert.rejects(
    loadEffectivePermissionCatalog({
      department: {
        findMany: async (q) => q.where.id
          ? [{ id: 3n, isActive: true }]
          : [{ id: 3n }], // self-cycle child returns root id 3n
      },
    }, {
      load: async () => [],
      loadAll: async () => [grant('asset.read', 'DEPARTMENT_TREE', 3n)],
    }, 15n, activePerms),
    { statusCode: 403, code: 'INVALID_SECURITY_GRANT' },
  );
});

// ============================================================================
// SEC-M03: Security response headers across all protected APIs
// ============================================================================

test('REG-M03-01: Shared response helpers emit no-store, Pragma, safe Vary, and WWW-Authenticate on 401', () => {
  const ok = successResponse({ ok: true });
  assert.equal(ok.headers.get('cache-control'), 'no-store');
  assert.equal(ok.headers.get('pragma'), 'no-cache');
  assert.equal(ok.headers.get('vary'), 'Authorization');
  assert.equal(ok.headers.get('www-authenticate'), null);

  const page = paginatedResponse([{ id: '1' }], { page: 1, limit: 20, total: 1, totalPages: 1 });
  assert.equal(page.headers.get('cache-control'), 'no-store');
  assert.equal(page.headers.get('vary'), 'Authorization');

  const unauth = errorResponse('Auth required', 'AUTH_REQUIRED', null, null, 401);
  assert.equal(unauth.headers.get('cache-control'), 'no-store');
  assert.equal(unauth.headers.get('vary'), 'Authorization');
  assert.equal(unauth.headers.get('www-authenticate'), 'Bearer');

  const forbidden = errorResponse('Denied', 'FORBIDDEN', null, null, 403);
  assert.equal(forbidden.headers.get('www-authenticate'), null);
  assert.equal(forbidden.headers.get('cache-control'), 'no-store');
  assert.equal(forbidden.headers.get('vary'), 'Authorization');

  for (const status of [400, 422, 500]) {
    const err = errorResponse('Err', 'ERR_CODE', null, null, status);
    assert.equal(err.headers.get('cache-control'), 'no-store');
    assert.equal(err.headers.get('pragma'), 'no-cache');
    assert.equal(err.headers.get('vary'), 'Authorization');
    assert.equal(err.headers.get('www-authenticate'), null);
  }

  // appendVaryHeader preserves existing Vary values without duplicating
  const headers = new Headers({ Vary: 'Accept-Encoding, Origin' });
  appendVaryHeader(headers, 'Authorization');
  appendVaryHeader(headers, 'authorization');
  assert.equal(headers.get('vary'), 'Accept-Encoding, Origin, Authorization');
});

test('REG-M03-02: Real protected routes emit security headers on 401 without breaking public /api/docs', async () => {
  const routes = [
    ['assets/route.ts', 'GET'],
    ['assets/route.ts', 'POST'],
    ['assets/[id]/route.ts', 'GET'],
    ['assets/[id]/route.ts', 'PATCH'],
    ['assets/[id]/route.ts', 'DELETE'],
    ['categories/route.ts', 'GET'],
    ['categories/route.ts', 'POST'],
    ['categories/[id]/route.ts', 'GET'],
    ['models/route.ts', 'GET'],
    ['models/route.ts', 'POST'],
    ['models/[id]/route.ts', 'GET'],
    ['allocations/route.ts', 'GET'],
    ['allocations/options/route.ts', 'GET'],
    ['handovers/route.ts', 'GET'],
    ['auth/me/route.ts', 'GET'],
  ];
  for (const [file, method] of routes) {
    const mod = require(`../../src/app/api/${file}`);
    const res = await mod[method](new NextRequest('http://localhost/api/test', { method }), { params: Promise.resolve({ id: '1' }) });
    assert.equal(res.status, 401, `${method} ${file}`);
    assert.equal(res.headers.get('cache-control'), 'no-store', `${method} ${file}`);
    assert.equal(res.headers.get('vary'), 'Authorization', `${method} ${file}`);
    assert.equal(res.headers.get('www-authenticate'), 'Bearer', `${method} ${file}`);
  }
  const docsRes = await docsGET(new NextRequest('http://localhost/api/docs'));
  assert.equal(docsRes.headers.get('vary'), 'Accept');
  assert.equal(docsRes.headers.get('www-authenticate'), null);
});

// ============================================================================
// SEC-M04: Orphan session local revocation & compensation error handling
// ============================================================================

test('REG-M04-01: Login & refresh revoke newly minted local session if internal user mapping/active check fails', async () => {
  const session = { access_token: 'secret.access.jwt', refresh_token: 'secret-refresh-token', expires_in: 3600, expires_at: 2000000000 };
  for (const method of ['login', 'refresh']) {
    const calls = [];
    const client = () => ({
      signInWithPassword: async () => ({ data: { session }, error: null }),
      refreshSession: async () => ({ data: { session }, error: null }),
      admin: { signOut: async (jwt, scope) => { calls.push({ jwt, scope }); return { data: null, error: null }; } },
    });
    const service = new AuthService(
      { user: { findFirst: async () => null } },
      async () => 15n,
      client,
    );
    const controller = createAuthController(service);
    const body = method === 'login' ? { email: 'user@example.invalid', password: 'pw' } : { refreshToken: 'r' };
    const response = await controller[method](new NextRequest(`http://localhost/api/auth/${method}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    }));
    assert.equal(response.status, 401);
    const text = await response.text();
    assert.ok(!text.includes('secret.access.jwt') && !text.includes('secret-refresh-token'));
    assert.deepEqual(calls, [{ jwt: 'secret.access.jwt', scope: 'local' }]);
  }
});

test('REG-M04-02: Failed compensation signOut never masks original auth error and never logs tokens', async () => {
  const session = { access_token: 'secret.access.jwt', refresh_token: 'secret-refresh-token', expires_in: 3600, expires_at: 2000000000 };
  const warnings = [];
  const originalWarn = console.warn;
  console.warn = (...args) => warnings.push(JSON.stringify(args));
  try {
    for (const mode of ['errorObject', 'throw']) {
      const client = () => ({
        signInWithPassword: async () => ({ data: { session }, error: null }),
        admin: {
          signOut: async () => {
            if (mode === 'throw') throw new Error('network down');
            return { data: null, error: new AuthApiError('provider failure', 500, 'unexpected_failure') };
          },
        },
      });
      const service = new AuthService(
        { user: { findFirst: async () => null } },
        async () => 15n,
        client,
      );
      await assert.rejects(
        service.login({ email: 'user@example.invalid', password: 'pw' }),
        { statusCode: 401, code: 'AUTH_REQUIRED' },
      );
    }
  } finally {
    console.warn = originalWarn;
  }
  assert.equal(warnings.length, 2);
  for (const entry of warnings) {
    assert.ok(!entry.includes('secret.access.jwt'));
    assert.ok(!entry.includes('secret-refresh-token'));
  }
});

// ============================================================================
// SEC-M05: Service & Repository fail-closed authorization boundaries
// ============================================================================

test('REG-M05-01: AssetService rejects missing, null, plain {}, forged, wrong-permission, mutated-scope, and cross-actor authorization at runtime', async () => {
  let repoCalls = 0;
  const repo = new Proxy({}, {
    get() { return async () => { repoCalls++; return []; }; },
  });
  const svc = new AssetService(repo);
  const f = fixture();
  const readAuth = await requireAssetReadAuthorization(10n, f.db, { authorize: async () => ({ assets: { custodianId: 10n } }) });
  const createAuth = await requireAssetProfileWriteAuthorization(10n, 'asset.create', f.db, { authorize: async () => ({ assets: {} }) });
  const updateAuth = await requireAssetProfileWriteAuthorization(10n, 'asset.update', f.db, { authorize: async () => ({ assets: { custodianId: 10n } }) });
  const deleteAuth = await requireAssetProfileWriteAuthorization(10n, 'asset.delete', f.db, { authorize: async () => ({ assets: { custodianId: 10n } }) });

  // Scope predicate must be deeply frozen so caller cannot mutate SCOPED into ALL
  assert.throws(() => { readAuth.assets.custodianId = 99n; }, TypeError);
  assert.throws(() => { delete readAuth.assets.custodianId; }, TypeError);
  assert.throws(() => { updateAuth.assets.custodianId = 99n; }, TypeError);

  for (const bad of [undefined, null, {}, { assets: {} }, updateAuth, createAuth]) {
    await assert.rejects(svc.getAssetsList(bad), { statusCode: 403, code: 'AUTHORIZATION_NOT_CONFIGURED' });
    await assert.rejects(svc.getAssetById('101', bad), { statusCode: 403, code: 'AUTHORIZATION_NOT_CONFIGURED' });
    await assert.rejects(svc.getAssetByCode('TS101', bad), { statusCode: 403, code: 'AUTHORIZATION_NOT_CONFIGURED' });
  }
  for (const bad of [undefined, null, {}, { assets: {}, revalidate: async () => ({}) }, readAuth, updateAuth]) {
    await assert.rejects(svc.createAsset({ modelId: '1', assetCode: 'A1', assetName: 'N', specifications: [] }, 10n, bad),
      { statusCode: 403, code: 'AUTHORIZATION_NOT_CONFIGURED' });
    await assert.rejects(svc.deleteAsset('101', 10n, bad),
      { statusCode: 403, code: 'AUTHORIZATION_NOT_CONFIGURED' });
  }
  await assert.rejects(svc.updateAsset('101', { assetName: 'X' }, 10n, readAuth),
    { statusCode: 403, code: 'AUTHORIZATION_NOT_CONFIGURED' });

  // Cross-actor reuse: authorization minted for actor 10n must fail when attributed to actor 20n
  await assert.rejects(svc.createAsset({ modelId: '1', assetCode: 'A1', assetName: 'N', specifications: [] }, 20n, createAuth),
    { statusCode: 403, code: 'AUTHORIZATION_NOT_CONFIGURED' });
  await assert.rejects(svc.updateAsset('101', { assetName: 'X' }, 20n, updateAuth),
    { statusCode: 403, code: 'AUTHORIZATION_NOT_CONFIGURED' });
  await assert.rejects(svc.deleteAsset('101', 20n, deleteAuth),
    { statusCode: 403, code: 'AUTHORIZATION_NOT_CONFIGURED' });
  assert.equal(repoCalls, 0, 'Repository must never be called when authorization context is missing/invalid');
});

test('REG-M05-02: AssetRepository rejects missing, forged, create-for-read, and cross-actor authorization at runtime before DB access', async () => {
  let dbCalls = 0;
  const db = {
    $transaction: async () => { dbCalls++; },
    asset: { findMany: async () => { dbCalls++; return []; }, findFirst: async () => { dbCalls++; return null; } },
  };
  const repo = new AssetRepository(db);
  const f = fixture();
  const createAuth = await requireAssetProfileWriteAuthorization(10n, 'asset.create', f.db, { authorize: async () => ({ assets: {} }) });
  const updateAuth = await requireAssetProfileWriteAuthorization(10n, 'asset.update', f.db, { authorize: async () => ({ assets: {} }) });
  const deleteAuth = await requireAssetProfileWriteAuthorization(10n, 'asset.delete', f.db, { authorize: async () => ({ assets: {} }) });

  for (const bad of [undefined, null, {}, { assets: {} }]) {
    await assert.rejects(repo.findAssetsList(bad), { statusCode: 403, code: 'AUTHORIZATION_NOT_CONFIGURED' });
    await assert.rejects(repo.findAssetById(101n, bad), { statusCode: 403, code: 'AUTHORIZATION_NOT_CONFIGURED' });
    await assert.rejects(repo.findAssetByCode('TS101', bad), { statusCode: 403, code: 'AUTHORIZATION_NOT_CONFIGURED' });
    await assert.rejects(repo.createAssetWithSpecificationsAndHistory({}, 10n, [], bad), { statusCode: 403, code: 'AUTHORIZATION_NOT_CONFIGURED' });
    await assert.rejects(repo.updateAssetWithSpecificationsAndHistory(101n, {}, 10n, undefined, undefined, bad), { statusCode: 403, code: 'AUTHORIZATION_NOT_CONFIGURED' });
    await assert.rejects(repo.softDeleteAssetWithHistory(101n, 10n, bad), { statusCode: 403, code: 'AUTHORIZATION_NOT_CONFIGURED' });
  }
  // asset.create authorization must not be accepted to read existing records by ID
  await assert.rejects(repo.findAssetById(101n, createAuth), { statusCode: 403, code: 'AUTHORIZATION_NOT_CONFIGURED' });
  // Cross-actor mismatch rejected before opening DB transaction
  await assert.rejects(repo.createAssetWithSpecificationsAndHistory({}, 20n, [], createAuth), { statusCode: 403, code: 'AUTHORIZATION_NOT_CONFIGURED' });
  await assert.rejects(repo.updateAssetWithSpecificationsAndHistory(101n, {}, 20n, undefined, undefined, updateAuth), { statusCode: 403, code: 'AUTHORIZATION_NOT_CONFIGURED' });
  await assert.rejects(repo.softDeleteAssetWithHistory(101n, 20n, deleteAuth), { statusCode: 403, code: 'AUTHORIZATION_NOT_CONFIGURED' });
  assert.equal(dbCalls, 0);
});

test('REG-M05-03: CategoryService and ModelService reject missing, forged, or mismatched CatalogAuthorization at runtime', async () => {
  let repoCalls = 0;
  const repo = new Proxy({}, { get() { return async () => { repoCalls++; return []; }; } });
  const catSvc = new CategoryService(repo);
  const modSvc = new ModelService(repo, repo);
  const allPolicy = { authorize: async () => ({ assets: {}, transactions: {} }) };
  const catRead = await requireCatalogAuthorization({}, 10n, 'category.read', allPolicy);
  const modRead = await requireCatalogAuthorization({}, 10n, 'model.read', allPolicy);

  for (const bad of [undefined, null, {}, { actorId: 10n, permission: 'category.read' }, modRead]) {
    await assert.rejects(catSvc.getCategories({}, bad), { statusCode: 403, code: 'AUTHORIZATION_NOT_CONFIGURED' });
    await assert.rejects(catSvc.getCategoryById('1', bad), { statusCode: 403, code: 'AUTHORIZATION_NOT_CONFIGURED' });
  }
  await assert.rejects(catSvc.createCategory({ categoryCode: 'C1', categoryName: 'Cat' }, catRead), { statusCode: 403, code: 'AUTHORIZATION_NOT_CONFIGURED' });
  for (const bad of [undefined, null, {}, { actorId: 10n, permission: 'model.read' }, catRead]) {
    await assert.rejects(modSvc.getModels({}, bad), { statusCode: 403, code: 'AUTHORIZATION_NOT_CONFIGURED' });
    await assert.rejects(modSvc.getModelById('1', bad), { statusCode: 403, code: 'AUTHORIZATION_NOT_CONFIGURED' });
  }
  await assert.rejects(modSvc.createModel({ categoryId: '1', modelName: 'M' }, modRead), { statusCode: 403, code: 'AUTHORIZATION_NOT_CONFIGURED' });
  assert.equal(repoCalls, 0);
});

test('REG-M05-04: Explicit verified ALL scope vs valid SCOPED with empty results work cleanly through AssetReadController', async () => {
  const f = makeSecurityFixture((actor, permission) => (
    actor === 10n ? [grant(permission, 'ALL')] : [grant(permission, 'SELF')]
  ));
  f.state.asset.custodianId = 99n;
  const svc = new AssetService(new AssetRepository(f.db));
  const allController = createAssetReadController(svc, f.policy, f.db, async () => 10n);
  const emptyScopeController = createAssetReadController(svc, f.policy, f.db, async () => 15n);

  const allRes = await allController.collection(new NextRequest('http://localhost/api/assets'));
  assert.equal(allRes.status, 200);
  assert.equal((await allRes.json()).data.length, 1);

  const emptyRes = await emptyScopeController.collection(new NextRequest('http://localhost/api/assets'));
  assert.equal(emptyRes.status, 200);
  assert.deepEqual((await emptyRes.json()).data, []);
});

// ============================================================================
// SEC-L01: UUID normalization in scripts/security-provision.mjs
// ============================================================================

test('REG-L01-01: validateProvision normalizes uppercase/mixed-case UUIDs to lowercase and keeps idempotency', async () => {
  const upper = 'A1B2C3D4-E5F6-4789-ABCD-0123456789EF';
  const lower = upper.toLowerCase();
  const plan = {
    userId: '15',
    authUserId: upper,
    roleCode: 'ASSET_MANAGER',
    roleName: 'Asset manager',
    grants: [{ permission: 'asset.read', scope: 'ALL' }],
  };
  assert.equal(validateProvision(plan), plan);
  assert.equal(plan.authUserId, lower);

  // Idempotent provision when DB already stores lowercase UUID
  const tx = {
    user: { findUnique: async () => ({ id: 15n, isActive: true, authUserId: lower }) },
    role: { upsert: async () => ({ id: 1n, isActive: true }) },
    userRole: { findFirst: async () => ({ id: 2n, isActive: true, revokedAt: null, expiresAt: null }) },
    permission: { upsert: async () => ({ id: 3n, isActive: true }) },
    rolePermission: { findFirst: async () => ({ id: 4n, isActive: true, revokedAt: null, expiresAt: null }) },
    permissionScopeGrant: { findFirst: async () => ({ id: 5n, isActive: true, revokedAt: null, expiresAt: null }) },
  };
  await provision(tx, { ...plan, authUserId: 'A1b2C3d4-E5f6-4789-AbCd-0123456789eF' });

  // Different UUID still fails mapping conflict
  await assert.rejects(
    provision(tx, { ...plan, authUserId: '00000000-0000-4000-8000-000000000099' }),
    /overwritten/,
  );
  // Invalid UUID still fails validation
  assert.throws(() => validateProvision({ ...plan, authUserId: 'not-a-uuid' }));
});

// ============================================================================
// SEC-L02: Swagger UI SRI + CSP + XSS hygiene
// ============================================================================

test('REG-L02-01: /api/docs includes verified SHA-384 SRI, crossorigin, strict CSP and no unsafe-eval', async () => {
  const res = await docsGET(new NextRequest('http://localhost/api/docs'));
  assert.equal(res.status, 200);
  const html = await res.text();
  const csp = res.headers.get('content-security-policy') ?? '';
  assert.ok(csp.includes("script-src 'self' https://unpkg.com"), 'CSP must restrict scripts to self + unpkg');
  assert.ok(!csp.includes('unsafe-eval'), 'CSP must never allow unsafe-eval');
  assert.ok(!csp.match(/script-src[^;]*unsafe-inline/), 'script-src must not allow unsafe-inline');
  assert.ok(csp.includes("object-src 'none'") && csp.includes("frame-ancestors 'none'"));
  assert.equal(res.headers.get('x-frame-options'), 'DENY');
  assert.equal(res.headers.get('referrer-policy'), 'no-referrer');

  assert.ok(html.includes('integrity="sha384-+yyzNgM3K92sROwsXxYCxaiLWxWJ0G+v/9A+qIZ2rgefKgkdcmJI+L601cqPD/Ut" crossorigin="anonymous"'));
  assert.ok(html.includes('integrity="sha384-qn5tagrAjZi8cSmvZ+k3zk4+eDEEUcP9myuR2J6V+/H6rne++v6ChO7EeHAEzqxQ" crossorigin="anonymous"'));
  assert.ok(html.includes('integrity="sha384-SiLF+uYBf9lVQW98s/XUYP14enXJN31bn0zu3BS1WFqr5hvnMF+w132WkE/v0uJw" crossorigin="anonymous"'));

  const uiJs = readFileSync(new URL('../../public/api-docs.js', import.meta.url), 'utf8');
  assert.ok(!uiJs.includes('innerHTML'));
  assert.ok(uiJs.includes('persistAuthorization: false'));
});

// ============================================================================
// SEC-L03: Bounded JSON body reader & error sanitization
// ============================================================================

test('REG-L03-01: readBoundedJsonBody enforces byte limits, malformed/empty JSON, invalid Content-Length, and unsupported media types', async () => {
  const valid = await readBoundedJsonBody(new NextRequest('http://localhost/api/test', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ok: true }),
  }), 1024, { requireObject: true });
  assert.deepEqual(valid, { ok: true });

  // Empty body -> 400 MALFORMED_JSON
  await assert.rejects(
    readBoundedJsonBody(new NextRequest('http://localhost/api/test', { method: 'POST', headers: { 'content-type': 'application/json' } }), 1024),
    { statusCode: 400, code: 'MALFORMED_JSON' },
  );
  // Malformed JSON -> 400 MALFORMED_JSON
  await assert.rejects(
    readBoundedJsonBody(new NextRequest('http://localhost/api/test', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{bad' }), 1024),
    { statusCode: 400, code: 'MALFORMED_JSON' },
  );
  // Invalid Content-Length -> 400 INVALID_CONTENT_LENGTH
  await assert.rejects(
    readBoundedJsonBody(new NextRequest('http://localhost/api/test', {
      method: 'POST', headers: { 'content-type': 'application/json', 'content-length': '-5' }, body: '{}',
    }), 1024),
    { statusCode: 400, code: 'INVALID_CONTENT_LENGTH' },
  );
  // Oversized Content-Length header fast-fails before reading body -> 413 PAYLOAD_TOO_LARGE
  await assert.rejects(
    readBoundedJsonBody(new NextRequest('http://localhost/api/test', {
      method: 'POST', headers: { 'content-type': 'application/json', 'content-length': '2048' }, body: '{}',
    }), 512),
    { statusCode: 413, code: 'PAYLOAD_TOO_LARGE' },
  );
  // Spoofed small Content-Length with oversized actual stream -> 413 PAYLOAD_TOO_LARGE
  await assert.rejects(
    readBoundedJsonBody(new NextRequest('http://localhost/api/test', {
      method: 'POST', headers: { 'content-type': 'application/json', 'content-length': '10' },
      body: JSON.stringify({ pad: 'a'.repeat(2048) }),
    }), 512),
    { statusCode: 413, code: 'PAYLOAD_TOO_LARGE' },
  );
  // Unsupported Content-Type -> 415 UNSUPPORTED_MEDIA_TYPE
  await assert.rejects(
    readBoundedJsonBody(new NextRequest('http://localhost/api/test', {
      method: 'POST', headers: { 'content-type': 'multipart/form-data; boundary=abc' }, body: '{}',
    }), 1024),
    { statusCode: 415, code: 'UNSUPPORTED_MEDIA_TYPE' },
  );
});

test('REG-L03-02: Controllers enforce payload byte limits (413) and reject unsupported media type (415)', async () => {
  const svc = { authorize: async () => {}, create: async () => { throw new Error('must not reach service'); } };
  const ctrl = createAllocationController(svc, async () => 15n);

  const huge = await ctrl.create(new NextRequest('http://localhost/api/allocations', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ reason: 'x'.repeat(BODY_LIMITS.ALLOCATION_JSON_BYTES + 100) }),
  }));
  assert.equal(huge.status, 413);
  assert.equal((await huge.json()).error.code, 'PAYLOAD_TOO_LARGE');

  const wrongType = await ctrl.create(new NextRequest('http://localhost/api/allocations', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'a=1',
  }));
  assert.equal(wrongType.status, 415);
  assert.equal((await wrongType.json()).error.code, 'UNSUPPORTED_MEDIA_TYPE');

  const authCtrl = createAuthController({ login: async () => { throw new Error('must not reach auth service'); } });
  const hugeLogin = await authCtrl.login(new NextRequest('http://localhost/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'a@b.invalid', password: 'x'.repeat(BODY_LIMITS.AUTH_JSON_BYTES + 64) }),
  }));
  assert.equal(hugeLogin.status, 413);
  assert.equal((await hugeLogin.json()).error.code, 'PAYLOAD_TOO_LARGE');
});

test('REG-L03-03: No route handler exposes String(error) in development mode', () => {
  const routeFiles = [
    'src/app/api/assets/route.ts',
    'src/app/api/assets/[id]/route.ts',
    'src/app/api/categories/route.ts',
    'src/app/api/categories/[id]/route.ts',
    'src/app/api/models/route.ts',
    'src/app/api/models/[id]/route.ts',
  ];
  for (const rel of routeFiles) {
    const content = readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');
    assert.ok(!content.includes('String(error)'), `${rel} must not expose raw String(error)`);
  }
});
