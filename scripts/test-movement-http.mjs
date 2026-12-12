import { spawn } from 'node:child_process';
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import http from 'node:http';
import net from 'node:net';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';

const repoRoot = fileURLToPath(new URL('../', import.meta.url));
const nonOwnerMode = process.argv.includes('--nonowner');

function assertIsolatedLocalUrl(rawUrl, label) {
  if (!rawUrl) throw new Error(`Missing required ${label} for isolated Sprint 4 HTTP test.`);
  const parsed = new URL(rawUrl);
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) {
    throw new Error(`${label} must use postgresql protocol.`);
  }
  if (!['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname)) {
    throw new Error(`${label} must target localhost only (never shared Supabase).`);
  }
  if (parsed.pathname !== '/ips_sprint3_test') {
    throw new Error(`${label} must target dedicated /ips_sprint3_test database.`);
  }
  if (process.env.DATABASE_URL) {
    try {
      const appUrl = new URL(process.env.DATABASE_URL);
      const same =
        appUrl.hostname === parsed.hostname &&
        (appUrl.port || '5432') === (parsed.port || '5432') &&
        appUrl.pathname === parsed.pathname;
      if (same) throw new Error(`${label} must never alias application DATABASE_URL.`);
    } catch (e) {
      if (e.message.includes('alias')) throw e;
    }
  }
  return parsed.toString();
}

function getFreePort() {
  return new Promise((resolvePort, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolvePort(port));
    });
  });
}

function createLocalAuthStub() {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'mov-http-test', alg: 'RS256', use: 'sig' };
  const knownUsers = new Map();
  let origin = '';

  const server = http.createServer((req, res) => {
    const url = req.url || '';
    if (req.method === 'GET' && url === '/auth/v1/.well-known/jwks.json') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ keys: [jwk] }));
      return;
    }
    if (req.method === 'GET' && url === '/auth/v1/user') {
      const auth = req.headers.authorization || '';
      const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
      const parts = token.split('.');
      if (parts.length !== 3) {
        res.writeHead(401, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ msg: 'Invalid token' }));
        return;
      }
      try {
        const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
        const user = knownUsers.get(claims.sub);
        if (!user || user.deleted) {
          res.writeHead(401, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ msg: 'User not found' }));
          return;
        }
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({
          id: claims.sub,
          aud: 'authenticated',
          email: user.email,
          app_metadata: {},
          user_metadata: {},
          created_at: '2026-01-01T00:00:00Z',
        }));
      } catch {
        res.writeHead(401, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ msg: 'Invalid claims' }));
      }
      return;
    }
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ msg: 'Not found' }));
  });

  function signJwt(sub) {
    const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'mov-http-test' })).toString('base64url');
    const claims = {
      sub,
      iss: `${origin}/auth/v1`,
      aud: 'authenticated',
      exp: Math.floor(Date.now() / 1000) + 3600,
    };
    const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
    const content = `${header}.${payload}`;
    const signature = sign('RSA-SHA256', Buffer.from(content), privateKey).toString('base64url');
    return `${content}.${signature}`;
  }

  return {
    registerUser(sub, email) {
      knownUsers.set(sub, { email });
    },
    signJwt,
    async start() {
      const port = await getFreePort();
      await new Promise((res) => server.listen(port, '127.0.0.1', res));
      origin = `http://127.0.0.1:${port}`;
      return origin;
    },
    async close() {
      await new Promise((res) => server.close(res));
    },
  };
}

async function waitForHealth(baseUrl, timeoutMs = 45000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/api/health/db`, { cache: 'no-store' });
      if (res.status === 200) {
        const json = await res.json();
        if (json?.status === 'ok') return;
      }
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Next.js server did not become healthy at ${baseUrl}/api/health/db within ${timeoutMs}ms.`);
}

function assertSecurityHeaders(res, expectAuthChallenge = false) {
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(res.headers.get('pragma'), 'no-cache');
  assert.ok((res.headers.get('vary') || '').toLowerCase().includes('authorization'));
  if (expectAuthChallenge) {
    assert.equal(res.headers.get('www-authenticate'), 'Bearer');
  }
}

async function runTests() {
  const writeOptIn =
    process.env.SPRINT3_ALLOW_DB_WRITES === 'isolated-local-test' ||
    process.env.SECURITY_ALLOW_DB_WRITES === 'true';
  if (!writeOptIn) {
    throw new Error('Explicit write opt-in required.');
  }

  const adminDbUrl = assertIsolatedLocalUrl(
    process.env.AUTHORIZATION_HTTP_ADMIN_DATABASE_URL ||
      process.env.SPRINT3_TEST_DATABASE_URL ||
      process.env.SECURITY_TEST_DATABASE_URL,
    'admin/setup test database URL'
  );
  const runtimeDbUrl = nonOwnerMode
    ? assertIsolatedLocalUrl(
        process.env.AUTHORIZATION_HTTP_RUNTIME_DATABASE_URL,
        'AUTHORIZATION_HTTP_RUNTIME_DATABASE_URL (--nonowner)'
      )
    : adminDbUrl;
  const noPolicyDbUrl =
    nonOwnerMode && process.env.AUTHORIZATION_HTTP_NOPOLICY_DATABASE_URL
      ? assertIsolatedLocalUrl(
          process.env.AUTHORIZATION_HTTP_NOPOLICY_DATABASE_URL,
          'AUTHORIZATION_HTTP_NOPOLICY_DATABASE_URL'
        )
      : null;

  if (!existsSync(resolve(repoRoot, '.next', 'BUILD_ID'))) {
    throw new Error('Missing production Next.js build (.next/BUILD_ID). Run `npm run build` before HTTP tests.');
  }

  const adminDb = new PrismaClient({ datasourceUrl: adminDbUrl, log: [] });
  const authStub = createLocalAuthStub();
  let nextProc;
  const results = [];
  const marker = `MVH-${randomUUID().slice(0, 6)}`;

  async function runCase(name, fn) {
    try {
      await fn();
      results.push({ name, status: 'PASS' });
      console.log(`PASS | ${name}`);
    } catch (error) {
      results.push({ name, status: 'FAIL', error: error?.message ?? String(error) });
      console.error(`FAIL | ${name} -> ${error?.message ?? error}`);
      throw error;
    }
  }

  try {
    const authOrigin = await authStub.start();

    // Seed roles & all 28 enabled runtime permissions (13 Sprint 3 + 15 Sprint 4)
    const roles = {};
    for (const [roleCode, roleName] of [
      ['NVQLTS', 'Nhan vien quan ly tai san'],
      ['ASSET_MANAGER', 'Asset Manager alias'],
      ['NVKT', 'Nhan vien ky thuat'],
      ['NPT', 'Nguoi phu trach'],
      ['NQL', 'Nguoi quan ly'],
      ['ADMIN', 'Quan tri vien'],
    ]) {
      roles[roleCode] = await adminDb.role.upsert({
        where: { roleCode },
        update: { isActive: true },
        create: { roleCode, roleName },
      });
    }

    const fr03Perms = [
      'asset.transfer.read', 'asset.transfer.create', 'asset.transfer.update',
      'asset.transfer.cancel', 'asset.transfer.deliver', 'asset.transfer.receive',
      'asset.recovery.read', 'asset.recovery.create', 'asset.recovery.update',
      'asset.recovery.cancel', 'asset.recovery.deliver', 'asset.recovery.receive',
      'asset.relocation.create', 'asset.movement.history.read', 'asset.movement.reconcile',
    ];
    const basePerms = ['asset.read', 'asset.allocation.read', 'asset.allocation.history.read'];
    const perms = {};
    for (const code of [...basePerms, ...fr03Perms, 'asset.retirement.create']) {
      perms[code] = await adminDb.permission.upsert({
        where: { permissionCode: code },
        update: { isActive: true },
        create: { permissionCode: code, permissionName: code },
      });
    }

    const deptA = await adminDb.department.create({ data: { departmentCode: `${marker}-DA`, departmentName: `${marker} Dept A` } });
    const deptB = await adminDb.department.create({ data: { departmentCode: `${marker}-DB`, departmentName: `${marker} Dept B` } });
    const locWh1 = await adminDb.location.create({ data: { locationCode: `${marker}-WH1`, locationName: 'Warehouse 1', locationType: 'WAREHOUSE', departmentId: null } });
    const locWh2 = await adminDb.location.create({ data: { locationCode: `${marker}-WH2`, locationName: 'Warehouse 2', locationType: 'WAREHOUSE', departmentId: null } });
    const locRoomA1 = await adminDb.location.create({ data: { locationCode: `${marker}-RA1`, locationName: 'Room A1', locationType: 'ROOM', departmentId: deptA.id } });
    const locRoomA2 = await adminDb.location.create({ data: { locationCode: `${marker}-RA2`, locationName: 'Room A2', locationType: 'ROOM', departmentId: deptA.id } });
    const locRoomB1 = await adminDb.location.create({ data: { locationCode: `${marker}-RB1`, locationName: 'Room B1', locationType: 'ROOM', departmentId: deptB.id } });
    const cat = await adminDb.assetCategory.create({ data: { categoryCode: `${marker}-CAT`, categoryName: `${marker} Cat` } });
    const mod = await adminDb.assetModel.create({ data: { categoryId: cat.id, modelCode: `${marker}-MOD`, modelName: `${marker} Model` } });

    async function createUser(tag, departmentId, isActive = true) {
      const sub = randomUUID();
      const email = `${marker}-${tag}@example.invalid`.toLowerCase();
      await adminDb.$executeRaw`INSERT INTO auth.users (id) VALUES (${sub}::uuid) ON CONFLICT (id) DO NOTHING`;
      const user = await adminDb.user.create({
        data: {
          authUserId: sub,
          username: `${marker}-${tag}`.toLowerCase(),
          email,
          fullName: `${marker} ${tag}`,
          departmentId,
          isActive,
        },
      });
      authStub.registerUser(sub, email);
      return { user, sub, token: authStub.signJwt(sub) };
    }

    async function grant(userId, roleCode, permCode, scopeType, { departmentId = null, locationId = null } = {}) {
      const role = roles[roleCode];
      const perm = perms[permCode];
      const ur =
        (await adminDb.userRole.findFirst({ where: { userId, roleId: role.id, revokedAt: null } })) ??
        (await adminDb.userRole.create({ data: { userId, roleId: role.id } }));
      const rp =
        (await adminDb.rolePermission.findFirst({ where: { roleId: role.id, permissionId: perm.id, revokedAt: null } })) ??
        (await adminDb.rolePermission.create({ data: { roleId: role.id, permissionId: perm.id } }));
      const existing = await adminDb.permissionScopeGrant.findFirst({
        where: { userRoleId: ur.id, rolePermissionId: rp.id, scopeType, departmentId, locationId, revokedAt: null },
      });
      if (existing) return existing;
      return adminDb.permissionScopeGrant.create({
        data: { userRoleId: ur.id, rolePermissionId: rp.id, roleId: role.id, scopeType, departmentId, locationId },
      });
    }

    const uMgrAll = await createUser('mgr-all', deptA.id);
    const uDualAdminMgrB = await createUser('dual-admin-b', deptB.id);
    const uMgrDeptAWh1 = await createUser('mgr-da-wh1', deptA.id);
    const uCustA = await createUser('cust-a', deptA.id);
    const uRecvB = await createUser('recv-b', deptB.id);
    const uNvktB = await createUser('nvkt-b', deptB.id);
    const uNqlB = await createUser('nql-b', deptB.id);
    const uAdmin = await createUser('admin', deptA.id);
    const uLockedRecv = await createUser('locked-recv', deptB.id);

    for (const p of [...basePerms, ...fr03Perms]) {
      await grant(uMgrAll.user.id, 'NVQLTS', p, 'ALL');
      await grant(uMgrDeptAWh1.user.id, 'NVQLTS', p, 'DEPARTMENT', { departmentId: deptA.id });
      await grant(uMgrDeptAWh1.user.id, 'NVQLTS', p, 'LOCATION', { locationId: locWh1.id });
    }
    // Dual-role ADMIN (stale ALL) + ASSET_MANAGER (Dept B only): stale ADMIN ALL MUST be stripped!
    for (const p of fr03Perms) {
      await grant(uDualAdminMgrB.user.id, 'ADMIN', p, 'ALL');
      await grant(uDualAdminMgrB.user.id, 'ASSET_MANAGER', p, 'DEPARTMENT', { departmentId: deptB.id });
    }
    // ADMIN only with stale ALL grants (must get 403 on ALL 22 APIs!)
    for (const p of [...basePerms, ...fr03Perms]) {
      await grant(uAdmin.user.id, 'ADMIN', p, 'ALL');
    }
    // NPT (SELF only, no allocation.history.read!)
    for (const u of [uCustA, uRecvB, uLockedRecv]) {
      for (const p of ['asset.read', 'asset.transfer.read', 'asset.transfer.receive', 'asset.recovery.read', 'asset.movement.history.read']) {
        await grant(u.user.id, 'NPT', p, 'SELF');
      }
    }
    // NVKT & NQL (Dept B only, NO recovery.receive!)
    for (const u of [uNvktB, uNqlB]) {
      for (const p of ['asset.read', 'asset.transfer.read', 'asset.transfer.receive', 'asset.recovery.read', 'asset.movement.history.read']) {
        await grant(u.user.id, u === uNvktB ? 'NVKT' : 'NQL', p, 'DEPARTMENT', { departmentId: deptB.id });
      }
    }

    const aGood = await adminDb.asset.create({
      data: {
        assetCode: `${marker}-A1`, assetName: 'Transfer Cam', serialNumber: `SN-${marker}-1`,
        modelId: mod.id, createdBy: uMgrAll.user.id, lifecycleStatus: 'IN_USE', conditionStatus: 'DEGRADED',
        departmentId: deptA.id, locationId: locRoomA1.id, custodianId: uCustA.user.id,
      },
    });
    const aBroken = await adminDb.asset.create({
      data: {
        assetCode: `${marker}-A2`, assetName: 'Broken NVR', serialNumber: `SN-${marker}-2`,
        modelId: mod.id, createdBy: uMgrAll.user.id, lifecycleStatus: 'IN_USE', conditionStatus: 'BROKEN',
        departmentId: deptA.id, locationId: locRoomA1.id, custodianId: uCustA.user.id,
      },
    });
    const aCancel = await adminDb.asset.create({
      data: {
        assetCode: `${marker}-A3`, assetName: 'Cancel Sensor', serialNumber: `SN-${marker}-3`,
        modelId: mod.id, createdBy: uMgrAll.user.id, lifecycleStatus: 'IN_USE', conditionStatus: 'GOOD',
        departmentId: deptA.id, locationId: locRoomA1.id, custodianId: uCustA.user.id,
      },
    });
    const aStock = await adminDb.asset.create({
      data: {
        assetCode: `${marker}-A4`, assetName: 'Warehouse Switch', serialNumber: `SN-${marker}-4`,
        modelId: mod.id, createdBy: uMgrAll.user.id, lifecycleStatus: 'IN_STOCK', conditionStatus: 'GOOD',
        departmentId: null, locationId: locWh1.id, custodianId: null,
      },
    });

    // Seed a COMPLETED ALLOCATION on aGood to test API-14 independent ALLOCATION check
    const allocTime = new Date('2026-12-01T00:00:00Z');
    await adminDb.assetTransaction.create({
      data: {
        transactionCode: `PB-${randomUUID()}`, transactionType: 'ALLOCATION', status: 'COMPLETED', allocationType: 'DEPARTMENT',
        createdBy: uMgrAll.user.id, handoverBy: uMgrAll.user.id, respondedBy: uCustA.user.id, receivedBy: uCustA.user.id, completedBy: uMgrAll.user.id,
        receiptResult: 'RECEIVED', expectedHandoverAt: allocTime, respondedAt: allocTime, receivedAt: allocTime, completedAt: allocTime, createdAt: allocTime,
        items: {
          create: {
            assetId: aGood.id, fromDepartmentId: null, fromLocationId: locWh1.id, fromCustodianId: null,
            toDepartmentId: deptA.id, toLocationId: locRoomA1.id, toCustodianId: uCustA.user.id, conditionAfter: 'DEGRADED',
          },
        },
      },
    });

    // Start Next.js production server against runtimeDbUrl
    const appPort = await getFreePort();
    const baseUrl = `http://127.0.0.1:${appPort}`;
    const nextBin = resolve(repoRoot, 'node_modules', 'next', 'dist', 'bin', 'next');
    const serverLogs = [];
    nextProc = spawn(process.execPath, [nextBin, 'start', '-H', '127.0.0.1', '-p', String(appPort)], {
      cwd: repoRoot,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        DATABASE_URL: runtimeDbUrl,
        DIRECT_URL: runtimeDbUrl,
        SUPABASE_URL: authOrigin,
        SUPABASE_PUBLISHABLE_KEY: 'local-movement-http-test-key',
        NEXT_PUBLIC_SUPABASE_URL: authOrigin,
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'local-movement-http-test-key',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    nextProc.stdout.on('data', (d) => serverLogs.push(d.toString()));
    nextProc.stderr.on('data', (d) => serverLogs.push(d.toString()));
    await waitForHealth(baseUrl);

    const observed = new Map();
    const guardedOperations = new Set();
    const operationKey = (method, path) => `${method} ${new URL(path, baseUrl).pathname
      .replace(/\/api\/(transfers|recoveries)\/[^/]+/, '/api/$1/{id}')
      .replace(/\/api\/movements\/[^/]+\/reconcile/, '/api/movements/{id}/reconcile')
      .replace(/\/api\/assets\/[^/]+\/(location-change|transfer-history|recovery-history|movement-history)$/, '/api/assets/{assetCode}/$1')}`;
    const api = async (method, path, { token, headers = {}, body, rawBody } = {}) => {
      const h = { Accept: 'application/json', ...headers };
      if (token) h.Authorization = `Bearer ${token}`;
      if (body !== undefined || rawBody !== undefined) h['Content-Type'] = 'application/json';
      const res = await fetch(`${baseUrl}${path}`, {
        method,
        headers: h,
        body: rawBody !== undefined ? rawBody : body !== undefined ? JSON.stringify(body) : undefined,
      });
      const json = await res.json().catch(() => null);
      const key = operationKey(method, path);
      const statuses = observed.get(key) ?? new Set();
      statuses.add(res.status);
      observed.set(key, statuses);
      return { status: res.status, headers: res.headers, json };
    };

    if (nonOwnerMode) {
      await runCase('MOV-RLS-01: Non-owner runtime role passes FOR SHARE on RBAC tables and blocks UPDATE/DELETE (42501)', async () => {
        const rt = new PrismaClient({ datasourceUrl: runtimeDbUrl, log: [] });
        try {
          const [roleInfo] = await rt.$queryRaw`
            SELECT current_user::text AS role_name, r.rolsuper AS is_super, r.rolinherit AS inherit, r.rolbypassrls AS bypass
            FROM pg_roles r WHERE r.rolname = current_user`;
          assert.equal(roleInfo.is_super, false);
          assert.equal(roleInfo.inherit, false);
          assert.equal(roleInfo.bypass, false);
          for (const table of ['roles', 'permissions', 'user_roles', 'role_permissions', 'permission_scope_grants']) {
            const rows = await rt.$queryRawUnsafe(`SELECT id FROM public.${table} LIMIT 1 FOR SHARE`);
            assert.equal(rows.length, 1);
            await assert.rejects(
              rt.$executeRawUnsafe(`UPDATE public.${table} SET is_active = is_active WHERE id = $1`, rows[0].id),
              (err) => err.code === 'P2010' && ['42501', '44000'].includes(String(err.meta?.code))
            );
            await assert.rejects(
              rt.$executeRawUnsafe(`DELETE FROM public.${table} WHERE id = $1`, rows[0].id),
              (err) => err.code === 'P2010' && String(err.meta?.code) === '42501'
            );
          }
        } finally {
          await rt.$disconnect();
        }
        if (noPolicyDbUrl) {
          const np = new PrismaClient({ datasourceUrl: noPolicyDbUrl, log: [] });
          try {
            for (const table of ['roles', 'permissions', 'user_roles', 'role_permissions', 'permission_scope_grants']) {
              const rows = await np.$queryRawUnsafe(`SELECT id FROM public.${table} LIMIT 1`);
              assert.equal(rows.length, 0);
            }
          } finally {
            await np.$disconnect();
          }
        }
      });
    }

    await runCase('MOV-HTTP-01: Unauthenticated, x-user-id spoof, and ADMIN (with stale ALL) denied across movement APIs; headers verified', async () => {
      const noAuth = await api('GET', '/api/transfers', { headers: { 'x-user-id': uMgrAll.user.id.toString() } });
      assert.equal(noAuth.status, 401);
      assertSecurityHeaders(noAuth, true);

      // Invoke every operation and assert its guard, including all write routes.
      for (const [m, p] of [
        ['GET', '/api/assets/eligible-for-transfer'],
        ['GET', '/api/assets/eligible-for-recovery'],
        ['GET', '/api/transfers'],
        ['GET', '/api/recoveries'],
        ['GET', '/api/movements/options?operation=TRANSFER&target=departments'],
        ['GET', `/api/assets/${aGood.assetCode}/movement-history`],
        ['POST', '/api/transfers'],
        ['GET', '/api/transfers/1'],
        ['PATCH', '/api/transfers/1'],
        ['POST', '/api/transfers/1/deliver'],
        ['POST', '/api/transfers/1/cancel'],
        ['POST', '/api/transfers/1/receipt'],
        ['POST', '/api/recoveries'],
        ['GET', '/api/recoveries/1'],
        ['PATCH', '/api/recoveries/1'],
        ['POST', '/api/recoveries/1/deliver'],
        ['POST', '/api/recoveries/1/cancel'],
        ['POST', '/api/recoveries/1/receipt'],
        ['POST', `/api/assets/${aGood.assetCode}/location-change`],
        ['GET', `/api/assets/${aGood.assetCode}/transfer-history`],
        ['GET', `/api/assets/${aGood.assetCode}/recovery-history`],
        ['POST', '/api/movements/1/reconcile'],
      ]) {
        guardedOperations.add(operationKey(m, p));
        const res = await api(m, p, { token: uAdmin.token });
        assert.equal(res.status, 403, `ADMIN must be denied on ${m} ${p}`);
        assertSecurityHeaders(res);
        const anonymous = await api(m, p);
        assert.equal(anonymous.status, 401, `Missing Bearer must be denied on ${m} ${p}`);
        assertSecurityHeaders(anonymous, true);
      }

      // Old /api/allocations/options remains fail-closed 403
      const oldOpt = await api('GET', '/api/allocations/options', { token: uMgrAll.token });
      assert.equal(oldOpt.status, 403);

      // Duplicate query param -> 400, oversized body -> 413, malformed JSON -> 400
      const dup = await api('GET', '/api/transfers?page=1&page=2', { token: uMgrAll.token });
      assert.equal(dup.status, 400);
      const badJson = await api('POST', '/api/transfers', { token: uMgrAll.token, rawBody: '{invalid' });
      assert.equal(badJson.status, 400);
      const bigBody = await api('POST', '/api/transfers', { token: uMgrAll.token, rawBody: JSON.stringify({ reason: 'x'.repeat(40000) }) });
      assert.equal(bigBody.status, 413);
    });

    await runCase('MOV-HTTP-02: Dual-role ADMIN(ALL) + ASSET_MANAGER(Dept B) strips stale ADMIN ALL and cannot access Dept A', async () => {
      const res = await api('GET', `/api/assets/eligible-for-transfer?search=${encodeURIComponent(marker)}`, {
        token: uDualAdminMgrB.token,
      });
      assert.equal(res.status, 200);
      assert.equal(res.json.data.some((a) => a.id === aGood.id.toString()), false, 'Dept A asset must not leak via stale ADMIN grant');
    });

    let transferId1;
    let transferId2;
    await runCase('MOV-HTTP-03: API-01, API-02, API-03, API-04, API-15, API-16, API-05 (NOT_RECEIVED), API-21 (reconcile), API-05 (RECEIVED)', async () => {
      // API-01 eligible-for-transfer
      const elig = await api('GET', `/api/assets/eligible-for-transfer?search=${encodeURIComponent(marker)}`, { token: uMgrAll.token });
      assert.equal(elig.status, 200);
      assert.ok(elig.json.data.some((a) => a.id === aGood.id.toString()));
      assert.ok(!elig.json.data.some((a) => a.id === aBroken.id.toString()));

      // API-02 create DRAFT transfer (rejects allocationType, rejects BROKEN)
      const badAlloc = await api('POST', '/api/transfers', {
        token: uMgrAll.token,
        body: { assetId: aGood.id.toString(), allocationType: 'DEPARTMENT', departmentId: deptB.id.toString(), custodianId: uRecvB.user.id.toString(), locationId: locRoomB1.id.toString(), reason: 'Bad' },
      });
      assert.equal(badAlloc.status, 400);

      const badBroken = await api('POST', '/api/transfers', {
        token: uMgrAll.token,
        body: { assetId: aBroken.id.toString(), departmentId: deptB.id.toString(), custodianId: uRecvB.user.id.toString(), locationId: locRoomB1.id.toString(), reason: 'Broken' },
      });
      assert.equal(badBroken.status, 422);
      assert.equal(badBroken.json.error.code, 'ASSET_CONDITION_BLOCKED');

      const created = await api('POST', '/api/transfers', {
        token: uMgrAll.token,
        body: { assetId: aGood.id.toString(), departmentId: deptB.id.toString(), custodianId: uRecvB.user.id.toString(), locationId: locRoomB1.id.toString(), reason: 'Initial transfer' },
      });
      assert.equal(created.status, 201);
      assert.equal(created.json.data.status, 'DRAFT');
      assert.equal(created.json.data.businessState, 'AWAITING_HANDOVER');
      transferId1 = created.json.data.id;

      // API-15 PATCH transfer DRAFT (rejects assetId & non-DRAFT)
      const badPatchAsset = await api('PATCH', `/api/transfers/${transferId1}`, {
        token: uMgrAll.token,
        body: { assetId: aBroken.id.toString(), reason: 'Cannot change asset' },
      });
      assert.equal(badPatchAsset.status, 400);

      const patched = await api('PATCH', `/api/transfers/${transferId1}`, {
        token: uMgrAll.token,
        body: { reason: 'Updated transfer via HTTP' },
      });
      assert.equal(patched.status, 200);
      assert.equal(patched.json.data.reason, 'Updated transfer via HTTP');

      // API-16 deliver DEGRADED without inspection -> 422 INSPECTION_REQUIRED; bad handoverBy -> 403; with inspection -> 200 PENDING
      const noInsp = await api('POST', `/api/transfers/${transferId1}/deliver`, {
        token: uMgrAll.token,
        body: { handoverBy: uCustA.user.id.toString(), expectedHandoverAt: '2026-12-16T08:00:00Z' },
      });
      assert.equal(noInsp.status, 422);
      assert.equal(noInsp.json.error.code, 'INSPECTION_REQUIRED');

      const badDeliverer = await api('POST', `/api/transfers/${transferId1}/deliver`, {
        token: uMgrAll.token,
        body: {
          handoverBy: uNqlB.user.id.toString(),
          expectedHandoverAt: '2026-12-16T08:00:00Z',
          inspection: { result: 'ELIGIBLE_FOR_TRANSFER', note: 'OK' },
        },
      });
      assert.equal(badDeliverer.status, 403);
      assert.equal(badDeliverer.json.error.code, 'AUTHORITY_FORBIDDEN');

      const deliv = await api('POST', `/api/transfers/${transferId1}/deliver`, {
        token: uMgrAll.token,
        body: {
          handoverBy: uCustA.user.id.toString(),
          expectedHandoverAt: '2026-12-16T08:00:00Z',
          inspection: { result: 'ELIGIBLE_FOR_TRANSFER', note: 'HTTP physical check OK' },
        },
      });
      assert.equal(deliv.status, 200);
      assert.equal(deliv.json.data.status, 'PENDING');
      assert.equal(deliv.json.data.inspection.result, 'ELIGIBLE_FOR_TRANSFER');

      // API-15 negative: PATCH on PENDING -> 409 TRANSACTION_NOT_EDITABLE
      const latePatch = await api('PATCH', `/api/transfers/${transferId1}`, {
        token: uMgrAll.token,
        body: { reason: 'Late edit' },
      });
      assert.equal(latePatch.status, 409);
      assert.equal(latePatch.json.error.code, 'TRANSACTION_NOT_EDITABLE');

      // API-21 negative: reconcile before NOT_RECEIVED -> 409 INVALID_TRANSACTION_STATUS
      const earlyReconcile = await api('POST', `/api/movements/${transferId1}/reconcile`, {
        token: uMgrAll.token,
        body: { verifiedAtSource: true, observedCondition: 'DEGRADED', note: 'Too early' },
      });
      assert.equal(earlyReconcile.status, 409);
      assert.equal(earlyReconcile.json.error.code, 'INVALID_TRANSACTION_STATUS');

      // API-03 & API-04 list & detail (FULL for NVQLTS, PERSONAL redacted for uRecvB, 404 out-of-scope for uNqlB, anti-inference ?departmentId=0 for uRecvB)
      const listFull = await api('GET', `/api/transfers?businessState=AWAITING_RECEIPT&assetCode=${encodeURIComponent(aGood.assetCode)}`, { token: uMgrAll.token });
      assert.equal(listFull.status, 200);
      assert.equal(listFull.json.pagination.total, 1);

      const listProbe = await api('GET', `/api/transfers?departmentId=${deptB.id}`, { token: uRecvB.token });
      assert.equal(listProbe.status, 200);
      assert.equal(listProbe.json.pagination.total, 0);

      const detOutScope = await api('GET', `/api/transfers/${transferId1}`, { token: uNqlB.token });
      assert.equal(detOutScope.status, 404);
      assert.equal(detOutScope.json.error.code, 'TRANSFER_NOT_FOUND');

      const detPersonal = await api('GET', `/api/transfers/${transferId1}`, { token: uRecvB.token });
      assert.equal(detPersonal.status, 200);
      assert.equal(detPersonal.json.data.visibility, 'PERSONAL');
      assert.equal(detPersonal.json.data.reason, null);
      assert.equal(detPersonal.json.data.inspection, null);

      // API-05 substitute receipt denied (403); designated uRecvB refuses -> (PENDING, NOT_RECEIVED); repeat -> 409
      const sub = await api('POST', `/api/transfers/${transferId1}/receipt`, {
        token: uMgrAll.token,
        body: { result: 'RECEIVED', conditionAfter: 'DEGRADED' },
      });
      assert.equal(sub.status, 403);
      assert.equal(sub.json.error.code, 'RECEIPT_FORBIDDEN');

      const refuse = await api('POST', `/api/transfers/${transferId1}/receipt`, {
        token: uRecvB.token,
        body: { result: 'NOT_RECEIVED', note: 'Adapter missing' },
      });
      assert.equal(refuse.status, 200);
      assert.equal(refuse.json.data.status, 'PENDING');
      assert.equal(refuse.json.data.businessState, 'AWAITING_RECONCILIATION');

      const repeatReceipt = await api('POST', `/api/transfers/${transferId1}/receipt`, {
        token: uRecvB.token,
        body: { result: 'RECEIVED', conditionAfter: 'DEGRADED' },
      });
      assert.equal(repeatReceipt.status, 409);
      assert.equal(repeatReceipt.json.error.code, 'RECEIPT_ALREADY_CONFIRMED');

      // API-17 cancel refused -> 409 RECONCILIATION_REQUIRED
      const badCancel = await api('POST', `/api/transfers/${transferId1}/cancel`, {
        token: uMgrAll.token,
        body: { reason: 'Try bypass reconcile' },
      });
      assert.equal(badCancel.status, 409);
      assert.equal(badCancel.json.error.code, 'RECONCILIATION_REQUIRED');

      // API-21 reconcile unlocks asset
      const rec = await api('POST', `/api/movements/${transferId1}/reconcile`, {
        token: uMgrAll.token,
        body: { verifiedAtSource: true, observedCondition: 'DEGRADED', note: 'Verified at Room A1' },
      });
      assert.equal(rec.status, 200);
      assert.equal(rec.json.data.status, 'CANCELLED');
      assert.equal(rec.json.data.receiptResult, 'NOT_RECEIVED');
      assert.equal(rec.json.data.reconciliation.note, 'Verified at Room A1');

      // Second transfer completed by NVKT receiver
      const c2 = await api('POST', '/api/transfers', {
        token: uMgrAll.token,
        body: { assetId: aGood.id.toString(), departmentId: deptB.id.toString(), custodianId: uNvktB.user.id.toString(), locationId: locRoomB1.id.toString(), reason: 'Transfer to NVKT' },
      });
      assert.equal(c2.status, 201);
      transferId2 = c2.json.data.id;
      const d2 = await api('POST', `/api/transfers/${transferId2}/deliver`, {
        token: uMgrAll.token,
        body: { handoverBy: uMgrAll.user.id.toString(), expectedHandoverAt: '2026-12-17T08:00:00Z', inspection: { result: 'ELIGIBLE_FOR_TRANSFER', note: 'OK' } },
      });
      assert.equal(d2.status, 200);
      const r2 = await api('POST', `/api/transfers/${transferId2}/receipt`, {
        token: uNvktB.token,
        body: { result: 'RECEIVED', conditionAfter: 'DEGRADED', note: 'Accepted' },
      });
      assert.equal(r2.status, 200);
      assert.equal(r2.json.data.status, 'COMPLETED');
    });

    await runCase('MOV-HTTP-04: API-17 DRAFT normal cancel + PENDING controlled exceptional cancel (RECEIVER_LOCKED)', async () => {
      const cDraft = await api('POST', '/api/transfers', {
        token: uMgrAll.token,
        body: { assetId: aCancel.id.toString(), departmentId: deptB.id.toString(), custodianId: uLockedRecv.user.id.toString(), locationId: locRoomB1.id.toString(), reason: 'Draft cancel test' },
      });
      assert.equal(cDraft.status, 201);
      const norm = await api('POST', `/api/transfers/${cDraft.json.data.id}/cancel`, {
        token: uMgrAll.token,
        body: { reason: 'Cancel draft normally' },
      });
      assert.equal(norm.status, 200);
      assert.equal(norm.json.data.cancellation.cancelType, 'NORMAL');

      const cPend = await api('POST', '/api/transfers', {
        token: uMgrAll.token,
        body: { assetId: aCancel.id.toString(), departmentId: deptB.id.toString(), custodianId: uLockedRecv.user.id.toString(), locationId: locRoomB1.id.toString(), reason: 'Pending exception test' },
      });
      await api('POST', `/api/transfers/${cPend.json.data.id}/deliver`, {
        token: uMgrAll.token,
        body: { handoverBy: uCustA.user.id.toString(), expectedHandoverAt: '2026-12-17T08:00:00Z' },
      });

      // Healthy receiver -> 409 EXCEPTION_CONDITION_NOT_MET
      const rejectEx = await api('POST', `/api/transfers/${cPend.json.data.id}/cancel`, {
        token: uMgrAll.token,
        body: {
          reason: 'Not actually locked',
          exceptionCategory: 'RECEIVER_LOCKED',
          physicalVerification: { verifiedAtSource: true, observedCondition: 'GOOD', note: 'Still at Room A1' },
        },
      });
      assert.equal(rejectEx.status, 409);
      assert.equal(rejectEx.json.error.code, 'EXCEPTION_CONDITION_NOT_MET');

      await adminDb.user.update({ where: { id: uLockedRecv.user.id }, data: { isActive: false } });
      const okEx = await api('POST', `/api/transfers/${cPend.json.data.id}/cancel`, {
        token: uMgrAll.token,
        body: {
          reason: 'Receiver locked in DB',
          exceptionCategory: 'RECEIVER_LOCKED',
          physicalVerification: { verifiedAtSource: true, observedCondition: 'GOOD', note: 'Verified at Room A1' },
        },
      });
      assert.equal(okEx.status, 200);
      assert.equal(okEx.json.data.cancellation.cancelType, 'EXCEPTIONAL');
      assert.equal(okEx.json.data.cancellation.exceptionCategory, 'RECEIVER_LOCKED');
    });

    await runCase('MOV-HTTP-05: API-06, API-07, API-08, API-09, API-18, API-19, API-20, API-10 (BROKEN recovery via LOCATION scope)', async () => {
      // API-06 eligible-for-recovery includes BROKEN
      const elig = await api('GET', `/api/assets/eligible-for-recovery?search=${encodeURIComponent(marker)}`, { token: uMgrDeptAWh1.token });
      assert.equal(elig.status, 200);
      assert.ok(elig.json.data.some((a) => a.id === aBroken.id.toString()));

      // API-07 create DRAFT recovery to WH1 (departmentId=null) via LOCATION scope; also test API-20 DRAFT cancel
      const rTemp = await api('POST', '/api/recoveries', {
        token: uMgrDeptAWh1.token,
        body: {
          assetId: aBroken.id.toString(),
          departmentId: null,
          locationId: locWh1.id.toString(),
          expectedReceiverId: uMgrDeptAWh1.user.id.toString(),
          expectedHandoverAt: '2026-12-17T08:00:00Z',
          reason: 'Temp recovery to cancel',
        },
      });
      assert.equal(rTemp.status, 201);
      const rCancel = await api('POST', `/api/recoveries/${rTemp.json.data.id}/cancel`, {
        token: uMgrDeptAWh1.token,
        body: { reason: 'Cancel recovery draft' },
      });
      assert.equal(rCancel.status, 200);
      assert.equal(rCancel.json.data.status, 'CANCELLED');

      // API-07 negative: ROOM rejected 422 INVALID_WAREHOUSE_LOCATION; non-NVQLTS rejected 403
      const badRoom = await api('POST', '/api/recoveries', {
        token: uMgrDeptAWh1.token,
        body: {
          assetId: aBroken.id.toString(),
          departmentId: deptA.id.toString(),
          locationId: locRoomA2.id.toString(),
          expectedReceiverId: uMgrDeptAWh1.user.id.toString(),
          expectedHandoverAt: '2026-12-17T08:00:00Z',
          reason: 'Room is not warehouse',
        },
      });
      assert.equal(badRoom.status, 422);
      assert.equal(badRoom.json.error.code, 'INVALID_WAREHOUSE_LOCATION');

      const badRec = await api('POST', '/api/recoveries', {
        token: uMgrDeptAWh1.token,
        body: {
          assetId: aBroken.id.toString(),
          departmentId: null,
          locationId: locWh1.id.toString(),
          expectedReceiverId: uNvktB.user.id.toString(),
          expectedHandoverAt: '2026-12-17T08:00:00Z',
          reason: 'NVKT not allowed',
        },
      });
      assert.equal(badRec.status, 403);

      // Full recovery lifecycle: API-07 -> API-18 (neg+pos) -> API-19 (neg+pos) -> API-08 -> API-09 (neg+pos) -> API-10 (neg+NOT_RECEIVED -> API-20 409 -> API-21 reconcile -> new -> RECEIVED)
      const r1 = await api('POST', '/api/recoveries', {
        token: uMgrDeptAWh1.token,
        body: {
          assetId: aBroken.id.toString(),
          departmentId: null,
          locationId: locWh1.id.toString(),
          expectedReceiverId: uMgrDeptAWh1.user.id.toString(),
          expectedHandoverAt: '2026-12-17T08:00:00Z',
          reason: 'Recover broken NVR',
        },
      });
      assert.equal(r1.status, 201);
      const recId = r1.json.data.id;

      const rPatchBad = await api('PATCH', `/api/recoveries/${recId}`, {
        token: uMgrDeptAWh1.token,
        body: { assetId: aGood.id.toString() },
      });
      assert.equal(rPatchBad.status, 400);

      const rPatch = await api('PATCH', `/api/recoveries/${recId}`, {
        token: uMgrDeptAWh1.token,
        body: { reason: 'Recover broken NVR updated' },
      });
      assert.equal(rPatch.status, 200);

      const rDelivBad = await api('POST', `/api/recoveries/${recId}/deliver`, {
        token: uMgrDeptAWh1.token,
        body: { handoverBy: uNqlB.user.id.toString(), expectedHandoverAt: '2026-12-17T09:00:00Z' },
      });
      assert.equal(rDelivBad.status, 403);

      const rDeliv = await api('POST', `/api/recoveries/${recId}/deliver`, {
        token: uMgrDeptAWh1.token,
        body: { handoverBy: uCustA.user.id.toString(), expectedHandoverAt: '2026-12-17T09:00:00Z' },
      });
      assert.equal(rDeliv.status, 200);
      assert.equal(rDeliv.json.data.status, 'PENDING');

      const rPatchLate = await api('PATCH', `/api/recoveries/${recId}`, {
        token: uMgrDeptAWh1.token,
        body: { reason: 'Late patch' },
      });
      assert.equal(rPatchLate.status, 409);

      const rList = await api('GET', `/api/recoveries?assetCode=${encodeURIComponent(aBroken.assetCode)}`, { token: uMgrDeptAWh1.token });
      assert.equal(rList.status, 200);
      assert.ok(rList.json.pagination.total >= 1);

      // API-09 negative: out-of-scope & wrong-type ID return 404 RECOVERY_NOT_FOUND
      const rDetOut = await api('GET', `/api/recoveries/${recId}`, { token: uNqlB.token });
      assert.equal(rDetOut.status, 404);
      assert.equal(rDetOut.json.error.code, 'RECOVERY_NOT_FOUND');

      const rDet = await api('GET', `/api/recoveries/${recId}`, { token: uCustA.token });
      assert.equal(rDet.status, 200);
      assert.equal(rDet.json.data.visibility, 'PERSONAL');
      assert.equal(rDet.json.data.reason, null);

      // API-10 negative: non-NVQLTS (NVKT) -> 403; substitute NVQLTS (uMgrAll) -> 403 RECEIPT_FORBIDDEN
      const rRecvNvkt = await api('POST', `/api/recoveries/${recId}/receipt`, {
        token: uNvktB.token,
        body: { result: 'RECEIVED', conditionAfter: 'BROKEN' },
      });
      assert.equal(rRecvNvkt.status, 403);
      const rRecvSub = await api('POST', `/api/recoveries/${recId}/receipt`, {
        token: uMgrAll.token,
        body: { result: 'RECEIVED', conditionAfter: 'BROKEN' },
      });
      assert.equal(rRecvSub.status, 403);
      assert.equal(rRecvSub.json.error.code, 'RECEIPT_FORBIDDEN');

      // API-10 NOT_RECEIVED -> API-20 cancel rejected 409 RECONCILIATION_REQUIRED -> API-21 reconcile unlocks
      const rRefuse = await api('POST', `/api/recoveries/${recId}/receipt`, {
        token: uMgrDeptAWh1.token,
        body: { result: 'NOT_RECEIVED', note: 'Missing chassis' },
      });
      assert.equal(rRefuse.status, 200);
      assert.equal(rRefuse.json.data.businessState, 'AWAITING_RECONCILIATION');

      const rBadCancel = await api('POST', `/api/recoveries/${recId}/cancel`, {
        token: uMgrDeptAWh1.token,
        body: { reason: 'Try cancel refused recovery' },
      });
      assert.equal(rBadCancel.status, 409);
      assert.equal(rBadCancel.json.error.code, 'RECONCILIATION_REQUIRED');

      const rRecon = await api('POST', `/api/movements/${recId}/reconcile`, {
        token: uMgrDeptAWh1.token,
        body: { verifiedAtSource: true, observedCondition: 'BROKEN', note: 'Verified broken NVR at Room A1' },
      });
      assert.equal(rRecon.status, 200);
      assert.equal(rRecon.json.data.status, 'CANCELLED');

      // Second recovery completes cleanly (RECEIVED -> IN_STOCK)
      const r2 = await api('POST', '/api/recoveries', {
        token: uMgrDeptAWh1.token,
        body: {
          assetId: aBroken.id.toString(),
          departmentId: null,
          locationId: locWh1.id.toString(),
          expectedReceiverId: uMgrDeptAWh1.user.id.toString(),
          expectedHandoverAt: '2026-12-18T08:00:00Z',
          reason: 'Recover broken NVR after reconcile',
        },
      });
      assert.equal(r2.status, 201);
      await api('POST', `/api/recoveries/${r2.json.data.id}/deliver`, {
        token: uMgrDeptAWh1.token,
        body: { handoverBy: uCustA.user.id.toString(), expectedHandoverAt: '2026-12-18T09:00:00Z' },
      });
      const rRecv = await api('POST', `/api/recoveries/${r2.json.data.id}/receipt`, {
        token: uMgrDeptAWh1.token,
        body: { result: 'RECEIVED', conditionAfter: 'BROKEN', note: 'Stored in WH1' },
      });
      assert.equal(rRecv.status, 200);
      assert.equal(rRecv.json.data.status, 'COMPLETED');
    });

    await runCase('MOV-HTTP-06: API-11 Location change (IN_USE & IN_STOCK), API-12/13/14 Histories, API-22 Scoped Options', async () => {
      // API-11 IN_USE same-dept relocation + negatives (409 LOCATION_UNCHANGED, 422 cross-dept, 403 NPT)
      const loc1 = await api('POST', `/api/assets/${encodeURIComponent(aCancel.assetCode)}/location-change`, {
        token: uMgrAll.token,
        body: { locationId: locRoomA2.id.toString(), reason: 'Move to Room A2' },
      });
      assert.equal(loc1.status, 201);
      assert.equal(loc1.json.data.transactionType, 'LOCATION_CHANGE');

      const locSame = await api('POST', `/api/assets/${encodeURIComponent(aCancel.assetCode)}/location-change`, {
        token: uMgrAll.token,
        body: { locationId: locRoomA2.id.toString(), reason: 'Same location' },
      });
      assert.equal(locSame.status, 409);
      assert.equal(locSame.json.error.code, 'LOCATION_UNCHANGED');

      const locCrossDept = await api('POST', `/api/assets/${encodeURIComponent(aCancel.assetCode)}/location-change`, {
        token: uMgrAll.token,
        body: { locationId: locRoomB1.id.toString(), reason: 'Cross department' },
      });
      assert.equal(locCrossDept.status, 422);
      assert.equal(locCrossDept.json.error.code, 'INVALID_MOVEMENT_TARGET');

      const locNpt = await api('POST', `/api/assets/${encodeURIComponent(aCancel.assetCode)}/location-change`, {
        token: uCustA.token,
        body: { locationId: locRoomA1.id.toString(), reason: 'NPT denied' },
      });
      assert.equal(locNpt.status, 403);

      // API-11 IN_STOCK warehouse relocation
      const loc2 = await api('POST', `/api/assets/${encodeURIComponent(aStock.assetCode)}/location-change`, {
        token: uMgrAll.token,
        body: { locationId: locWh2.id.toString(), reason: 'Move between warehouses' },
      });
      assert.equal(loc2.status, 201);

      // API-12 transfer-history (pos + 404 out-of-scope)
      const th = await api('GET', `/api/assets/${encodeURIComponent(aGood.assetCode)}/transfer-history`, { token: uMgrAll.token });
      assert.equal(th.status, 200);
      assert.equal(th.json.data.namesAreCurrent, true);
      assert.equal(th.json.pagination.total, 2);
      const thOut = await api('GET', `/api/assets/${encodeURIComponent(aCancel.assetCode)}/transfer-history`, { token: uNqlB.token });
      assert.equal(thOut.status, 404);

      // API-13 recovery-history (pos + 404 out-of-scope)
      const rh = await api('GET', `/api/assets/${encodeURIComponent(aBroken.assetCode)}/recovery-history`, { token: uMgrDeptAWh1.token });
      assert.equal(rh.status, 200);
      assert.ok(rh.json.pagination.total >= 2);
      const rhOut = await api('GET', `/api/assets/${encodeURIComponent(aBroken.assetCode)}/recovery-history`, { token: uNqlB.token });
      assert.equal(rhOut.status, 404);

      // API-14 unified movement-history: uCustA lacks asset.allocation.history.read -> 403 on ?transactionType=ALLOCATION, omits ALLOCATION otherwise; RETIREMENT -> 400!
      const hRetire = await api('GET', `/api/assets/${encodeURIComponent(aGood.assetCode)}/movement-history?transactionType=RETIREMENT`, { token: uMgrAll.token });
      assert.equal(hRetire.status, 400);
      const hAllocDeny = await api('GET', `/api/assets/${encodeURIComponent(aGood.assetCode)}/movement-history?transactionType=ALLOCATION`, { token: uCustA.token });
      assert.equal(hAllocDeny.status, 403);
      const hCust = await api('GET', `/api/assets/${encodeURIComponent(aGood.assetCode)}/movement-history`, { token: uCustA.token });
      assert.equal(hCust.status, 200);
      assert.equal(hCust.json.data.history.every((h) => h.transactionType !== 'ALLOCATION' && h.events.length === 0), true);

      const hMgr = await api('GET', `/api/assets/${encodeURIComponent(aGood.assetCode)}/movement-history`, { token: uMgrAll.token });
      assert.equal(hMgr.status, 200);
      const seenTypes = new Set(hMgr.json.data.history.map((h) => h.transactionType));
      assert.ok(seenTypes.has('ALLOCATION'));
      assert.ok(seenTypes.has('TRANSFER'));

      // API-22 Scoped options (all 5 targets: warehouses, locations, departments, receivers, deliverers) + negatives (403 NPT, 400 bad target) — ZERO PII
      const optWh = await api('GET', '/api/movements/options?operation=RECOVERY&target=warehouses', { token: uMgrDeptAWh1.token });
      assert.equal(optWh.status, 200);
      assert.ok(optWh.json.data.some((w) => w.id === locWh1.id.toString()));
      assert.ok(!optWh.json.data.some((w) => w.id === locWh2.id.toString()));

      const optLoc = await api('GET', '/api/movements/options?operation=LOCATION_CHANGE&target=locations', { token: uMgrDeptAWh1.token });
      assert.equal(optLoc.status, 200);
      assert.ok(!optLoc.json.data.some((l) => l.id === locRoomB1.id.toString()));

      const optDept = await api('GET', '/api/movements/options?operation=TRANSFER&target=departments', { token: uMgrDeptAWh1.token });
      assert.equal(optDept.status, 200);
      assert.ok(optDept.json.data.some((d) => d.id === deptA.id.toString()));
      assert.ok(!optDept.json.data.some((d) => d.id === deptB.id.toString()));

      const optRecv = await api('GET', '/api/movements/options?operation=RECOVERY&target=receivers', { token: uMgrAll.token });
      assert.equal(optRecv.status, 200);
      assert.ok(!optRecv.json.data.some((u) => u.id === uNvktB.user.id.toString()));
      assert.ok(optRecv.json.data.every((u) => !('email' in u) && !('phone' in u) && !('username' in u) && !('authUserId' in u)));

      const optDeliv = await api('GET', `/api/movements/options?operation=TRANSFER&target=deliverers&assetId=${aCancel.id}`, { token: uMgrAll.token });
      assert.equal(optDeliv.status, 200);
      assert.ok(optDeliv.json.data.some((u) => u.id === uCustA.user.id.toString()));
      assert.ok(!optDeliv.json.data.some((u) => u.id === uDualAdminMgrB.user.id.toString()), 'Dept B manager must not appear as deliverer for Dept A asset');

      const optNpt = await api('GET', '/api/movements/options?operation=TRANSFER&target=departments', { token: uCustA.token });
      assert.equal(optNpt.status, 403);
      const optBadTarget = await api('GET', '/api/movements/options?operation=LOCATION_CHANGE&target=receivers', { token: uMgrAll.token });
      assert.equal(optBadTarget.status, 400);
    });

    assert.equal(guardedOperations.size, 22);
    for (const key of guardedOperations) {
      const statuses = observed.get(key);
      assert.ok([...statuses].some((status) => status >= 200 && status < 300), `Missing successful live call: ${key}`);
      assert.ok(statuses.has(401) && statuses.has(403), `Missing negative live assertions: ${key}`);
    }
    console.log('COVERAGE: 22/22 operations called successfully and asserted with 401 + 403 negatives.');
    console.log(`\nSUMMARY (${nonOwnerMode ? 'MOVEMENT NON-OWNER HTTP + RLS' : 'MOVEMENT HTTP'}): ${results.filter((r) => r.status === 'PASS').length} PASS, ${results.filter((r) => r.status === 'FAIL').length} FAIL`);
  } finally {
    if (nextProc && !nextProc.killed) {
      nextProc.kill('SIGTERM');
    }
    try {
      const assets = await adminDb.asset.findMany({ where: { assetCode: { startsWith: marker } }, select: { id: true } });
      const assetIds = assets.map((a) => a.id);
      const items = assetIds.length
        ? await adminDb.assetTransactionItem.findMany({ where: { assetId: { in: assetIds } }, select: { transactionId: true } })
        : [];
      const txIds = [...new Set(items.map((i) => i.transactionId))];
      if (assetIds.length) await adminDb.assetHistory.deleteMany({ where: { assetId: { in: assetIds } } });
      if (txIds.length) {
        await adminDb.assetTransactionItem.deleteMany({ where: { transactionId: { in: txIds } } });
        await adminDb.assetTransaction.deleteMany({ where: { id: { in: txIds } } });
      }
      if (assetIds.length) await adminDb.asset.deleteMany({ where: { id: { in: assetIds } } });
      const users = await adminDb.user.findMany({ where: { username: { startsWith: marker.toLowerCase() } }, select: { id: true } });
      const userIds = users.map((u) => u.id);
      if (userIds.length) {
        const urs = await adminDb.userRole.findMany({ where: { userId: { in: userIds } }, select: { id: true } });
        const urIds = urs.map((r) => r.id);
        if (urIds.length) await adminDb.permissionScopeGrant.deleteMany({ where: { userRoleId: { in: urIds } } });
        await adminDb.userRole.deleteMany({ where: { userId: { in: userIds } } });
        await adminDb.user.deleteMany({ where: { id: { in: userIds } } });
      }
      await adminDb.assetModel.deleteMany({ where: { modelCode: { startsWith: marker } } });
      await adminDb.assetCategory.deleteMany({ where: { categoryCode: { startsWith: marker } } });
      await adminDb.location.deleteMany({ where: { locationCode: { startsWith: marker } } });
      await adminDb.department.deleteMany({ where: { departmentCode: { startsWith: marker } } });
    } catch {
      // best-effort cleanup on isolated test DB
    }
    await Promise.allSettled([authStub.close(), adminDb.$disconnect()]);
  }
}

runTests().catch((error) => {
  console.error('Movement HTTP test runner failed:', error?.message ?? error);
  process.exitCode = 1;
});
