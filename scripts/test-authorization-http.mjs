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
  if (!rawUrl) throw new Error(`Missing required ${label} for isolated HTTP authorization test.`);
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
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'http-auth-test', alg: 'RS256', use: 'sig' };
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
          ...(user.banned ? { banned_until: '2999-01-01T00:00:00Z' } : {}),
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

  function signJwt(sub, overrides = {}) {
    const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'http-auth-test' })).toString('base64url');
    const claims = {
      sub,
      iss: `${origin}/auth/v1`,
      aud: 'authenticated',
      exp: Math.floor(Date.now() / 1000) + 3600,
      ...overrides,
    };
    const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
    const content = `${header}.${payload}`;
    const signature = sign('RSA-SHA256', Buffer.from(content), privateKey).toString('base64url');
    return `${content}.${signature}`;
  }

  return {
    registerUser(sub, email, flags = {}) {
      knownUsers.set(sub, { email, ...flags });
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
      // server not ready yet
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Next.js server did not become healthy at ${baseUrl}/api/health/db within ${timeoutMs}ms.`);
}

async function runTests() {
  const writeOptIn =
    process.env.SPRINT3_ALLOW_DB_WRITES === 'isolated-local-test' ||
    process.env.SECURITY_ALLOW_DB_WRITES === 'true';
  if (!writeOptIn) {
    throw new Error('Explicit write opt-in required (SPRINT3_ALLOW_DB_WRITES=isolated-local-test or SECURITY_ALLOW_DB_WRITES=true).');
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
  const noPolicyDbUrl = nonOwnerMode && process.env.AUTHORIZATION_HTTP_NOPOLICY_DATABASE_URL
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
    const marker = `HT-${randomUUID().slice(0, 6)}`;

    // 1. Seed idempotent fixtures in isolated local PostgreSQL using admin/migrator DB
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

    const enabledPerms = [
      'asset.read', 'asset.create', 'category.read', 'model.read',
      'asset.allocation.read', 'asset.allocation.create', 'asset.allocation.update',
      'asset.allocation.represent', 'asset.handover.read', 'asset.handover.create',
      'asset.handover.deliver', 'asset.handover.receive', 'asset.allocation.history.read',
    ];
    const blockedPerms = ['asset.update', 'asset.delete', 'category.create', 'model.create', 'asset.allocation.cancel'];
    const perms = {};
    for (const code of [...enabledPerms, ...blockedPerms]) {
      perms[code] = await adminDb.permission.upsert({
        where: { permissionCode: code },
        update: { isActive: true },
        create: { permissionCode: code, permissionName: code },
      });
    }

    const deptA = await adminDb.department.create({ data: { departmentCode: `${marker}-DA`, departmentName: `${marker} Dept A` } });
    const deptB = await adminDb.department.create({ data: { departmentCode: `${marker}-DB`, departmentName: `${marker} Dept B` } });
    const locWh = await adminDb.location.create({ data: { locationCode: `${marker}-WH`, locationName: 'Warehouse' } });
    const locA = await adminDb.location.create({ data: { locationCode: `${marker}-LA`, locationName: 'Location A' } });
    const locB = await adminDb.location.create({ data: { locationCode: `${marker}-LB`, locationName: 'Location B' } });
    const category = await adminDb.assetCategory.create({ data: { categoryCode: `${marker}-CAT`, categoryName: `${marker} Cat` } });
    const model = await adminDb.assetModel.create({ data: { categoryId: category.id, modelCode: `${marker}-MOD`, modelName: `${marker} Model` } });

    async function createMappedUser(tag, departmentId, isActive = true) {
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

    async function grantEdge(userId, roleCode, permCode, scopeType, departmentId = null) {
      const role = roles[roleCode];
      const perm = perms[permCode];
      const ur =
        (await adminDb.userRole.findFirst({ where: { userId, roleId: role.id, revokedAt: null } })) ??
        (await adminDb.userRole.create({ data: { userId, roleId: role.id } }));
      const rp =
        (await adminDb.rolePermission.findFirst({ where: { roleId: role.id, permissionId: perm.id, revokedAt: null } })) ??
        (await adminDb.rolePermission.create({ data: { roleId: role.id, permissionId: perm.id } }));
      const existing = await adminDb.permissionScopeGrant.findFirst({
        where: { userRoleId: ur.id, rolePermissionId: rp.id, scopeType, departmentId, revokedAt: null },
      });
      if (!existing) {
        await adminDb.permissionScopeGrant.create({
          data: { userRoleId: ur.id, rolePermissionId: rp.id, roleId: role.id, scopeType, departmentId },
        });
      }
    }

    const uNvqltsAll = await createMappedUser('nvqlts-all', deptA.id);
    const uNvktA = await createMappedUser('nvkt-a', deptA.id);
    const uNpt = await createMappedUser('npt', deptA.id);
    const uNqlA = await createMappedUser('nql-a', deptA.id);
    const uAdmin = await createMappedUser('admin', deptA.id);
    const uDualAdminB = await createMappedUser('dual-admin-b', deptB.id);
    const uInactive = await createMappedUser('inactive', deptA.id, false);
    const unmappedSub = randomUUID();
    authStub.registerUser(unmappedSub, `${marker}-unmapped@example.invalid`);
    const unmappedToken = authStub.signJwt(unmappedSub);

    // Grants
    for (const p of [...enabledPerms, ...blockedPerms]) {
      await grantEdge(uNvqltsAll.user.id, 'NVQLTS', p, 'ALL');
    }
    for (const p of ['asset.read', 'asset.allocation.read', 'asset.handover.read', 'asset.allocation.history.read']) {
      await grantEdge(uNvktA.user.id, 'NVKT', p, 'DEPARTMENT', deptA.id);
      await grantEdge(uNqlA.user.id, 'NQL', p, 'DEPARTMENT', deptA.id);
      await grantEdge(uNpt.user.id, 'NPT', p, 'SELF');
    }
    for (const u of [uNvktA, uNqlA, uNpt]) {
      await grantEdge(u.user.id, u === uNvktA ? 'NVKT' : u === uNqlA ? 'NQL' : 'NPT', 'asset.handover.receive', 'SELF');
      await grantEdge(u.user.id, u === uNvktA ? 'NVKT' : u === uNqlA ? 'NQL' : 'NPT', 'category.read', 'ALL');
      await grantEdge(u.user.id, u === uNvktA ? 'NVKT' : u === uNqlA ? 'NQL' : 'NPT', 'model.read', 'ALL');
      await grantEdge(u.user.id, u === uNvktA ? 'NVKT' : u === uNqlA ? 'NQL' : 'NPT', 'asset.allocation.represent', 'DEPARTMENT', deptA.id);
    }
    // Misconfigured broad NPT grant -> stripped at runtime!
    await grantEdge(uNpt.user.id, 'NPT', 'asset.read', 'ALL');
    // Stale ADMIN grants -> stripped at runtime!
    for (const p of enabledPerms) {
      await grantEdge(uAdmin.user.id, 'ADMIN', p, 'ALL');
    }
    // Dual ADMIN(ALL) + ASSET_MANAGER(Dept B)
    await grantEdge(uDualAdminB.user.id, 'ADMIN', 'asset.read', 'ALL');
    await grantEdge(uDualAdminB.user.id, 'ADMIN', 'asset.allocation.create', 'ALL');
    await grantEdge(uDualAdminB.user.id, 'ASSET_MANAGER', 'asset.read', 'DEPARTMENT', deptB.id);
    await grantEdge(uDualAdminB.user.id, 'ASSET_MANAGER', 'asset.allocation.create', 'DEPARTMENT', deptB.id);
    await grantEdge(uInactive.user.id, 'NVQLTS', 'asset.read', 'ALL');

    // Assets & Tickets
    const assetA = await adminDb.asset.create({
      data: { assetCode: `${marker}-A1`, assetName: `${marker} Asset A`, modelId: model.id, createdBy: uNvqltsAll.user.id, departmentId: deptA.id, locationId: locA.id, lifecycleStatus: 'IN_STOCK', conditionStatus: 'GOOD' },
    });
    const assetB = await adminDb.asset.create({
      data: { assetCode: `${marker}-B1`, assetName: `${marker} Asset B`, modelId: model.id, createdBy: uNvqltsAll.user.id, departmentId: deptB.id, locationId: locB.id, lifecycleStatus: 'IN_STOCK', conditionStatus: 'GOOD' },
    });
    const assetWhPending = await adminDb.asset.create({
      data: { assetCode: `${marker}-WH1`, assetName: `${marker} Warehouse Pending`, modelId: model.id, createdBy: uNvqltsAll.user.id, departmentId: null, locationId: locWh.id, lifecycleStatus: 'IN_STOCK', conditionStatus: 'GOOD' },
    });
    const assetNptOwned = await adminDb.asset.create({
      data: { assetCode: `${marker}-NPT1`, assetName: `${marker} NPT Owned`, modelId: model.id, createdBy: uNvqltsAll.user.id, departmentId: deptA.id, locationId: locA.id, custodianId: uNpt.user.id, lifecycleStatus: 'IN_USE', conditionStatus: 'GOOD' },
    });

    // Pending handover from warehouse -> Dept A (NPT) so NPT gets PERSONAL visibility and can confirm receipt
    const pendingTx = await adminDb.assetTransaction.create({
      data: {
        transactionCode: `PB-${marker}-PEND`,
        transactionType: 'ALLOCATION',
        status: 'PENDING',
        allocationType: 'DEPARTMENT',
        reason: 'Confidential warehouse transfer reason',
        createdBy: uNvqltsAll.user.id,
        handoverBy: uNvqltsAll.user.id,
        expectedHandoverAt: new Date('2026-12-12T08:00:00Z'),
        items: {
          create: {
            assetId: assetWhPending.id,
            fromDepartmentId: null,
            fromLocationId: locWh.id,
            fromCustodianId: null,
            toDepartmentId: deptA.id,
            toLocationId: locA.id,
            toCustodianId: uNpt.user.id,
            note: 'Secret item note',
          },
        },
      },
    });

    // 2. Start real Next.js server against runtimeDbUrl and local Auth stub
    const nextPort = await getFreePort();
    const baseUrl = `http://127.0.0.1:${nextPort}`;
    const nextBin = resolve(repoRoot, 'node_modules', 'next', 'dist', 'bin', 'next');
    const serverLogs = [];
    nextProc = spawn(process.execPath, [nextBin, 'start', '-H', '127.0.0.1', '-p', String(nextPort)], {
      cwd: repoRoot,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        DATABASE_URL: runtimeDbUrl,
        SUPABASE_URL: authOrigin,
        SUPABASE_PUBLISHABLE_KEY: 'local-http-test-key',
        NEXT_PUBLIC_SUPABASE_URL: authOrigin,
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'local-http-test-key',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    nextProc.stdout.on('data', (d) => serverLogs.push(d.toString()));
    nextProc.stderr.on('data', (d) => serverLogs.push(d.toString()));
    await waitForHealth(baseUrl);

    const api = async (method, path, { token, headers = {}, body } = {}) => {
      const h = { Accept: 'application/json', ...headers };
      if (token) h.Authorization = `Bearer ${token}`;
      if (body !== undefined) h['Content-Type'] = 'application/json';
      const res = await fetch(`${baseUrl}${path}`, {
        method,
        headers: h,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const json = await res.json().catch(() => null);
      return { status: res.status, headers: res.headers, json };
    };

    // 3. Non-owner RLS verification (when --nonowner is set)
    if (nonOwnerMode) {
      await runCase('NONOWNER-RLS-01: Runtime role is NOSUPERUSER/NOINHERIT/NOBYPASSRLS, non-owner, and blocked from mutating RBAC tables', async () => {
        const rt = new PrismaClient({ datasourceUrl: runtimeDbUrl, log: [] });
        try {
          const [roleInfo] = await rt.$queryRaw`
            SELECT current_user::text AS role_name,
              r.rolsuper AS is_superuser,
              r.rolinherit AS can_inherit,
              r.rolbypassrls AS bypass_rls
            FROM pg_roles r WHERE r.rolname = current_user`;
          assert.equal(roleInfo.is_superuser, false, 'Runtime role must be NOSUPERUSER');
          assert.equal(roleInfo.can_inherit, false, 'Runtime role must be NOINHERIT');
          assert.equal(roleInfo.bypass_rls, false, 'Runtime role must be NOBYPASSRLS');

          const rbacTables = await rt.$queryRaw`
            SELECT c.relname AS name, c.relrowsecurity AS rls, pg_get_userbyid(c.relowner) AS owner
            FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND c.relname IN ('roles','permissions','user_roles','role_permissions','permission_scope_grants')`;
          assert.equal(rbacTables.length, 5);
          for (const t of rbacTables) {
            assert.equal(t.rls, true, `RLS must be enabled on ${t.name}`);
            assert.notEqual(t.owner, roleInfo.role_name, `Runtime role must not own ${t.name}`);
          }

          // Verify SELECT ... FOR SHARE works on RBAC tables while actual UPDATE/DELETE/INSERT are blocked.
          for (const table of ['roles', 'permissions', 'user_roles', 'role_permissions', 'permission_scope_grants']) {
            const lockedRows = await rt.$queryRawUnsafe(`SELECT id FROM public.${table} LIMIT 1 FOR SHARE`);
            assert.equal(lockedRows.length, 1, `Runtime role must be able to acquire FOR SHARE read lock on ${table}`);
            await assert.rejects(
              rt.$executeRawUnsafe(`UPDATE public.${table} SET is_active = is_active WHERE id = $1`, lockedRows[0].id),
              (err) => err.code === 'P2010' && ['42501', '44000'].includes(String(err.meta?.code)),
              `Runtime role must be blocked from UPDATE on ${table} by RLS WITH CHECK (false) or privilege denial`
            );
            await assert.rejects(
              rt.$executeRawUnsafe(`DELETE FROM public.${table} WHERE id = $1`, lockedRows[0].id),
              (err) => err.code === 'P2010' && String(err.meta?.code) === '42501',
              `Runtime role must be denied DELETE on ${table}`
            );
          }
        } finally {
          await rt.$disconnect();
        }

        // Verify RLS deny-by-default on RBAC tables via a no-policy non-owner role (0 rows visible)
        if (noPolicyDbUrl) {
          const np = new PrismaClient({ datasourceUrl: noPolicyDbUrl, log: [] });
          try {
            for (const table of ['roles', 'permissions', 'user_roles', 'role_permissions', 'permission_scope_grants']) {
              const rows = await np.$queryRawUnsafe(`SELECT COUNT(*)::int AS cnt FROM public.${table}`);
              assert.equal(rows[0].cnt, 0, `RLS deny-by-default must return 0 rows on ${table} without permissive policy`);
            }
          } finally {
            await np.$disconnect();
          }
        }
      });
    }

    // 4. Real HTTP Authorization Tests (26 cases)
    await runCase('HTTP-01: Missing Bearer token returns 401 + WWW-Authenticate + no-store', async () => {
      const r = await api('GET', '/api/assets');
      assert.equal(r.status, 401);
      assert.equal(r.headers.get('www-authenticate'), 'Bearer');
      assert.equal(r.headers.get('cache-control'), 'no-store');
      assert.equal(r.json.error.code, 'AUTH_REQUIRED');
    });

    await runCase('HTTP-02: Legacy x-user-id header without Bearer returns 401', async () => {
      const r = await api('GET', '/api/assets', { headers: { 'x-user-id': uNvqltsAll.user.id.toString() } });
      assert.equal(r.status, 401);
      assert.equal(r.json.error.code, 'AUTH_REQUIRED');
    });

    await runCase('HTTP-03: Tampered/forged JWT signature returns 401 AUTH_INVALID_TOKEN', async () => {
      const parts = uNvqltsAll.token.split('.');
      parts[2] = 'forgedSignatureValue';
      const r = await api('GET', '/api/auth/me', { token: parts.join('.') });
      assert.equal(r.status, 401);
      assert.equal(r.json.error.code, 'AUTH_INVALID_TOKEN');
    });

    await runCase('HTTP-04: Inactive internal user returns 401 AUTH_REQUIRED', async () => {
      const r = await api('GET', '/api/assets', { token: uInactive.token });
      assert.equal(r.status, 401);
      assert.equal(r.json.error.code, 'AUTH_REQUIRED');
    });

    await runCase('HTTP-05: Unmapped Supabase auth user returns 401 AUTH_REQUIRED', async () => {
      const r = await api('GET', '/api/assets', { token: unmappedToken });
      assert.equal(r.status, 401);
      assert.equal(r.json.error.code, 'AUTH_REQUIRED');
    });

    await runCase('HTTP-06: Pure ADMIN /api/auth/me returns permissions=[] despite stale DB grants', async () => {
      const r = await api('GET', '/api/auth/me', { token: uAdmin.token });
      assert.equal(r.status, 200);
      assert.deepEqual(r.json.data.permissions, []);
    });

    await runCase('HTTP-07: NVQLTS /api/auth/me never advertises blocked actions', async () => {
      const r = await api('GET', '/api/auth/me', { token: uNvqltsAll.token });
      assert.equal(r.status, 200);
      const codes = r.json.data.permissions.map((p) => p.permission);
      for (const blocked of blockedPerms) assert.ok(!codes.includes(blocked), `Blocked ${blocked} must not be advertised`);
      assert.ok(codes.includes('asset.allocation.create'));
    });

    await runCase('HTTP-08: Dual ADMIN(ALL) + ASSET_MANAGER(Dept B) /api/auth/me exposes ONLY Dept B', async () => {
      const r = await api('GET', '/api/auth/me', { token: uDualAdminB.token });
      assert.equal(r.status, 200);
      assert.ok(!JSON.stringify(r.json.data.permissions).includes('"ALL"'));
      const readEntry = r.json.data.permissions.find((p) => p.permission === 'asset.read');
      assert.deepEqual(readEntry.scopes, [{ type: 'DEPARTMENT', departmentId: deptB.id.toString() }]);
    });

    await runCase('HTTP-09: Pure ADMIN denied 403 across GET /api/assets, /categories, /models, /allocations', async () => {
      for (const path of ['/api/assets', '/api/categories', '/api/models', '/api/allocations', '/api/handovers']) {
        const r = await api('GET', path, { token: uAdmin.token });
        assert.equal(r.status, 403, `ADMIN must get 403 on ${path}`);
        assert.equal(r.json.error.code, 'FORBIDDEN');
      }
    });

    await runCase('HTTP-10: NPT broad ALL grant stripped; NPT reads ONLY own asset and gets 404 on out-of-scope ID & code', async () => {
      const own = await api('GET', `/api/assets/${assetNptOwned.id}`, { token: uNpt.token });
      assert.equal(own.status, 200);
      assert.equal(own.json.data.id, assetNptOwned.id.toString());

      const directOut = await api('GET', `/api/assets/${assetA.id}`, { token: uNpt.token });
      assert.equal(directOut.status, 404);
      assert.equal(directOut.json.error.code, 'ASSET_NOT_FOUND');

      const codeOut = await api('GET', `/api/assets?assetCode=${encodeURIComponent(assetA.assetCode)}`, { token: uNpt.token });
      assert.equal(codeOut.status, 404);
      assert.equal(codeOut.json.error.code, 'ASSET_NOT_FOUND');
    });

    await runCase('HTTP-11: POST /api/assets allows NVQLTS (201) and denies NVKT/NPT/NQL/ADMIN (403)', async () => {
      const payload = {
        modelId: model.id.toString(),
        assetCode: `${marker}-NEW-1`,
        assetName: `${marker} Created By NVQLTS`,
        specifications: [],
      };
      const ok = await api('POST', '/api/assets', { token: uNvqltsAll.token, body: payload });
      assert.equal(ok.status, 201);
      assert.equal(ok.json.data.createdBy, uNvqltsAll.user.id.toString());
      assert.equal(ok.json.data.lifecycleStatus, 'IN_STOCK');

      for (const [label, u] of [['NVKT', uNvktA], ['NPT', uNpt], ['NQL', uNqlA], ['ADMIN', uAdmin]]) {
        const denied = await api('POST', '/api/assets', { token: u.token, body: { ...payload, assetCode: `${marker}-DENY-${label}` } });
        assert.equal(denied.status, 403, `${label} must be denied POST /api/assets`);
      }
    });

    await runCase('HTTP-12: POST /api/assets rejects disallowed direct ownership/lifecycle fields (400 DISALLOWED_FIELD)', async () => {
      const r = await api('POST', '/api/assets', {
        token: uNvqltsAll.token,
        body: { modelId: model.id.toString(), assetCode: `${marker}-BAD`, assetName: 'Bad', departmentId: deptA.id.toString() },
      });
      assert.equal(r.status, 400);
      assert.equal(r.json.error.code, 'DISALLOWED_FIELD');
    });

    await runCase('HTTP-13: PATCH /api/assets/{id} blocked fail-closed (403 FORBIDDEN) even with stale DB grant (B02)', async () => {
      const r = await api('PATCH', `/api/assets/${assetA.id}`, { token: uNvqltsAll.token, body: { assetName: 'Blocked' } });
      assert.equal(r.status, 403);
      assert.equal(r.json.error.code, 'FORBIDDEN');
    });

    await runCase('HTTP-14: DELETE /api/assets/{id} blocked fail-closed (403 FORBIDDEN) even with stale DB grant', async () => {
      const r = await api('DELETE', `/api/assets/${assetA.id}`, { token: uNvqltsAll.token });
      assert.equal(r.status, 403);
      assert.equal(r.json.error.code, 'FORBIDDEN');
    });

    await runCase('HTTP-15: GET /api/categories and /api/models allow 4 business roles (200); POST blocked (403, B03)', async () => {
      for (const u of [uNvqltsAll, uNvktA, uNpt, uNqlA]) {
        assert.equal((await api('GET', '/api/categories', { token: u.token })).status, 200);
        assert.equal((await api('GET', '/api/models', { token: u.token })).status, 200);
      }
      const catPost = await api('POST', '/api/categories', { token: uNvqltsAll.token, body: { categoryCode: `${marker}-BLK`, categoryName: 'Blocked' } });
      assert.equal(catPost.status, 403);
      assert.equal(catPost.json.error.code, 'FORBIDDEN');
      const modPost = await api('POST', '/api/models', { token: uNvqltsAll.token, body: { categoryId: category.id.toString(), modelName: 'Blocked' } });
      assert.equal(modPost.status, 403);
      assert.equal(modPost.json.error.code, 'FORBIDDEN');
    });

    await runCase('HTTP-16: GET /api/allocations/options fails closed 403 AUTHORIZATION_NOT_CONFIGURED (B05)', async () => {
      const unauth = await api('GET', '/api/allocations/options');
      assert.equal(unauth.status, 401);
      const r = await api('GET', '/api/allocations/options', { token: uNvqltsAll.token });
      assert.equal(r.status, 403);
      assert.equal(r.json.error.code, 'AUTHORIZATION_NOT_CONFIGURED');
    });

    await runCase('HTTP-17: GET /api/assets/eligible-for-allocation allows NVQLTS and denies NVKT/NPT/NQL/ADMIN', async () => {
      const ok = await api('GET', `/api/assets/eligible-for-allocation?search=${encodeURIComponent(marker)}`, { token: uNvqltsAll.token });
      assert.equal(ok.status, 200);
      const ids = ok.json.data.map((a) => a.id);
      assert.ok(ids.includes(assetA.id.toString()) && ids.includes(assetB.id.toString()));

      for (const [label, u] of [['NVKT', uNvktA], ['NPT', uNpt], ['NQL', uNqlA], ['ADMIN', uAdmin]]) {
        const denied = await api('GET', '/api/assets/eligible-for-allocation', { token: u.token });
        assert.equal(denied.status, 403, `${label} must get 403 on eligible-for-allocation`);
      }
    });

    await runCase('HTTP-18: Dual ADMIN(ALL) + ASSET_MANAGER(Dept B) sees ONLY Dept B in eligible-for-allocation', async () => {
      const r = await api('GET', `/api/assets/eligible-for-allocation?search=${encodeURIComponent(marker)}`, { token: uDualAdminB.token });
      assert.equal(r.status, 200);
      assert.deepEqual(r.json.data.map((a) => a.id), [assetB.id.toString()]);
    });

    await runCase('HTTP-19: PERSONAL ticket visibility redacts source, department, nested asset, reason and item note', async () => {
      const r = await api('GET', `/api/allocations/${pendingTx.id}`, { token: uNpt.token });
      assert.equal(r.status, 200);
      const d = r.json.data;
      assert.equal(d.visibility, 'PERSONAL');
      assert.equal(d.asset, null);
      assert.equal(d.reason, null);
      assert.equal(d.from.locationId, null);
      assert.equal(d.to.departmentId, null);
      assert.equal(d.to.custodianId, uNpt.user.id.toString());
      assert.equal(d.items[0].asset, null);
      assert.equal(d.items[0].note, null);
    });

    await runCase('HTTP-20: Anti-inference ?departmentId returns total=0 on BOTH /api/allocations and /api/handovers for PERSONAL', async () => {
      const q = `departmentId=${deptA.id}&search=${encodeURIComponent(pendingTx.transactionCode)}`;
      const allocProbe = await api('GET', `/api/allocations?${q}`, { token: uNpt.token });
      assert.equal(allocProbe.status, 200);
      assert.equal(allocProbe.json.pagination.total, 0);
      assert.deepEqual(allocProbe.json.data, []);

      const handoverProbe = await api('GET', `/api/handovers?${q}`, { token: uNpt.token });
      assert.equal(handoverProbe.status, 200);
      assert.equal(handoverProbe.json.pagination.total, 0);
      assert.deepEqual(handoverProbe.json.data, []);

      // Unfiltered list still finds NPT's personal handover
      const unfiltered = await api('GET', `/api/handovers?search=${encodeURIComponent(pendingTx.transactionCode)}`, { token: uNpt.token });
      assert.equal(unfiltered.status, 200);
      assert.equal(unfiltered.json.pagination.total, 1);
      assert.equal(unfiltered.json.data[0].visibility, 'PERSONAL');
    });

    await runCase('HTTP-21: FULL ticket visibility returned for NVQLTS(ALL) with full source/dest and nested asset', async () => {
      const r = await api('GET', `/api/handovers/${pendingTx.id}`, { token: uNvqltsAll.token });
      assert.equal(r.status, 200);
      assert.equal(r.json.data.visibility, 'FULL');
      assert.equal(r.json.data.to.departmentId, deptA.id.toString());
      assert.equal(r.json.data.from.locationId, locWh.id.toString());
      assert.equal(r.json.data.asset.id, assetWhPending.id.toString());
    });

    await runCase('HTTP-22: Unrelated NQL(Dept A only) cannot view warehouse->Dept A ticket (404, not FULL and not PERSONAL)', async () => {
      const r = await api('GET', `/api/handovers/${pendingTx.id}`, { token: uNqlA.token });
      assert.equal(r.status, 404);
      assert.equal(r.json.error.code, 'HANDOVER_NOT_FOUND');
    });

    await runCase('HTTP-23: Substitute receipt by NVQLTS(ALL) -> 403 RECEIPT_FORBIDDEN; ADMIN -> 403 FORBIDDEN', async () => {
      const sub = await api('POST', `/api/handovers/${pendingTx.id}/receipt`, {
        token: uNvqltsAll.token,
        body: { result: 'RECEIVED', conditionAfter: 'GOOD' },
      });
      assert.equal(sub.status, 403);
      assert.equal(sub.json.error.code, 'RECEIPT_FORBIDDEN');

      const adm = await api('POST', `/api/handovers/${pendingTx.id}/receipt`, {
        token: uAdmin.token,
        body: { result: 'RECEIVED', conditionAfter: 'GOOD' },
      });
      assert.equal(adm.status, 403);
      assert.equal(adm.json.error.code, 'FORBIDDEN');
    });

    await runCase('HTTP-24: Designated NPT confirms receipt (200 COMPLETED) and repeat receipt returns 409', async () => {
      const ok = await api('POST', `/api/handovers/${pendingTx.id}/receipt`, {
        token: uNpt.token,
        body: { result: 'RECEIVED', conditionAfter: 'GOOD' },
      });
      assert.equal(ok.status, 200);
      assert.equal(ok.json.data.status, 'COMPLETED');
      assert.equal(ok.json.data.receiptResult, 'RECEIVED');

      const repeat = await api('POST', `/api/handovers/${pendingTx.id}/receipt`, {
        token: uNpt.token,
        body: { result: 'RECEIVED', conditionAfter: 'GOOD' },
      });
      assert.equal(repeat.status, 409);
      assert.equal(repeat.json.error.code, 'RECEIPT_ALREADY_CONFIRMED');
    });

    await runCase('HTTP-25: Allocation history returns allocationEvents=[] for PERSONAL and full events for FULL', async () => {
      const nptHist = await api('GET', `/api/assets/${encodeURIComponent(assetWhPending.assetCode)}/allocation-history`, { token: uNpt.token });
      assert.equal(nptHist.status, 200);
      assert.equal(nptHist.json.data.history[0].visibility, 'PERSONAL');
      assert.deepEqual(nptHist.json.data.history[0].allocationEvents, []);

      const mgrHist = await api('GET', `/api/assets/${encodeURIComponent(assetWhPending.assetCode)}/allocation-history`, { token: uNvqltsAll.token });
      assert.equal(mgrHist.status, 200);
      assert.equal(mgrHist.json.data.history[0].visibility, 'FULL');
      assert.equal(mgrHist.json.data.history[0].allocationEvents.length, 1);
    });

    await runCase('HTTP-26: Non-NVQLTS roles cannot create allocations (403); NVQLTS create+NOT_RECEIVED leaves asset unchanged', async () => {
      for (const u of [uNvktA, uNpt, uNqlA, uAdmin]) {
        const denied = await api('POST', '/api/allocations', {
          token: u.token,
          body: {
            mode: 'DRAFT', assetId: assetA.id.toString(), allocationType: 'DEPARTMENT',
            departmentId: deptA.id.toString(), custodianId: uNvktA.user.id.toString(), locationId: locA.id.toString(),
          },
        });
        assert.equal(denied.status, 403);
      }

      const created = await api('POST', '/api/allocations', {
        token: uNvqltsAll.token,
        body: {
          mode: 'SUBMIT', assetId: assetA.id.toString(), allocationType: 'DEPARTMENT',
          departmentId: deptA.id.toString(), custodianId: uNvktA.user.id.toString(), locationId: locA.id.toString(),
          handoverBy: uNvqltsAll.user.id.toString(), expectedHandoverAt: '2026-12-12T10:00:00Z',
        },
      });
      assert.equal(created.status, 201);

      // NVKT designated recipient refuses receipt (NOT_RECEIVED) -> asset stays IN_STOCK, custodianId=null
      const refused = await api('POST', `/api/handovers/${created.json.data.id}/receipt`, {
        token: uNvktA.token,
        body: { result: 'NOT_RECEIVED', note: 'Missing power adapter' },
      });
      assert.equal(refused.status, 200);
      assert.equal(refused.json.data.status, 'CANCELLED');
      assert.equal(refused.json.data.receiptResult, 'NOT_RECEIVED');

      const reloaded = await adminDb.asset.findUniqueOrThrow({ where: { id: assetA.id } });
      assert.equal(reloaded.lifecycleStatus, 'IN_STOCK');
      assert.equal(reloaded.custodianId, null);
    });

    console.log(`\nSUMMARY (${nonOwnerMode ? 'NON-OWNER HTTP + RLS' : 'HTTP'}): ${results.filter((r) => r.status === 'PASS').length} PASS, ${results.filter((r) => r.status === 'FAIL').length} FAIL`);
  } finally {
    if (nextProc && !nextProc.killed) {
      nextProc.kill('SIGTERM');
    }
    await Promise.allSettled([authStub.close(), adminDb.$disconnect()]);
  }
}

runTests().catch((error) => {
  console.error('HTTP authorization test runner failed:', error?.message ?? error);
  process.exitCode = 1;
});
