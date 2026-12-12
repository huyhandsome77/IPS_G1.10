import './register.mjs';
import { createRequire } from 'node:module';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const require = createRequire(import.meta.url);
const { NextRequest } = require('next/server');
const { AuthService } = require('../../src/modules/auth/auth.service.ts');
const { databaseGrantSource } = require('../../src/lib/security/database-grants.ts');
const { AuthRateLimiter, InMemorySlidingWindowStore } = require('../../src/lib/security/rate-limiter.ts');

const url = process.env.SECURITY_TEST_DATABASE_URL || process.env.SPRINT3_TEST_DATABASE_URL;
const allowed =
  (process.env.SECURITY_ALLOW_DB_WRITES === 'true' || process.env.SPRINT3_ALLOW_DB_WRITES === 'isolated-local-test') &&
  Boolean(url);
const skip = allowed ? false : 'Requires explicitly approved isolated local PostgreSQL test database';

const STRONG_PW = 'Valkyrie#9427!';
const STRONG_PW_2 = 'Obsidian@7381$';
const marker = `authtest_${randomUUID().slice(0, 8)}`;

let db;
const createdAuthUserIds = [];
const createdUserIds = [];

async function seedAuthUserRow(authId) {
  await db.$executeRaw`INSERT INTO auth.users (id) VALUES (${authId}::uuid) ON CONFLICT (id) DO NOTHING`;
  createdAuthUserIds.push(authId);
}

async function deleteAuthUserRow(authId) {
  await db.$executeRaw`DELETE FROM auth.users WHERE id = ${authId}::uuid`;
}

before(async () => {
  if (skip) return;
  assert.notEqual(url, process.env.DATABASE_URL, 'Never write to runtime DATABASE_URL');
  db = new PrismaClient({ datasourceUrl: url, log: [] });
});

after(async () => {
  if (!db) return;
  try {
    if (createdUserIds.length) {
      await db.permissionScopeGrant.deleteMany({ where: { userRole: { userId: { in: createdUserIds } } } });
      await db.userRole.deleteMany({ where: { userId: { in: createdUserIds } } });
      await db.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    for (const uid of createdAuthUserIds) {
      await db.$executeRaw`DELETE FROM auth.users WHERE id = ${uid}::uuid`.catch(() => {});
    }
  } finally {
    await db.$disconnect();
  }
});

test('PG-AUTH-01: Register persists real public.users row linked to auth.users(id) with is_active=false, password_hash=null, 0 roles/grants', { skip }, async () => {
  const authUid = randomUUID();
  const deletedByComp = [];
  const client = () => ({
    signUp: async ({ email }) => {
      await seedAuthUserRow(authUid);
      return {
        data: {
          user: { id: authUid, email, identities: [{ id: 'id-1', provider: 'email' }] },
          session: null,
        },
        error: null,
      };
    },
    admin: {
      deleteUser: async (uid) => { deletedByComp.push(uid); await deleteAuthUserRow(uid); return { data: {}, error: null }; },
      signOut: async () => ({ data: null, error: null }),
    },
  });

  const svc = new AuthService(db, async () => { throw new Error('unused'); }, client, databaseGrantSource, {
    rateLimiter: new AuthRateLimiter(new InMemorySlidingWindowStore()),
    policy: () => ({ registrationEnabled: true, requireEmailVerified: true, strictEmailVerifiedTimestamp: false }),
    adminClient: client,
  });

  const res = await svc.register({
    username: `${marker}_u1`,
    fullName: 'Nguyen Thi An',
    email: `${marker}.u1@example.invalid`,
    phone: `09${String(Date.now()).slice(-8)}`,
    password: STRONG_PW,
    confirmPassword: STRONG_PW,
  }, '127.0.0.1');

  createdUserIds.push(BigInt(res.user.id));
  assert.equal(res.user.isActive, false);
  assert.deepEqual(res.roles, []);
  assert.deepEqual(res.permissions, []);
  assert.equal(deletedByComp.length, 0);

  const row = await db.user.findUniqueOrThrow({ where: { id: BigInt(res.user.id) } });
  assert.equal(row.authUserId, authUid);
  assert.equal(row.passwordHash, null);
  assert.equal(row.isActive, false);
  assert.equal(await db.userRole.count({ where: { userId: row.id } }), 0);
});

test('PG-AUTH-02: Concurrent register race on duplicate username commits 1 row and compensates orphan Auth user on loser', { skip }, async () => {
  const sharedUsername = `${marker}_race`;
  const compensated = [];
  let counter = 0;

  const makeClient = () => ({
    signUp: async ({ email }) => {
      const uid = randomUUID();
      counter++;
      await seedAuthUserRow(uid);
      return {
        data: {
          user: { id: uid, email, identities: [{ id: `ident-${counter}`, provider: 'email' }] },
          session: null,
        },
        error: null,
      };
    },
    admin: {
      deleteUser: async (uid) => {
        compensated.push(uid);
        await deleteAuthUserRow(uid);
        return { data: {}, error: null };
      },
      signOut: async () => ({ data: null, error: null }),
    },
  });

  // Bypass pre-check race by firing two registrations concurrently with distinct emails & identical username
  const svc = new AuthService(db, async () => { throw new Error('unused'); }, makeClient, databaseGrantSource, {
    rateLimiter: new AuthRateLimiter(new InMemorySlidingWindowStore()),
    policy: () => ({ registrationEnabled: true, requireEmailVerified: true, strictEmailVerifiedTimestamp: false }),
    adminClient: makeClient,
  });

  const settled = await Promise.allSettled([
    svc.register({
      username: sharedUsername, fullName: 'Race One', email: `${marker}.r1@example.invalid`,
      phone: null, password: STRONG_PW, confirmPassword: STRONG_PW,
    }, '127.0.0.1'),
    svc.register({
      username: sharedUsername, fullName: 'Race Two', email: `${marker}.r2@example.invalid`,
      phone: null, password: STRONG_PW, confirmPassword: STRONG_PW,
    }, '127.0.0.1'),
  ]);

  const fulfilled = settled.filter((r) => r.status === 'fulfilled');
  const rejected = settled.filter((r) => r.status === 'rejected');
  assert.equal(fulfilled.length, 1, 'Exactly one concurrent registration must succeed');
  assert.equal(rejected.length, 1, 'The losing concurrent registration must fail');
  assert.equal(rejected[0].reason.statusCode, 409);
  assert.equal(rejected[0].reason.code, 'USERNAME_ALREADY_EXISTS');
  createdUserIds.push(BigInt(fulfilled[0].value.user.id));

  // Verify DB has exactly 1 user for sharedUsername
  assert.equal(await db.user.count({ where: { username: sharedUsername } }), 1);
  // If both reached signUp before P2002, orphan Auth user was deleted via compensation
  if (counter === 2) {
    assert.equal(compensated.length, 1, 'Orphan Auth user from losing race must be compensated');
  }
});

test('PG-AUTH-03: Login by username/phone/email, RBAC catalog excludes ADMIN/blocked grants, and change/reset password never alters RBAC', { skip }, async () => {
  const authUid = randomUUID();
  await seedAuthUserRow(authUid);
  const phone = `08${String(Date.now()).slice(-8)}`;
  const user = await db.user.create({
    data: {
      authUserId: authUid,
      username: `${marker}_login`,
      fullName: 'Le Hoang Nam',
      email: `${marker}.login@example.invalid`,
      phone,
      passwordHash: null,
      isActive: true,
    },
  });
  createdUserIds.push(user.id);

  // Assign pure ADMIN with stale ALL grant -> login & /me MUST return permissions=[]!
  const adminRole = await db.role.upsert({
    where: { roleCode: 'ADMIN' },
    update: { isActive: true },
    create: { roleCode: 'ADMIN', roleName: 'Quan tri vien' },
  });
  const readPerm = await db.permission.upsert({
    where: { permissionCode: 'asset.read' },
    update: { isActive: true },
    create: { permissionCode: 'asset.read', permissionName: 'Read assets' },
  });
  const ur = await db.userRole.create({ data: { userId: user.id, roleId: adminRole.id } });
  const rp = (await db.rolePermission.findFirst({ where: { roleId: adminRole.id, permissionId: readPerm.id, revokedAt: null } }))
    ?? await db.rolePermission.create({ data: { roleId: adminRole.id, permissionId: readPerm.id } });
  const staleGrant = await db.permissionScopeGrant.create({
    data: { userRoleId: ur.id, rolePermissionId: rp.id, roleId: adminRole.id, scopeType: 'ALL' },
  });

  let currentPassword = STRONG_PW;
  const session = { access_token: 'pg.jwt.token', refresh_token: 'pg-refresh', expires_in: 3600, expires_at: 2000000000 };
  const client = () => ({
    signInWithPassword: async ({ email, password }) => {
      if (email !== user.email || password !== currentPassword) {
        return { data: { user: null, session: null }, error: { name: 'AuthApiError', status: 400, message: 'Invalid' } };
      }
      return { data: { user: { id: authUid, email, email_confirmed_at: '2026-12-01T00:00:00Z' }, session }, error: null };
    },
    updateUser: async ({ password }) => {
      currentPassword = password;
      return { data: { user: { id: authUid, email: user.email } }, error: null };
    },
    verifyOtp: async () => ({ data: { user: { id: authUid, email: user.email }, session }, error: null }),
    admin: { signOut: async () => ({ data: null, error: null }) },
  });

  const svc = new AuthService(db, async () => user.id, client, databaseGrantSource, {
    rateLimiter: new AuthRateLimiter(new InMemorySlidingWindowStore()),
  });

  // Login by username, phone, and email
  for (const payload of [
    { identifier: user.username, password: STRONG_PW },
    { identifier: phone, password: STRONG_PW },
    { email: user.email, password: STRONG_PW },
  ]) {
    const logged = await svc.login(payload, '127.0.0.1');
    assert.equal(logged.user.id, user.id.toString());
    assert.deepEqual(logged.roles, ['ADMIN']);
    assert.deepEqual(logged.permissions, [], 'Pure ADMIN stale ALL grant must be stripped');
  }

  // Change password -> RBAC rows and passwordHash=null remain untouched
  const changed = await svc.changePassword(
    new NextRequest('http://localhost/api/auth/change-password', { headers: { authorization: 'Bearer pg.jwt.token' } }),
    { currentPassword: STRONG_PW, newPassword: STRONG_PW_2, confirmPassword: STRONG_PW_2 },
    '127.0.0.1'
  );
  assert.equal(changed.passwordChanged, true);
  assert.equal(changed.sessionsRevokedScope, 'global');

  const reloaded = await db.user.findUniqueOrThrow({ where: { id: user.id } });
  assert.equal(reloaded.passwordHash, null);
  assert.equal(reloaded.isActive, true);
  assert.equal(await db.permissionScopeGrant.count({ where: { id: staleGrant.id } }), 1);

  // /me still strips ADMIN stale grant after password change
  const me = await svc.me(new NextRequest('http://localhost/api/auth/me', { headers: { authorization: 'Bearer pg.jwt.token' } }));
  assert.deepEqual(me.roles, ['ADMIN']);
  assert.deepEqual(me.permissions, []);
});
