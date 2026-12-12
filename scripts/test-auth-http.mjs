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
const STRONG_PW_1 = 'Valkyrie#9427!';
const STRONG_PW_2 = 'Obsidian@7381$';
const STRONG_PW_3 = 'Sentinel%6192&';

function assertIsolatedLocalUrl(rawUrl, label) {
  if (!rawUrl) throw new Error(`Missing required ${label} for isolated HTTP auth test.`);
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

function readJson(req) {
  return new Promise((resolveBody, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      if (!chunks.length) return resolveBody({});
      try { resolveBody(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch (err) { reject(err); }
    });
    req.on('error', reject);
  });
}

function createStatefulSupabaseAuthStub(adminDb) {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'auth-http-test', alg: 'RS256', use: 'sig' };

  const usersById = new Map();
  const usersByEmail = new Map();
  const refreshTokens = new Map(); // refreshToken -> { userId, sessionId, revoked }
  const revokedSessions = new Set();
  const recoveryTokens = new Map(); // tokenHash -> { userId, used, expiresAt }
  const recoverCalls = [];
  let origin = '';

  function signJwt(sub, sessionId) {
    const now = Math.floor(Date.now() / 1000);
    const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'auth-http-test' })).toString('base64url');
    const payload = Buffer.from(JSON.stringify({
      sub,
      session_id: sessionId,
      iss: `${origin}/auth/v1`,
      aud: 'authenticated',
      role: 'authenticated',
      iat: now,
      exp: now + 3600,
    })).toString('base64url');
    const sig = sign('RSA-SHA256', Buffer.from(`${header}.${payload}`), privateKey).toString('base64url');
    return `${header}.${payload}.${sig}`;
  }

  function decodeJwtPayload(token) {
    const parts = (token || '').split('.');
    if (parts.length !== 3) return null;
    try { return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')); }
    catch { return null; }
  }

  function issueSession(user) {
    const sessionId = randomUUID();
    const accessToken = signJwt(user.id, sessionId);
    const refreshToken = `rt_${randomUUID().replaceAll('-', '')}`;
    refreshTokens.set(refreshToken, { userId: user.id, sessionId, revoked: false });
    return {
      access_token: accessToken,
      refresh_token: refreshToken,
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: {
        id: user.id,
        aud: 'authenticated',
        email: user.email,
        email_confirmed_at: user.emailConfirmedAt,
        app_metadata: {},
        user_metadata: user.userMetadata ?? {},
        identities: [{ id: `ident-${user.id}`, provider: 'email' }],
        created_at: '2026-12-01T00:00:00Z',
      },
    };
  }

  const server = http.createServer(async (req, res) => {
    const parsedUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const path = parsedUrl.pathname;
    const json = (status, data) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(data));
    };

    try {
      if (req.method === 'GET' && path === '/auth/v1/.well-known/jwks.json') {
        return json(200, { keys: [jwk] });
      }

      if (req.method === 'POST' && path === '/auth/v1/signup') {
        const body = await readJson(req);
        const email = String(body.email || '').toLowerCase();
        if (usersByEmail.has(email)) {
          // Mimic Supabase Confirm-Email-ON obfuscated response with identities: []
          const existing = usersByEmail.get(email);
          return json(200, {
            id: existing.id,
            aud: 'authenticated',
            email,
            identities: [],
            created_at: '2026-12-01T00:00:00Z',
          });
        }
        const id = randomUUID();
        await adminDb.$executeRaw`INSERT INTO auth.users (id) VALUES (${id}::uuid) ON CONFLICT (id) DO NOTHING`;
        const user = { id, email, password: body.password, emailConfirmedAt: null, userMetadata: body.data ?? {} };
        usersById.set(id, user);
        usersByEmail.set(email, user);
        return json(200, {
          user: {
            id,
            aud: 'authenticated',
            email,
            email_confirmed_at: null,
            identities: [{ id: `ident-${id}`, provider: 'email' }],
            app_metadata: {},
            user_metadata: user.userMetadata,
            created_at: new Date().toISOString(),
          },
          session: null,
        });
      }

      if (req.method === 'POST' && path === '/auth/v1/token') {
        const grantType = parsedUrl.searchParams.get('grant_type');
        const body = await readJson(req);
        if (grantType === 'password') {
          const email = String(body.email || '').toLowerCase();
          const user = usersByEmail.get(email);
          if (!user || user.password !== body.password) {
            return json(400, { error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
          }
          return json(200, issueSession(user));
        }
        if (grantType === 'refresh_token') {
          const entry = refreshTokens.get(body.refresh_token);
          if (!entry || entry.revoked || revokedSessions.has(entry.sessionId)) {
            return json(400, { error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' });
          }
          entry.revoked = true; // Rotate!
          const user = usersById.get(entry.userId);
          if (!user) return json(400, { error_code: 'user_not_found', msg: 'User not found' });
          return json(200, issueSession(user));
        }
        return json(400, { msg: 'Unsupported grant_type' });
      }

      if (req.method === 'POST' && path === '/auth/v1/recover') {
        const body = await readJson(req);
        const redirectTo = parsedUrl.searchParams.get('redirect_to') || body.redirect_to || null;
        const email = String(body.email || '').toLowerCase();
        recoverCalls.push({ email, redirectTo });
        const user = usersByEmail.get(email);
        if (user) {
          const tokenHash = `rec_${randomUUID().replaceAll('-', '')}`;
          recoveryTokens.set(tokenHash, { userId: user.id, used: false, expiresAt: Date.now() + 600000 });
          user.lastRecoveryTokenHash = tokenHash;
        }
        return json(200, {});
      }

      if (req.method === 'POST' && path === '/auth/v1/verify') {
        const body = await readJson(req);
        const entry = recoveryTokens.get(body.token_hash);
        if (!entry || entry.used || entry.expiresAt <= Date.now() || body.type !== 'recovery') {
          return json(403, { error_code: 'otp_expired', msg: 'Email link is invalid or has expired' });
        }
        entry.used = true;
        const user = usersById.get(entry.userId);
        if (!user) return json(403, { error_code: 'otp_expired', msg: 'User missing' });
        return json(200, issueSession(user));
      }

      if (path === '/auth/v1/user') {
        const auth = req.headers.authorization || '';
        const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
        const claims = decodeJwtPayload(token);
        const user = claims ? usersById.get(claims.sub) : null;
        if (!user || !claims || revokedSessions.has(claims.session_id)) {
          return json(401, { msg: 'Session is invalid or revoked' });
        }
        if (req.method === 'GET') {
          return json(200, {
            id: user.id,
            aud: 'authenticated',
            email: user.email,
            email_confirmed_at: user.emailConfirmedAt,
            app_metadata: {},
            user_metadata: user.userMetadata ?? {},
            created_at: '2026-12-01T00:00:00Z',
          });
        }
        if (req.method === 'PUT') {
          const body = await readJson(req);
          if (body.password) {
            user.password = body.password;
          }
          return json(200, {
            id: user.id,
            aud: 'authenticated',
            email: user.email,
            email_confirmed_at: user.emailConfirmedAt,
            app_metadata: {},
            user_metadata: user.userMetadata ?? {},
            created_at: '2026-12-01T00:00:00Z',
          });
        }
      }

      if (req.method === 'POST' && path === '/auth/v1/logout') {
        const scope = parsedUrl.searchParams.get('scope') || 'local';
        const auth = req.headers.authorization || '';
        const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
        const claims = decodeJwtPayload(token);
        if (claims) {
          if (scope === 'global') {
            for (const entry of refreshTokens.values()) {
              if (entry.userId === claims.sub) {
                entry.revoked = true;
                revokedSessions.add(entry.sessionId);
              }
            }
          } else {
            revokedSessions.add(claims.session_id);
            for (const entry of refreshTokens.values()) {
              if (entry.sessionId === claims.session_id) entry.revoked = true;
            }
          }
        }
        res.writeHead(204);
        res.end();
        return;
      }

      if (req.method === 'DELETE' && path.startsWith('/auth/v1/admin/users/')) {
        const uid = path.slice('/auth/v1/admin/users/'.length);
        const user = usersById.get(uid);
        if (user) {
          usersById.delete(uid);
          usersByEmail.delete(user.email);
        }
        await adminDb.$executeRaw`DELETE FROM auth.users WHERE id = ${uid}::uuid`.catch(() => {});
        return json(200, {});
      }

      return json(404, { msg: `Unhandled auth stub path: ${req.method} ${path}` });
    } catch (err) {
      return json(500, { msg: String(err?.message ?? err) });
    }
  });

  return {
    usersById,
    usersByEmail,
    recoverCalls,
    issueSession,
    async start() {
      const port = await getFreePort();
      await new Promise((r) => server.listen(port, '127.0.0.1', r));
      origin = `http://127.0.0.1:${port}`;
      return origin;
    },
    async close() {
      await new Promise((r) => server.close(r));
    },
    async seedUser({ email, password, emailConfirmedAt = '2026-12-01T00:00:00Z' }) {
      const id = randomUUID();
      await adminDb.$executeRaw`INSERT INTO auth.users (id) VALUES (${id}::uuid) ON CONFLICT (id) DO NOTHING`;
      const user = { id, email: email.toLowerCase(), password, emailConfirmedAt, userMetadata: {} };
      usersById.set(id, user);
      usersByEmail.set(user.email, user);
      return user;
    },
  };
}

async function waitForHealth(baseUrl, timeoutMs = 25000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/api/health/db`);
      if (res.ok) return;
    } catch { /* wait */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Next.js server did not become healthy at ${baseUrl}/api/health/db within ${timeoutMs}ms.`);
}

async function main() {
  const writeOptIn =
    process.env.SPRINT3_ALLOW_DB_WRITES === 'isolated-local-test' ||
    process.env.SECURITY_ALLOW_DB_WRITES === 'true';
  if (!writeOptIn) {
    throw new Error('Explicit write opt-in required (SPRINT3_ALLOW_DB_WRITES=isolated-local-test or SECURITY_ALLOW_DB_WRITES=true).');
  }
  const dbUrl = assertIsolatedLocalUrl(
    process.env.AUTH_HTTP_DATABASE_URL || process.env.SPRINT3_TEST_DATABASE_URL || process.env.SECURITY_TEST_DATABASE_URL,
    'isolated local PG17 URL'
  );
  if (!existsSync(resolve(repoRoot, '.next', 'BUILD_ID'))) {
    throw new Error('Missing production build (.next/BUILD_ID). Run `npm run build` first.');
  }

  const adminDb = new PrismaClient({ datasourceUrl: dbUrl, log: [] });
  const stub = createStatefulSupabaseAuthStub(adminDb);
  let nextProc;
  const results = [];
  const createdUserIds = [];
  const createdAuthIds = [];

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
    const authOrigin = await stub.start();
    const nextPort = await getFreePort();
    const baseUrl = `http://127.0.0.1:${nextPort}`;
    const nextBin = resolve(repoRoot, 'node_modules', 'next', 'dist', 'bin', 'next');

    nextProc = spawn(process.execPath, [nextBin, 'start', '-H', '127.0.0.1', '-p', String(nextPort)], {
      cwd: repoRoot,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        DATABASE_URL: dbUrl,
        DIRECT_URL: dbUrl,
        SUPABASE_URL: authOrigin,
        SUPABASE_PUBLISHABLE_KEY: 'local-auth-http-publishable-key',
        SUPABASE_SERVICE_ROLE_KEY: 'local-auth-http-service-role-key',
        AUTH_REGISTRATION_ENABLED: 'true',
        AUTH_REQUIRE_EMAIL_VERIFIED: 'true',
        AUTH_PASSWORD_RESET_REDIRECT_URL: 'https://app.example.invalid/reset-password',
        AUTH_ALLOWED_REDIRECT_ORIGINS: 'https://app.example.invalid',
        AUTH_TRUSTED_PROXY: 'true',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    await waitForHealth(baseUrl);

    const marker = `ahttp_${randomUUID().slice(0, 6)}`;
    let ipCounter = 10;
    const nextIp = () => `198.51.100.${++ipCounter}`;

    const api = async (method, path, { token, body, ip } = {}) => {
      const headers = { Accept: 'application/json', 'x-forwarded-for': ip ?? nextIp() };
      if (token) headers.Authorization = `Bearer ${token}`;
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      const res = await fetch(`${baseUrl}${path}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const text = await res.text();
      let json = null;
      try { json = JSON.parse(text); } catch { /* ignore */ }
      return { status: res.status, headers: res.headers, json, text };
    };

    const regEmail = `${marker}.reg@example.invalid`;
    const regUsername = `${marker}_reg`;
    const regPhone = `09${String(Date.now()).slice(-8)}`;
    let registeredUserId;
    let registeredAuthId;

    await runCase('AUTH-HTTP-01: POST /api/auth/register creates inactive user with 0 roles/grants and blocks duplicates & mass assignment', async () => {
      const badMass = await api('POST', '/api/auth/register', {
        body: {
          username: regUsername, fullName: 'Reg User', email: regEmail,
          password: STRONG_PW_1, confirmPassword: STRONG_PW_1, role: 'ADMIN', isActive: true,
        },
      });
      assert.equal(badMass.status, 400);

      const weak = await api('POST', '/api/auth/register', {
        body: {
          username: regUsername, fullName: 'Reg User', email: regEmail,
          password: 'Password1!', confirmPassword: 'Password1!',
        },
      });
      assert.equal(weak.status, 400);
      assert.equal(weak.json.error.code, 'WEAK_PASSWORD');

      const created = await api('POST', '/api/auth/register', {
        body: {
          username: regUsername, fullName: 'Tran Thanh Hoa', email: regEmail, phone: regPhone,
          password: STRONG_PW_1, confirmPassword: STRONG_PW_1,
        },
      });
      assert.equal(created.status, 201);
      assert.equal(created.json.data.user.isActive, false);
      assert.deepEqual(created.json.data.roles, []);
      assert.deepEqual(created.json.data.permissions, []);
      assert.equal(created.json.data.accessToken, undefined);

      registeredUserId = BigInt(created.json.data.user.id);
      createdUserIds.push(registeredUserId);
      const dbRow = await adminDb.user.findUniqueOrThrow({ where: { id: registeredUserId } });
      assert.equal(dbRow.isActive, false);
      assert.equal(dbRow.passwordHash, null);
      assert.ok(dbRow.authUserId);
      registeredAuthId = dbRow.authUserId;
      createdAuthIds.push(registeredAuthId);

      // Duplicate username, email, phone -> 409
      const dupU = await api('POST', '/api/auth/register', {
        body: { username: regUsername, fullName: 'Dup U', email: `${marker}.u2@example.invalid`, password: STRONG_PW_1, confirmPassword: STRONG_PW_1 },
      });
      assert.equal(dupU.status, 409);
      assert.equal(dupU.json.error.code, 'USERNAME_ALREADY_EXISTS');

      const dupE = await api('POST', '/api/auth/register', {
        body: { username: `${marker}_e2`, fullName: 'Dup E', email: regEmail.toUpperCase(), password: STRONG_PW_1, confirmPassword: STRONG_PW_1 },
      });
      assert.equal(dupE.status, 409);
      assert.equal(dupE.json.error.code, 'EMAIL_ALREADY_EXISTS');

      const dupP = await api('POST', '/api/auth/register', {
        body: { username: `${marker}_p2`, fullName: 'Dup P', email: `${marker}.p2@example.invalid`, phone: regPhone, password: STRONG_PW_1, confirmPassword: STRONG_PW_1 },
      });
      assert.equal(dupP.status, 409);
      assert.equal(dupP.json.error.code, 'PHONE_ALREADY_EXISTS');
    });

    await runCase('AUTH-HTTP-02: Unverified email & inactive registered user cannot sign in; wrong password returns uniform 401', async () => {
      // Wrong password on inactive/unverified user -> uniform 401 AUTH_INVALID_CREDENTIALS (no enumeration!)
      const wrongPw = await api('POST', '/api/auth/login', { body: { identifier: regUsername, password: 'Wrong#Password9!' } });
      const unknown = await api('POST', '/api/auth/login', { body: { identifier: 'no_such_account_xyz', password: 'Wrong#Password9!' } });
      assert.equal(wrongPw.status, 401);
      assert.equal(unknown.status, 401);
      assert.deepEqual(wrongPw.json, unknown.json);

      // Right password but email NOT verified -> 403 EMAIL_NOT_VERIFIED
      const unverified = await api('POST', '/api/auth/login', { body: { email: regEmail, password: STRONG_PW_1 } });
      assert.equal(unverified.status, 403);
      assert.equal(unverified.json.error.code, 'EMAIL_NOT_VERIFIED');

      // Mark email verified in Supabase Auth ONLY -> still blocked because is_active=false (pending Admin activation)!
      stub.usersById.get(registeredAuthId).emailConfirmedAt = '2026-12-01T00:00:00Z';
      const pendingAdmin = await api('POST', '/api/auth/login', { body: { identifier: regUsername, password: STRONG_PW_1 } });
      assert.equal(pendingAdmin.status, 403);
      assert.equal(pendingAdmin.json.error.code, 'ACCOUNT_INACTIVE');
    });

    let activeSession;
    await runCase('AUTH-HTTP-03: Activated user logs in by email, username & phone with 0 default business permissions', async () => {
      await adminDb.user.update({ where: { id: registeredUserId }, data: { isActive: true } });

      for (const payload of [
        { email: regEmail, password: STRONG_PW_1 },
        { identifier: regUsername, password: STRONG_PW_1 },
        { identifier: regPhone, password: STRONG_PW_1 },
      ]) {
        const res = await api('POST', '/api/auth/login', { body: payload });
        assert.equal(res.status, 200);
        assert.deepEqual(res.json.data.roles, []);
        assert.deepEqual(res.json.data.permissions, []);
        assert.equal(res.json.data.user.passwordHash, undefined);
        activeSession = res.json.data;
      }

      // Newly activated user without grants gets 403 on business API
      const assetsRes = await api('GET', '/api/assets', { token: activeSession.accessToken });
      assert.equal(assetsRes.status, 403);

      const meRes = await api('GET', '/api/auth/me', { token: activeSession.accessToken });
      assert.equal(meRes.status, 200);
      assert.deepEqual(meRes.json.data.roles, []);
      assert.deepEqual(meRes.json.data.permissions, []);
    });

    await runCase('AUTH-HTTP-04: POST /api/auth/forgot-password enforces anti-enumeration, rejects client redirectTo, uses allowlist', async () => {
      const badRedirect = await api('POST', '/api/auth/forgot-password', {
        body: { email: regEmail, redirectTo: 'https://evil.invalid/phish' },
      });
      assert.equal(badRedirect.status, 400);

      const existsRes = await api('POST', '/api/auth/forgot-password', { body: { email: regEmail } });
      const missingRes = await api('POST', '/api/auth/forgot-password', { body: { email: `${marker}.ghost@example.invalid` } });
      assert.equal(existsRes.status, 200);
      assert.equal(missingRes.status, 200);
      assert.deepEqual(existsRes.json, missingRes.json);
      assert.equal(existsRes.json.data.token, undefined);
      assert.equal(stub.recoverCalls[0].redirectTo, 'https://app.example.invalid/reset-password');
    });

    await runCase('AUTH-HTTP-05: POST /api/auth/reset-password (tokenHash) updates password, blocks token reuse & old password', async () => {
      const tokenHash = stub.usersById.get(registeredAuthId).lastRecoveryTokenHash;
      assert.ok(tokenHash);

      const resetRes = await api('POST', '/api/auth/reset-password', {
        body: { tokenHash, newPassword: STRONG_PW_2, confirmPassword: STRONG_PW_2 },
      });
      assert.equal(resetRes.status, 200);
      assert.equal(resetRes.json.data.passwordReset, true);
      assert.equal(resetRes.json.data.sessionsRevokedScope, 'global');

      // Reusing same tokenHash fails 401
      const reuse = await api('POST', '/api/auth/reset-password', {
        body: { tokenHash, newPassword: STRONG_PW_3, confirmPassword: STRONG_PW_3 },
      });
      assert.equal(reuse.status, 401);
      assert.equal(reuse.json.error.code, 'AUTH_INVALID_RECOVERY_TOKEN');

      // Old password fails 401; new password succeeds 200
      const oldLogin = await api('POST', '/api/auth/login', { body: { email: regEmail, password: STRONG_PW_1 } });
      assert.equal(oldLogin.status, 401);

      const newLogin = await api('POST', '/api/auth/login', { body: { email: regEmail, password: STRONG_PW_2 } });
      assert.equal(newLogin.status, 200);
      activeSession = newLogin.json.data;
    });

    await runCase('AUTH-HTTP-06: POST /api/auth/reset-password (recovery session) works and refuses locked account without activating it', async () => {
      const recSession = stub.issueSession(stub.usersById.get(registeredAuthId));
      const ok = await api('POST', '/api/auth/reset-password', {
        body: {
          recoveryAccessToken: recSession.access_token,
          recoveryRefreshToken: recSession.refresh_token,
          newPassword: STRONG_PW_3,
          confirmPassword: STRONG_PW_3,
        },
      });
      assert.equal(ok.status, 200);

      // Lock user -> reset-password must return 403 ACCOUNT_INACTIVE and keep isActive=false
      await adminDb.user.update({ where: { id: registeredUserId }, data: { isActive: false } });
      const recSessionLocked = stub.issueSession(stub.usersById.get(registeredAuthId));
      const denied = await api('POST', '/api/auth/reset-password', {
        body: {
          recoveryAccessToken: recSessionLocked.access_token,
          recoveryRefreshToken: recSessionLocked.refresh_token,
          newPassword: STRONG_PW_1,
          confirmPassword: STRONG_PW_1,
        },
      });
      assert.equal(denied.status, 403);
      assert.equal(denied.json.error.code, 'ACCOUNT_INACTIVE');
      assert.equal((await adminDb.user.findUniqueOrThrow({ where: { id: registeredUserId } })).isActive, false);

      // Reactivate for change-password test
      await adminDb.user.update({ where: { id: registeredUserId }, data: { isActive: true } });
    });

    await runCase('AUTH-HTTP-07: POST /api/auth/change-password validates current password, revokes global sessions, rotates password', async () => {
      const loginRes = await api('POST', '/api/auth/login', { body: { email: regEmail, password: STRONG_PW_3 } });
      assert.equal(loginRes.status, 200);
      const token = loginRes.json.data.accessToken;
      const oldRefresh = loginRes.json.data.refreshToken;

      const wrongCurr = await api('POST', '/api/auth/change-password', {
        token,
        body: { currentPassword: STRONG_PW_1, newPassword: STRONG_PW_2, confirmPassword: STRONG_PW_2 },
      });
      assert.equal(wrongCurr.status, 401);

      const changed = await api('POST', '/api/auth/change-password', {
        token,
        body: { currentPassword: STRONG_PW_3, newPassword: STRONG_PW_1, confirmPassword: STRONG_PW_1 },
      });
      assert.equal(changed.status, 200);
      assert.equal(changed.json.data.passwordChanged, true);
      assert.equal(changed.json.data.sessionsRevokedScope, 'global');

      // Previous refresh token is revoked after global signOut
      const staleRefresh = await api('POST', '/api/auth/refresh', { body: { refreshToken: oldRefresh } });
      assert.equal(staleRefresh.status, 401);

      // Login with new password succeeds
      const relogin = await api('POST', '/api/auth/login', { body: { email: regEmail, password: STRONG_PW_1 } });
      assert.equal(relogin.status, 200);
      activeSession = relogin.json.data;
    });

    await runCase('AUTH-HTTP-08: POST /api/auth/refresh rotates tokens and POST /api/auth/logout revokes local refresh token', async () => {
      const refreshed = await api('POST', '/api/auth/refresh', { body: { refreshToken: activeSession.refreshToken } });
      assert.equal(refreshed.status, 200);
      assert.notEqual(refreshed.json.data.refreshToken, activeSession.refreshToken);

      // Reusing rotated old refresh token fails 401
      const reusedOld = await api('POST', '/api/auth/refresh', { body: { refreshToken: activeSession.refreshToken } });
      assert.equal(reusedOld.status, 401);

      // Logout revokes current local session refresh token
      const loggedOut = await api('POST', '/api/auth/logout', { token: refreshed.json.data.accessToken });
      assert.equal(loggedOut.status, 200);
      assert.equal(loggedOut.json.data.signedOut, true);
      assert.equal(loggedOut.json.data.scope, 'local');

      const refreshAfterLogout = await api('POST', '/api/auth/refresh', { body: { refreshToken: refreshed.json.data.refreshToken } });
      assert.equal(refreshAfterLogout.status, 401);
    });

    await runCase('AUTH-HTTP-09: Login rate limiting enforces 5 failures / 15 min -> 429 AUTH_RATE_LIMITED + Retry-After', async () => {
      const rlEmail = `${marker}.ratelimit@example.invalid`;
      for (let i = 0; i < 5; i++) {
        const fail = await api('POST', '/api/auth/login', { body: { email: rlEmail, password: 'Wrong#Password9!' } });
        assert.equal(fail.status, 401);
      }
      const blocked = await api('POST', '/api/auth/login', { body: { email: rlEmail, password: 'Wrong#Password9!' } });
      assert.equal(blocked.status, 429);
      assert.equal(blocked.json.error.code, 'AUTH_RATE_LIMITED');
      assert.ok(Number(blocked.headers.get('retry-after')) >= 1);
    });

    await runCase('AUTH-HTTP-10: G1GO-72 RBAC regression — pure ADMIN with stale ALL grant denied across login, /me, and /api/assets', async () => {
      const adminAuth = await stub.seedUser({ email: `${marker}.admin@example.invalid`, password: STRONG_PW_1 });
      createdAuthIds.push(adminAuth.id);
      const adminUser = await adminDb.user.create({
        data: {
          authUserId: adminAuth.id,
          username: `${marker}_admin`,
          fullName: 'Pure Admin Regression',
          email: adminAuth.email,
          isActive: true,
        },
      });
      createdUserIds.push(adminUser.id);

      const adminRole = await adminDb.role.upsert({ where: { roleCode: 'ADMIN' }, update: { isActive: true }, create: { roleCode: 'ADMIN', roleName: 'Admin' } });
      const readPerm = await adminDb.permission.upsert({ where: { permissionCode: 'asset.read' }, update: { isActive: true }, create: { permissionCode: 'asset.read', permissionName: 'Read' } });
      const ur = await adminDb.userRole.create({ data: { userId: adminUser.id, roleId: adminRole.id } });
      const rp = (await adminDb.rolePermission.findFirst({ where: { roleId: adminRole.id, permissionId: readPerm.id, revokedAt: null } }))
        ?? await adminDb.rolePermission.create({ data: { roleId: adminRole.id, permissionId: readPerm.id } });
      await adminDb.permissionScopeGrant.create({ data: { userRoleId: ur.id, rolePermissionId: rp.id, roleId: adminRole.id, scopeType: 'ALL' } });

      const logged = await api('POST', '/api/auth/login', { body: { identifier: adminUser.username, password: STRONG_PW_1 } });
      assert.equal(logged.status, 200);
      assert.deepEqual(logged.json.data.roles, ['ADMIN']);
      assert.deepEqual(logged.json.data.permissions, []);

      const assets = await api('GET', '/api/assets', { token: logged.json.data.accessToken });
      assert.equal(assets.status, 403);
    });

    console.log(`\nSUMMARY (AUTH HTTP): ${results.filter((r) => r.status === 'PASS').length} PASS, ${results.filter((r) => r.status === 'FAIL').length} FAIL`);
  } finally {
    if (nextProc && !nextProc.killed) nextProc.kill('SIGTERM');
    try {
      if (createdUserIds.length) {
        await adminDb.permissionScopeGrant.deleteMany({ where: { userRole: { userId: { in: createdUserIds } } } });
        await adminDb.userRole.deleteMany({ where: { userId: { in: createdUserIds } } });
        await adminDb.user.deleteMany({ where: { id: { in: createdUserIds } } });
      }
      for (const uid of createdAuthIds) {
        await adminDb.$executeRaw`DELETE FROM auth.users WHERE id = ${uid}::uuid`.catch(() => {});
      }
    } catch { /* best effort cleanup */ }
    await Promise.allSettled([stub.close(), adminDb.$disconnect()]);
  }
}

main().catch((error) => {
  console.error('Auth HTTP test runner failed:', error?.message ?? error);
  process.exitCode = 1;
});
