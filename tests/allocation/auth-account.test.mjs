import './register.mjs';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AuthApiError, AuthRetryableFetchError } from '@supabase/auth-js';
import { Prisma } from '@prisma/client';

const require = createRequire(import.meta.url);
const { NextRequest } = require('next/server');
const { validatePasswordPolicy } = require('../../src/lib/security/password-policy.ts');
const {
  AuthRateLimiter,
  InMemorySlidingWindowStore,
  extractClientIp,
} = require('../../src/lib/security/rate-limiter.ts');
const { resolvePasswordResetRedirectUrl, authPolicyConfig } = require('../../src/lib/security/supabase.ts');
const { AuthService } = require('../../src/modules/auth/auth.service.ts');
const { createAuthController } = require('../../src/modules/auth/auth.controller.ts');

const STRONG_PW = 'Valkyrie#9427!';
const STRONG_PW_2 = 'Obsidian@7381$';
const AUTH_UUID_1 = '00000000-0000-4000-8000-000000000101';
const AUTH_UUID_2 = '00000000-0000-4000-8000-000000000102';

function makeRequest(path, body, headers = {}) {
  return new NextRequest(`http://localhost/api/auth/${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      'content-type': 'application/json',
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

function createAuthHarness(overrides = {}) {
  const calls = [];
  const state = {
    users: new Map(),
    rolesByUserId: new Map(),
    grantsByUserId: new Map(),
    nextId: 100n,
    signUpUser: {
      id: AUTH_UUID_1,
      email: 'alice@example.invalid',
      identities: [{ id: 'ident-1', provider: 'email' }],
    },
    signUpSession: null,
    signUpError: null,
    signInUser: {
      id: AUTH_UUID_1,
      email: 'alice@example.invalid',
      email_confirmed_at: '2026-12-01T00:00:00Z',
    },
    signInSession: {
      access_token: 'hdr.payload.sig1',
      refresh_token: 'refresh-1',
      expires_in: 3600,
      expires_at: 2000000000,
    },
    signInError: null,
    recoverError: null,
    verifyOtpSession: {
      access_token: 'hdr.recovery.sig',
      refresh_token: 'recovery-refresh',
      expires_in: 600,
      expires_at: 2000000000,
    },
    verifyOtpUser: { id: AUTH_UUID_1, email: 'alice@example.invalid' },
    verifyOtpError: null,
    updateUserError: null,
    deleteUserError: null,
    signOutError: null,
    createDbError: null,
    ...overrides,
  };

  const db = {
    user: {
      findFirst: async ({ where }) => {
        const rows = [...state.users.values()];
        for (const u of rows) {
          if (where.id !== undefined) {
            if (u.id === where.id && (where.isActive === undefined || u.isActive === where.isActive)) return u;
            continue;
          }
          if (where.authUserId !== undefined) {
            if (u.authUserId === where.authUserId) return u;
            continue;
          }
          if (where.username !== undefined && u.username === where.username) return u;
          if (where.OR) {
            for (const cond of where.OR) {
              if (cond.username && u.username === cond.username) return u;
              if (cond.phone && u.phone === cond.phone) return u;
              if (cond.email?.equals && u.email.toLowerCase() === cond.email.equals.toLowerCase()) return u;
            }
          }
        }
        return null;
      },
      findUnique: async ({ where }) => {
        for (const u of state.users.values()) {
          if (where.authUserId && u.authUserId === where.authUserId) return u;
          if (where.id && u.id === where.id) return u;
        }
        return null;
      },
      create: async ({ data }) => {
        calls.push(['db.user.create', { ...data }]);
        if (state.createDbError) throw state.createDbError;
        const row = { id: state.nextId++, departmentId: null, ...data };
        state.users.set(row.id, row);
        return row;
      },
    },
    userRole: {
      findMany: async ({ where }) => {
        const codes = state.rolesByUserId.get(where.userId) ?? [];
        return codes.map((roleCode) => ({ role: { roleCode } }));
      },
    },
    department: {
      findMany: async () => [{ id: 3n, isActive: true }],
    },
  };

  const clientFactory = () => ({
    signUp: async (payload) => {
      calls.push(['supabase.signUp', { email: payload.email, data: payload.options?.data }]);
      if (state.signUpError) return { data: { user: null, session: null }, error: state.signUpError };
      return { data: { user: state.signUpUser, session: state.signUpSession }, error: null };
    },
    signInWithPassword: async (payload) => {
      calls.push(['supabase.signInWithPassword', { email: payload.email }]);
      if (state.signInError) return { data: { user: null, session: null }, error: state.signInError };
      return { data: { user: state.signInUser, session: state.signInSession }, error: null };
    },
    refreshSession: async (payload) => {
      calls.push(['supabase.refreshSession', payload]);
      if (state.signInError) return { data: { user: null, session: null }, error: state.signInError };
      return { data: { user: state.signInUser, session: state.signInSession }, error: null };
    },
    resetPasswordForEmail: async (email, options) => {
      calls.push(['supabase.resetPasswordForEmail', { email, redirectTo: options?.redirectTo }]);
      return { data: {}, error: state.recoverError };
    },
    verifyOtp: async (params) => {
      calls.push(['supabase.verifyOtp', { type: params.type, hasTokenHash: Boolean(params.token_hash) }]);
      if (state.verifyOtpError) return { data: { user: null, session: null }, error: state.verifyOtpError };
      return { data: { user: state.verifyOtpUser, session: state.verifyOtpSession }, error: null };
    },
    setSession: async (params) => {
      calls.push(['supabase.setSession', { hasAccess: Boolean(params.access_token) }]);
      return {
        data: {
          user: state.verifyOtpUser,
          session: { access_token: params.access_token, refresh_token: params.refresh_token },
        },
        error: null,
      };
    },
    updateUser: async (attrs) => {
      calls.push(['supabase.updateUser', { passwordChanged: Boolean(attrs.password) }]);
      return { data: { user: state.verifyOtpUser }, error: state.updateUserError };
    },
    admin: {
      signOut: async (jwt, scope) => {
        calls.push(['supabase.admin.signOut', { hasJwt: Boolean(jwt), scope }]);
        return { data: null, error: state.signOutError };
      },
      deleteUser: async (uid) => {
        calls.push(['supabase.admin.deleteUser', uid]);
        return { data: { user: null }, error: state.deleteUserError };
      },
    },
  });

  const grants = {
    load: async (_db, userId, permission) =>
      (state.grantsByUserId.get(userId) ?? []).filter((g) => g.permission === permission),
    loadAll: async (_db, userId, permissions) =>
      (state.grantsByUserId.get(userId) ?? []).filter((g) => permissions.includes(g.permission)),
  };

  const authenticate = async (req) => {
    const auth = req.headers.get('authorization');
    if (!auth?.startsWith('Bearer ')) {
      const { UnauthorizedError } = require('../../src/lib/errors.ts');
      throw new UnauthorizedError('A Bearer access token is required.', 'AUTH_REQUIRED');
    }
    const active = [...state.users.values()].find((u) => u.authUserId === state.signInUser?.id && u.isActive);
    if (!active) {
      const { UnauthorizedError } = require('../../src/lib/errors.ts');
      throw new UnauthorizedError('Active internal user mapping is required.', 'AUTH_REQUIRED');
    }
    return active.id;
  };

  const identity = {
    verify: async () => ({ subject: state.verifyOtpUser?.id ?? AUTH_UUID_1 }),
  };

  const rateLimiter = new AuthRateLimiter(new InMemorySlidingWindowStore());
  const service = new AuthService(db, authenticate, clientFactory, grants, {
    rateLimiter,
    policy: () => ({
      registrationEnabled: overrides.registrationEnabled ?? true,
      requireEmailVerified: overrides.requireEmailVerified ?? true,
      strictEmailVerifiedTimestamp: overrides.strictEmailVerifiedTimestamp ?? false,
    }),
    redirectUrl: overrides.redirectUrl ?? (() => 'https://app.example.invalid/reset-password'),
    adminClient: overrides.disableAdminClient ? () => null : clientFactory,
    identity: overrides.identity ?? identity,
  });

  return { state, calls, db, service, controller: createAuthController(service), rateLimiter };
}

test('AUTH-01: Shared password policy enforces length, complexity, whitespace, denylist, and personal info', () => {
  assert.equal(validatePasswordPolicy(STRONG_PW, { username: 'alice', email: 'alice@example.invalid', fullName: 'Nguyễn Minh', phone: '0901234567' }).valid, true);
  for (const weak of [
    'Sh0rt!',                     // too short
    'A'.repeat(65) + 'a1!',       // too long
    'alllower123!',               // missing uppercase
    'ALLUPPER123!',               // missing lowercase
    'NoDigitsHere!',              // missing digit
    'NoSpecialChar123',           // missing special
    'Has Space123!',              // whitespace
    'P@ssw0rd1!',                 // common password
    'Admin@1234',                 // common password
  ]) {
    assert.equal(validatePasswordPolicy(weak).valid, false, `Expected weak password rejected: ${weak}`);
  }
  assert.equal(validatePasswordPolicy('Alice#9427!', { username: 'alice.ops' }).valid, false, 'Must reject username substring');
  assert.equal(validatePasswordPolicy('Nguyen#9427!', { fullName: 'Nguyễn Văn Bảo' }).valid, false, 'Must reject diacritic-folded name');
  assert.equal(validatePasswordPolicy('X#0901234567!', { phone: '+84 901 234 567' }).valid, false, 'Must reject phone digits');
});

test('AUTH-02: Register disabled by default unless AUTH_REGISTRATION_ENABLED=true', async () => {
  assert.equal(authPolicyConfig({}).registrationEnabled, false);
  const h = createAuthHarness({ registrationEnabled: false });
  const res = await h.controller.register(makeRequest('register', {
    username: 'new.user',
    fullName: 'New User',
    email: 'new.user@example.invalid',
    password: STRONG_PW,
    confirmPassword: STRONG_PW,
  }));
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error.code, 'REGISTRATION_DISABLED');
  assert.equal(h.calls.length, 0);
});

test('AUTH-03: Register creates inactive internal user linked to UUID with zero roles/permissions/tokens and blocks mass assignment', async () => {
  const h = createAuthHarness();
  for (const extra of [{ role: 'ADMIN' }, { scope: 'ALL' }, { isActive: true }, { status: 'ACTIVE' }, { authUserId: AUTH_UUID_2 }]) {
    const blocked = await h.controller.register(makeRequest('register', {
      username: 'new.user',
      fullName: 'New User',
      email: 'new.user@example.invalid',
      password: STRONG_PW,
      confirmPassword: STRONG_PW,
      ...extra,
    }));
    assert.equal(blocked.status, 400, `Mass assignment field rejected: ${Object.keys(extra).join(',')}`);
  }

  const mismatch = await h.controller.register(makeRequest('register', {
    username: 'new.user',
    fullName: 'New User',
    email: 'new.user@example.invalid',
    password: STRONG_PW,
    confirmPassword: STRONG_PW_2,
  }));
  assert.equal(mismatch.status, 400);

  const ok = await h.controller.register(makeRequest('register', {
    username: '  NV.New_User  ',
    fullName: 'Tran Bao Minh',
    email: '  New.User@Example.Invalid ',
    phone: '090 123 4567',
    password: STRONG_PW,
    confirmPassword: STRONG_PW,
  }));
  assert.equal(ok.status, 201);
  const body = await ok.json();
  assert.equal(body.data.user.username, 'nv.new_user');
  assert.equal(body.data.user.email, 'new.user@example.invalid');
  assert.equal(body.data.user.phone, '0901234567');
  assert.equal(body.data.user.isActive, false);
  assert.deepEqual(body.data.roles, []);
  assert.deepEqual(body.data.permissions, []);
  assert.equal(body.data.accessToken, undefined);
  assert.equal(body.data.refreshToken, undefined);

  const createdRow = [...h.state.users.values()][0];
  assert.equal(createdRow.authUserId, AUTH_UUID_1);
  assert.equal(createdRow.passwordHash, null);
  assert.equal(createdRow.isActive, false);
});

test('AUTH-04: Register detects duplicate username/email/phone and NEVER deletes pre-existing Auth user (identities=[])', async () => {
  const h = createAuthHarness();
  h.state.users.set(1n, {
    id: 1n, authUserId: AUTH_UUID_2, username: 'taken.user', fullName: 'Taken',
    email: 'taken@example.invalid', phone: '0911222333', isActive: true,
  });

  for (const [payload, expectedCode] of [
    [{ username: 'TAKEN.USER', fullName: 'A B', email: 'fresh1@example.invalid', password: STRONG_PW, confirmPassword: STRONG_PW }, 'USERNAME_ALREADY_EXISTS'],
    [{ username: 'fresh1', fullName: 'A B', email: 'TAKEN@EXAMPLE.INVALID', password: STRONG_PW, confirmPassword: STRONG_PW }, 'EMAIL_ALREADY_EXISTS'],
    [{ username: 'fresh2', fullName: 'A B', email: 'fresh2@example.invalid', phone: '0911-222-333', password: STRONG_PW, confirmPassword: STRONG_PW }, 'PHONE_ALREADY_EXISTS'],
  ]) {
    const res = await h.controller.register(makeRequest('register', payload));
    assert.equal(res.status, 409);
    assert.equal((await res.json()).error.code, expectedCode);
  }
  assert.equal(h.calls.length, 0, 'Pre-check must catch duplicates before calling Supabase signUp');

  // Supabase obfuscated existing user (identities: []) -> 409 and MUST NOT call admin.deleteUser!
  const hExisting = createAuthHarness({
    signUpUser: { id: AUTH_UUID_2, email: 'ghost@example.invalid', identities: [] },
  });
  const dupAuth = await hExisting.controller.register(makeRequest('register', {
    username: 'ghost.user', fullName: 'Ghost User', email: 'ghost@example.invalid',
    password: STRONG_PW, confirmPassword: STRONG_PW,
  }));
  assert.equal(dupAuth.status, 409);
  assert.equal((await dupAuth.json()).error.code, 'EMAIL_ALREADY_EXISTS');
  assert.equal(hExisting.calls.some(([name]) => name === 'supabase.admin.deleteUser'), false, 'Must NEVER delete pre-existing Auth user');
});

test('AUTH-05: Register compensates newly created Auth user when Prisma create fails', async () => {
  const p2002 = new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002', clientVersion: '6.19.3', meta: { target: ['username'] },
  });
  const h = createAuthHarness({ createDbError: p2002 });
  const res = await h.controller.register(makeRequest('register', {
    username: 'race.user', fullName: 'Race User', email: 'race@example.invalid',
    password: STRONG_PW, confirmPassword: STRONG_PW,
  }));
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error.code, 'USERNAME_ALREADY_EXISTS');
  assert.deepEqual(h.calls.find(([name]) => name === 'supabase.admin.deleteUser'), ['supabase.admin.deleteUser', AUTH_UUID_1]);
});

test('AUTH-06: Login supports email, username, phone; enforces anti-enumeration, email verification, inactive rejection & rate limit', async () => {
  const h = createAuthHarness();
  h.state.users.set(15n, {
    id: 15n, authUserId: AUTH_UUID_1, username: 'nvqlts.ops', fullName: 'Ops User',
    email: 'alice@example.invalid', phone: '0909888777', departmentId: 3n, isActive: true,
  });
  h.state.rolesByUserId.set(15n, ['ADMIN', 'NVQLTS']);
  h.state.grantsByUserId.set(15n, [
    { roleCode: 'ADMIN', permission: 'asset.read', scope: 'ALL' },                            // stripped!
    { roleCode: 'NVQLTS', permission: 'asset.read', scope: 'DEPARTMENT', departmentId: 3n },  // kept!
    { roleCode: 'NVQLTS', permission: 'asset.update', scope: 'ALL' },                         // BLOCKED -> stripped!
  ]);

  for (const loginPayload of [
    { email: 'alice@example.invalid', password: STRONG_PW },
    { identifier: 'NVQLTS.OPS', password: STRONG_PW },
    { identifier: '0909-888-777', password: STRONG_PW },
  ]) {
    const res = await h.controller.login(makeRequest('login', loginPayload));
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(body.data.roles, ['ADMIN', 'NVQLTS']);
    assert.deepEqual(body.data.permissions, [{ permission: 'asset.read', scopes: [{ type: 'DEPARTMENT', departmentId: '3' }] }]);
    assert.equal(body.data.user.passwordHash, undefined);
  }

  // Unverified email -> 403 EMAIL_NOT_VERIFIED + orphan session revoked
  h.state.signInUser = { id: AUTH_UUID_1, email: 'alice@example.invalid', email_confirmed_at: null };
  const unverified = await h.controller.login(makeRequest('login', { email: 'alice@example.invalid', password: STRONG_PW }));
  assert.equal(unverified.status, 403);
  assert.equal((await unverified.json()).error.code, 'EMAIL_NOT_VERIFIED');
  assert.ok(h.calls.some(([name]) => name === 'supabase.admin.signOut'));

  // Inactive internal user -> 403 ACCOUNT_INACTIVE + orphan session revoked
  h.state.signInUser = { id: AUTH_UUID_1, email: 'alice@example.invalid', email_confirmed_at: '2026-12-01T00:00:00Z' };
  h.state.users.get(15n).isActive = false;
  const inactive = await h.controller.login(makeRequest('login', { identifier: 'nvqlts.ops', password: STRONG_PW }));
  assert.equal(inactive.status, 403);
  assert.equal((await inactive.json()).error.code, 'ACCOUNT_INACTIVE');

  // Unknown username vs wrong password -> IDENTICAL 401 AUTH_INVALID_CREDENTIALS + 5-failure rate limit (429 + Retry-After)
  const hRL = createAuthHarness({
    signInError: new AuthApiError('Invalid login credentials', 400, 'invalid_credentials'),
  });
  hRL.state.users.set(15n, {
    id: 15n, authUserId: AUTH_UUID_1, username: 'victim', fullName: 'Victim',
    email: 'victim@example.invalid', phone: null, departmentId: null, isActive: true,
  });
  const missingBody = await (await hRL.controller.login(makeRequest('login', { identifier: 'does.not.exist', password: 'wrong' }))).json();
  const wrongPwBody = await (await hRL.controller.login(makeRequest('login', { identifier: 'victim', password: 'wrong' }))).json();
  assert.deepEqual(missingBody, wrongPwBody, 'Unknown user and wrong password must return identical error body');

  // 4 more failures alternating username and email hit the 5-attempt threshold on attempt 6 -> 429
  for (let i = 0; i < 4; i++) {
    const payload = i % 2 === 0 ? { email: 'victim@example.invalid', password: 'wrong' } : { identifier: 'victim', password: 'wrong' };
    assert.equal((await hRL.controller.login(makeRequest('login', payload))).status, 401);
  }
  const throttled = await hRL.controller.login(makeRequest('login', { email: 'victim@example.invalid', password: 'wrong' }));
  assert.equal(throttled.status, 429);
  assert.ok(Number(throttled.headers.get('retry-after')) >= 1);
});

test('AUTH-07: Forgot Password enforces server allowlist, anti-enumeration, rate limiting, and rejects client redirectTo', async () => {
  // Redirect URL allowlist validation
  assert.throws(() => resolvePasswordResetRedirectUrl({}), { statusCode: 503, code: 'AUTH_RECOVERY_NOT_CONFIGURED' });
  assert.throws(() => resolvePasswordResetRedirectUrl({
    AUTH_PASSWORD_RESET_REDIRECT_URL: 'https://evil.invalid/steal',
    AUTH_ALLOWED_REDIRECT_ORIGINS: 'https://app.example.invalid',
  }), { statusCode: 503, code: 'AUTH_RECOVERY_NOT_CONFIGURED' });
  assert.equal(resolvePasswordResetRedirectUrl({
    AUTH_PASSWORD_RESET_REDIRECT_URL: 'https://app.example.invalid/reset-password',
    AUTH_ALLOWED_REDIRECT_ORIGINS: 'https://app.example.invalid',
  }), 'https://app.example.invalid/reset-password');

  const h = createAuthHarness();
  // Client cannot supply redirectTo
  const badField = await h.controller.forgotPassword(makeRequest('forgot-password', {
    email: 'alice@example.invalid', redirectTo: 'https://evil.invalid',
  }));
  assert.equal(badField.status, 400);

  const existing = await h.controller.forgotPassword(makeRequest('forgot-password', { email: 'alice@example.invalid' }));
  assert.equal(existing.status, 200);
  const existingBody = await existing.json();

  // Provider 4xx for non-existent user still produces identical 200 body
  h.state.recoverError = new AuthApiError('User not found', 400, 'user_not_found');
  const missing = await h.controller.forgotPassword(makeRequest('forgot-password', { email: 'nobody@example.invalid' }));
  assert.equal(missing.status, 200);
  const missingBody = await missing.json();
  assert.deepEqual(existingBody, missingBody);
  assert.equal(existingBody.data.token, undefined);

  // Per-email rate limit (3 / 15 min) -> 4th attempt returns 429
  h.state.recoverError = null;
  assert.equal((await h.controller.forgotPassword(makeRequest('forgot-password', { email: 'alice@example.invalid' }))).status, 200);
  assert.equal((await h.controller.forgotPassword(makeRequest('forgot-password', { email: 'alice@example.invalid' }))).status, 200);
  const limited = await h.controller.forgotPassword(makeRequest('forgot-password', { email: 'alice@example.invalid' }));
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get('retry-after')) >= 1);
});

test('AUTH-08: Reset Password validates recovery context, rejects locked accounts & plain email/userId, revokes sessions globally', async () => {
  const h = createAuthHarness();
  h.state.users.set(15n, {
    id: 15n, authUserId: AUTH_UUID_1, username: 'alice.ops', fullName: 'Alice Ops',
    email: 'alice@example.invalid', phone: '0901234567', departmentId: 3n, isActive: true,
  });

  // Plain email / userId rejected
  assert.equal((await h.controller.resetPassword(makeRequest('reset-password', {
    email: 'alice@example.invalid', newPassword: STRONG_PW_2, confirmPassword: STRONG_PW_2,
  }))).status, 400);

  // Valid tokenHash flow -> 200 + global signOut
  const okToken = await h.controller.resetPassword(makeRequest('reset-password', {
    tokenHash: 'valid-recovery-token-hash-123456',
    newPassword: STRONG_PW_2,
    confirmPassword: STRONG_PW_2,
  }));
  assert.equal(okToken.status, 200);
  const okBody = await okToken.json();
  assert.equal(okBody.data.passwordReset, true);
  assert.equal(okBody.data.sessionsRevokedScope, 'global');
  assert.ok(h.calls.some(([name, arg]) => name === 'supabase.admin.signOut' && arg.scope === 'global'));

  // Valid recoveryAccessToken + recoveryRefreshToken flow -> 200
  const okSess = await h.controller.resetPassword(makeRequest('reset-password', {
    recoveryAccessToken: 'hdr.recovery.sig',
    recoveryRefreshToken: 'recovery-refresh',
    newPassword: STRONG_PW_2,
    confirmPassword: STRONG_PW_2,
  }));
  assert.equal(okSess.status, 200);

  // Expired/invalid recovery token -> 401 AUTH_INVALID_RECOVERY_TOKEN
  h.state.verifyOtpError = new AuthApiError('Token has expired or is invalid', 403, 'otp_expired');
  const expired = await h.controller.resetPassword(makeRequest('reset-password', {
    tokenHash: 'expired-recovery-token-hash-1234',
    newPassword: STRONG_PW_2,
    confirmPassword: STRONG_PW_2,
  }));
  assert.equal(expired.status, 401);
  assert.equal((await expired.json()).error.code, 'AUTH_INVALID_RECOVERY_TOKEN');

  // Locked account cannot complete reset and stays isActive=false
  h.state.verifyOtpError = null;
  h.state.users.get(15n).isActive = false;
  const locked = await h.controller.resetPassword(makeRequest('reset-password', {
    tokenHash: 'valid-recovery-token-hash-123456',
    newPassword: STRONG_PW_2,
    confirmPassword: STRONG_PW_2,
  }));
  assert.equal(locked.status, 403);
  assert.equal((await locked.json()).error.code, 'ACCOUNT_INACTIVE');
  assert.equal(h.state.users.get(15n).isActive, false);
});

test('AUTH-09: Change Password requires Bearer + reauth, blocks same/weak password, revokes sessions globally', async () => {
  const h = createAuthHarness();
  h.state.users.set(15n, {
    id: 15n, authUserId: AUTH_UUID_1, username: 'alice.ops', fullName: 'Alice Ops',
    email: 'alice@example.invalid', phone: '0901234567', departmentId: 3n, isActive: true,
  });

  // Unauthenticated -> 401
  assert.equal((await h.controller.changePassword(makeRequest('change-password', {
    currentPassword: STRONG_PW, newPassword: STRONG_PW_2, confirmPassword: STRONG_PW_2,
  }))).status, 401);

  // Same password -> 400
  assert.equal((await h.controller.changePassword(makeRequest('change-password', {
    currentPassword: STRONG_PW, newPassword: STRONG_PW, confirmPassword: STRONG_PW,
  }, { authorization: 'Bearer hdr.payload.sig1' }))).status, 400);

  // Personal info in newPassword -> 400 WEAK_PASSWORD
  const personal = await h.controller.changePassword(makeRequest('change-password', {
    currentPassword: STRONG_PW, newPassword: 'Alice#9999!', confirmPassword: 'Alice#9999!',
  }, { authorization: 'Bearer hdr.payload.sig1' }));
  assert.equal(personal.status, 400);
  assert.equal((await personal.json()).error.code, 'WEAK_PASSWORD');

  // Wrong current password -> 401
  h.state.signInError = new AuthApiError('Invalid login credentials', 400, 'invalid_credentials');
  const wrongCurr = await h.controller.changePassword(makeRequest('change-password', {
    currentPassword: 'Wrong#Password1!', newPassword: STRONG_PW_2, confirmPassword: STRONG_PW_2,
  }, { authorization: 'Bearer hdr.payload.sig1' }));
  assert.equal(wrongCurr.status, 401);

  // Valid change password -> 200 + global session revocation
  h.state.signInError = null;
  const ok = await h.controller.changePassword(makeRequest('change-password', {
    currentPassword: STRONG_PW, newPassword: STRONG_PW_2, confirmPassword: STRONG_PW_2,
  }, { authorization: 'Bearer hdr.payload.sig1' }));
  assert.equal(ok.status, 200);
  const body = await ok.json();
  assert.equal(body.data.passwordChanged, true);
  assert.equal(body.data.sessionsRevokedScope, 'global');
  assert.equal(body.data.reauthenticationRequired, true);
  assert.ok(h.calls.some(([name, arg]) => name === 'supabase.admin.signOut' && arg.scope === 'global'));
});

test('AUTH-10: Trusted proxy IP extraction ignores spoofed X-Forwarded-For unless AUTH_TRUSTED_PROXY=true', () => {
  const req = makeRequest('login', { email: 'a@b.invalid', password: 'x' }, {
    'x-forwarded-for': '203.0.113.5, 10.0.0.1',
  });
  assert.equal(extractClientIp(req, {}), 'direct-untrusted');
  assert.equal(extractClientIp(req, { AUTH_TRUSTED_PROXY: 'true', AUTH_TRUSTED_PROXY_HOPS: '2' }), '203.0.113.5');
  assert.equal(extractClientIp(req, { AUTH_TRUSTED_PROXY: 'true', AUTH_TRUSTED_PROXY_HOPS: '1' }), '10.0.0.1');
});

test('AUTH-11: Auth-API Postman collection covers all 8 auth endpoints with zero secrets and fail-closed write guard', () => {
  const raw = readFileSync(new URL('../../postman/Auth-API.postman_collection.json', import.meta.url), 'utf8');
  const col = JSON.parse(raw);
  const paths = col.item.map((item) => item.request.url.raw);
  for (const required of [
    '/api/auth/register',
    '/api/auth/login',
    '/api/auth/forgot-password',
    '/api/auth/reset-password',
    '/api/auth/change-password',
    '/api/auth/refresh',
    '/api/auth/me',
    '/api/auth/logout',
  ]) {
    assert.ok(paths.some((p) => p.includes(required)), `Missing endpoint in Auth-API Postman collection: ${required}`);
  }
  assert.ok(!/eyJhbGciOi|service_role|sb_secret/.test(raw), 'Postman collection must not contain real tokens or secret keys');
  const allowVar = col.variable.find((v) => v.key === 'allowAuthMutation');
  assert.equal(allowVar?.value, 'false', 'allowAuthMutation must default to false (fail-closed)');
});

test('AUTH-12: Provider network/5xx errors map safely to 503 without leaking upstream error message', async () => {
  const h = createAuthHarness({ recoverError: new AuthRetryableFetchError('internal supabase host detail', 503) });
  const res = await h.controller.forgotPassword(makeRequest('forgot-password', { email: 'alice@example.invalid' }));
  assert.equal(res.status, 503);
  const text = await res.text();
  assert.ok(!text.includes('internal supabase host detail'));
});
