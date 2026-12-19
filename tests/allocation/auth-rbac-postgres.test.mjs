import './register.mjs';
import { regressionRuntime } from '../notifications/legacy-regression-runtime.mjs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
const require = createRequire(import.meta.url);
const { databaseGrantSource } = require('../../src/lib/security/database-grants.ts');
const { loadEffectivePermissionCatalog } = require('../../src/lib/security/grants.ts');
const { RbacAllocationPolicy } = require('../../src/modules/asset-allocation/allocation.policy.ts');
const { AllocationService } = require('../../src/modules/asset-allocation/allocation.service.ts');
const { CreateAllocationSchema } = require('../../src/modules/asset-allocation/allocation.schema.ts');
const url = process.env.SECURITY_TEST_DATABASE_URL;
const allowed = process.env.SECURITY_ALLOW_DB_WRITES === 'true' && url;
test('RBAC PostgreSQL: real joins, loadAll/inactive dept, expiry/revoke/inactive user, composite FK, scope CHECK, nullable uniqueness and SEC-H02', {
  skip: !allowed && 'Requires explicitly approved SECURITY_TEST_DATABASE_URL + SECURITY_ALLOW_DB_WRITES=true',
}, async () => {
  assert.notEqual(url, process.env.DATABASE_URL, 'Never write to the runtime database');
  if (process.env.DATABASE_URL) {
    const tuple = raw => { const parsed = new URL(raw); return [parsed.hostname, parsed.port || '5432', parsed.pathname].join('|'); };
    assert.notEqual(tuple(url), tuple(process.env.DATABASE_URL), 'Never write through a URL alias to the runtime database');
  }
  const db = new PrismaClient({ datasourceUrl: url, log: [] });
  const marker = randomUUID().replaceAll('-', '');
  const rollback = new Error('Rollback test-owned fixtures');
  try {
    await assert.rejects(db.$transaction(async tx => {
      const activeDept = await tx.department.create({ data: { departmentCode: 'ACT-' + marker.slice(0, 8), departmentName: 'Active Dept', isActive: true } });
      const inactiveDept = await tx.department.create({ data: { departmentCode: 'INA-' + marker.slice(0, 8), departmentName: 'Inactive Dept', isActive: false } });
      const user = await tx.user.create({ data: { username: 'rbac-' + marker, email: marker + '@example.invalid', fullName: 'RBAC integration fixture', departmentId: activeDept.id } });
      const role = await tx.role.upsert({ where: { roleCode: 'NVQLTS' }, update: { isActive: true }, create: { roleCode: 'NVQLTS', roleName: 'Nhan vien quan ly tai san' } });
      const unknownRole = await tx.role.create({ data: { roleCode: 'TEST_' + marker.toUpperCase(), roleName: 'Unconfirmed role' } });
      const adminRole = await tx.role.upsert({ where: { roleCode: 'ADMIN' }, update: { isActive: true }, create: { roleCode: 'ADMIN', roleName: 'System Admin' } });
      const permission = await tx.permission.upsert({ where: { permissionCode: 'asset.read' }, update: {}, create: { permissionCode: 'asset.read', permissionName: 'Read' } });
      const deliverPerm = await tx.permission.upsert({ where: { permissionCode: 'asset.handover.deliver' }, update: {}, create: { permissionCode: 'asset.handover.deliver', permissionName: 'Deliver' } });
      assert.equal(permission.isActive, true);
      const ensureRolePerm = async (roleId, permissionId) => {
        const existing = await tx.rolePermission.findFirst({ where: { roleId, permissionId } });
        if (existing) {
          return tx.rolePermission.update({ where: { id: existing.id }, data: { isActive: true, revokedAt: null } });
        }
        return tx.rolePermission.create({ data: { roleId, permissionId } });
      };
      const ur = await tx.userRole.create({ data: { userId: user.id, roleId: role.id } });
      const rp = await ensureRolePerm(role.id, permission.id);
      const rpDeliver = await ensureRolePerm(role.id, deliverPerm.id);
      const data = { userRoleId: ur.id, rolePermissionId: rp.id, roleId: role.id, scopeType: 'ALL' };
      const grant = await tx.permissionScopeGrant.create({ data });
      // Stale/invalid grants on ADMIN and unconfirmed roles must be stripped at the role edge.
      const urAdmin = await tx.userRole.create({ data: { userId: user.id, roleId: adminRole.id } });
      const rpAdmin = await ensureRolePerm(adminRole.id, permission.id);
      await tx.permissionScopeGrant.create({ data: { userRoleId: urAdmin.id, rolePermissionId: rpAdmin.id, roleId: adminRole.id, scopeType: 'ALL' } });
      const urUnknown = await tx.userRole.create({ data: { userId: user.id, roleId: unknownRole.id } });
      const rpUnknown = await tx.rolePermission.create({ data: { roleId: unknownRole.id, permissionId: permission.id } });
      await tx.permissionScopeGrant.create({ data: { userRoleId: urUnknown.id, rolePermissionId: rpUnknown.id, roleId: unknownRole.id, scopeType: 'ALL' } });
      assert.deepEqual(await databaseGrantSource.load(tx, user.id, 'asset.read'), [{ permission: 'asset.read', scope: 'ALL', roleCode: 'NVQLTS' }]);
      assert.deepEqual(await databaseGrantSource.loadAll(tx, user.id, ['asset.read', 'asset.create']), [{ permission: 'asset.read', scope: 'ALL', roleCode: 'NVQLTS' }]);
      assert.deepEqual(await databaseGrantSource.load(tx, user.id, 'asset.create'), []);
      for (const [delegate, id] of [[tx.role, role.id], [tx.permission, permission.id], [tx.rolePermission, rp.id], [tx.user, user.id]]) {
        await delegate.update({ where: { id }, data: { isActive: false } });
        assert.deepEqual(await databaseGrantSource.load(tx, user.id, 'asset.read'), []);
        assert.deepEqual(await databaseGrantSource.loadAll(tx, user.id, ['asset.read']), []);
        await delegate.update({ where: { id }, data: { isActive: true } });
      }
      await tx.userRole.update({ where: { id: ur.id }, data: { isActive: false } });
      assert.deepEqual(await databaseGrantSource.load(tx, user.id, 'asset.read'), []);
      await tx.userRole.update({ where: { id: ur.id }, data: { isActive: true } });
      await tx.permissionScopeGrant.update({ where: { id: grant.id }, data: { revokedAt: new Date() } });
      assert.deepEqual(await databaseGrantSource.load(tx, user.id, 'asset.read'), []);
      const expiredAt = new Date(Date.now() - 60000);
      await tx.permissionScopeGrant.create({ data: { ...data, createdAt: new Date(expiredAt.getTime() - 60000), expiresAt: expiredAt } });
      assert.deepEqual(await databaseGrantSource.load(tx, user.id, 'asset.read'), []);
      // Inactive department grant is excluded from /me catalog without expanding to ALL.
      await tx.permissionScopeGrant.create({ data: { userRoleId: ur.id, rolePermissionId: rp.id, roleId: role.id, scopeType: 'DEPARTMENT', departmentId: activeDept.id } });
      await tx.permissionScopeGrant.create({ data: { userRoleId: ur.id, rolePermissionId: rp.id, roleId: role.id, scopeType: 'DEPARTMENT', departmentId: inactiveDept.id } });
      const catalog = await loadEffectivePermissionCatalog(tx, databaseGrantSource, user.id, ['asset.read']);
      assert.deepEqual(catalog, [{ permission: 'asset.read', scopes: [{ type: 'DEPARTMENT', departmentId: activeDept.id.toString() }] }]);
      // SEC-H02 persisted check: SELF deliver denies unassigned warehouse asset, allows only persisted current custodian.
      await tx.permissionScopeGrant.create({ data: { userRoleId: ur.id, rolePermissionId: rpDeliver.id, roleId: role.id, scopeType: 'SELF' } });
      const cat = await tx.assetCategory.create({ data: { categoryCode: 'CAT-' + marker.slice(0, 8), categoryName: 'Cat' } });
      const model = await tx.assetModel.create({ data: { categoryId: cat.id, modelCode: 'MOD-' + marker.slice(0, 8), modelName: 'Model' } });
      const loc = await tx.location.create({ data: { locationCode: 'LOC-' + marker.slice(0, 8), locationName: 'Loc' } });
      const whAsset = await tx.asset.create({ data: { assetCode: 'WH-' + marker.slice(0, 8), assetName: 'Warehouse', modelId: model.id, createdBy: user.id, locationId: loc.id, custodianId: null, departmentId: null } });
      const policy = new RbacAllocationPolicy(databaseGrantSource);
      await assert.rejects(policy.validateHandover(tx, user.id, user.id, { assetId: whAsset.id, departmentId: null, locationId: loc.id, custodianId: user.id }), { statusCode: 403, code: 'AUTHORITY_FORBIDDEN' });
      await tx.asset.update({ where: { id: whAsset.id }, data: { custodianId: user.id } });
      await policy.validateHandover(tx, user.id, user.id, { assetId: whAsset.id, departmentId: null, locationId: loc.id, custodianId: user.id });
      // Savepoints let PostgreSQL recover from expected constraint violations.
      await tx.$executeRaw`SAVEPOINT scope_duplicate`;
      await assert.rejects(tx.permissionScopeGrant.create({ data }), { code: 'P2002' });
      await tx.$executeRaw`ROLLBACK TO SAVEPOINT scope_duplicate`;
      await tx.$executeRaw`SAVEPOINT scope_shape_check`;
      await assert.rejects(tx.$executeRaw`INSERT INTO public.permission_scope_grants (user_role_id, role_permission_id, role_id, scope_type, department_id) VALUES (${ur.id}, ${rp.id}, ${role.id}, 'ALL', ${activeDept.id})`,
        error => error.code === 'P2010' && error.meta?.code === '23514');
      await tx.$executeRaw`ROLLBACK TO SAVEPOINT scope_shape_check`;
      const other = await tx.role.create({ data: { roleCode: 'OTHER_' + marker.toUpperCase(), roleName: 'Wrong role' } });
      const wrongEdge = await tx.rolePermission.create({ data: { roleId: other.id, permissionId: permission.id } });
      await tx.$executeRaw`SAVEPOINT cross_role`;
      await assert.rejects(tx.permissionScopeGrant.create({ data: { ...data, rolePermissionId: wrongEdge.id } }), { code: 'P2003' });
      await tx.$executeRaw`ROLLBACK TO SAVEPOINT cross_role`;
      throw rollback;
    }, { timeout: 20000 }), error => error === rollback);
  } finally { await db.$disconnect(); }
});

test('RBAC PostgreSQL concurrency: FOR SHARE blocks revocation, loadAll stays non-blocking, and revoked grant rolls back real service write', {
  skip: !allowed && 'Requires an approved isolated PostgreSQL database and write opt-in', timeout: 60000,
}, async () => {
  assert.notEqual(url, process.env.DATABASE_URL);
  if (process.env.DATABASE_URL) {
    const tuple = raw => { const parsed = new URL(raw); return [parsed.hostname, parsed.port || '5432', parsed.pathname].join('|'); };
    assert.notEqual(tuple(url), tuple(process.env.DATABASE_URL));
  }
  const first = new PrismaClient({ datasourceUrl: url, log: [] });
  const second = new PrismaClient({ datasourceUrl: url, log: [] });
  const marker = randomUUID().replaceAll('-', '');
  let rows; let reader; let businessDb;
  let unlock; let locked;
  const release = new Promise(resolve => { unlock = resolve; });
  const ready = new Promise(resolve => { locked = resolve; });
  try {
    businessDb = await regressionRuntime(second, url) ?? second;
    rows = await first.$transaction(async tx => {
      const user = await tx.user.create({ data: { username: 'lock-' + marker, email: marker + '@example.invalid', fullName: 'Grant contention fixture' } });
      const existingRole = await tx.role.findUnique({ where: { roleCode: 'NVQLTS' } });
      const role = existingRole ?? await tx.role.create({ data: { roleCode: 'NVQLTS', roleName: 'Nhan vien quan ly tai san' } });
      const createdRole = !existingRole;
      const permission = await tx.permission.upsert({ where: { permissionCode: 'asset.allocation.create' }, update: {}, create: { permissionCode: 'asset.allocation.create', permissionName: 'Allocation create' } });
      const membership = await tx.userRole.create({ data: { userId: user.id, roleId: role.id } });
      const existingEdge = await tx.rolePermission.findFirst({ where: { roleId: role.id, permissionId: permission.id, revokedAt: null } });
      const edge = existingEdge ?? await tx.rolePermission.create({ data: { roleId: role.id, permissionId: permission.id } });
      const createdEdge = !existingEdge;
      const grant = await tx.permissionScopeGrant.create({ data: { userRoleId: membership.id, rolePermissionId: edge.id, roleId: role.id, scopeType: 'ALL' } });
      const category = await tx.assetCategory.create({ data: { categoryCode: 'LCAT-' + marker.slice(0, 8), categoryName: 'Lock Cat' } });
      const model = await tx.assetModel.create({ data: { categoryId: category.id, modelCode: 'LMOD-' + marker.slice(0, 8), modelName: 'Lock Model' } });
      const location = await tx.location.create({ data: { locationCode: 'LLOC-' + marker.slice(0, 8), locationName: 'Lock Loc' } });
      const asset = await tx.asset.create({ data: { assetCode: 'LASS-' + marker.slice(0, 8), assetName: 'Lock Asset', modelId: model.id, createdBy: user.id, locationId: location.id } });
      return { user, role, createdRole, permission, membership, edge, createdEdge, grant, category, model, location, asset };
    });
    // 1. Read-only batch loadAll must NOT hold FOR SHARE locks blocking updates.
    await first.$transaction(async tx => {
      assert.equal((await databaseGrantSource.loadAll(tx, rows.user.id, ['asset.allocation.create'])).length, 1);
      await second.$transaction(async tx2 => {
        await tx2.$executeRaw`SET LOCAL lock_timeout = '500ms'`;
        await tx2.$executeRaw`UPDATE public.permission_scope_grants SET updated_at = CURRENT_TIMESTAMP WHERE id = ${rows.grant.id}`;
      });
    }, { timeout: 15000 });
    // 2. Transactional load() holds FOR SHARE so concurrent revocation waits/times out under lock_timeout.
    reader = first.$transaction(async tx => {
      assert.equal((await databaseGrantSource.load(tx, rows.user.id, 'asset.allocation.create')).length, 1);
      locked(); await release;
    }, { timeout: 15000 });
    await Promise.race([ready, reader.then(() => { throw new Error('Reader finished before acquiring grant lock'); })]);
    await assert.rejects(second.$transaction(async tx => {
      await tx.$executeRaw`SET LOCAL lock_timeout = '250ms'`;
      await tx.$executeRaw`UPDATE public.permission_scope_grants SET revoked_at = CURRENT_TIMESTAMP WHERE id = ${rows.grant.id}`;
    }), error => error.code === 'P2010' && error.meta?.code === '55P03');
    unlock(); await reader;
    await second.permissionScopeGrant.update({ where: { id: rows.grant.id }, data: { revokedAt: new Date() } });
    assert.deepEqual(await databaseGrantSource.load(second, rows.user.id, 'asset.allocation.create'), []);
    // 3. Real AllocationService write with RbacAllocationPolicy(databaseGrantSource) rejects revoked grant with 0 persisted mutations.
    const svc = new AllocationService(businessDb, new RbacAllocationPolicy(databaseGrantSource));
    await assert.rejects(svc.create(rows.user.id, CreateAllocationSchema.parse({
      mode: 'DRAFT', assetId: rows.asset.id.toString(), allocationType: 'INDIVIDUAL',
      custodianId: rows.user.id.toString(), locationId: rows.location.id.toString(),
    })), { statusCode: 403, code: 'FORBIDDEN' });
    assert.equal(await second.assetTransactionItem.count({ where: { assetId: rows.asset.id } }), 0);
  } finally {
    unlock(); if (reader) await reader.catch(() => {});
    if (rows) await first.$transaction(async tx => {
      // Delete only IDs created by this test, never shared catalog/business rows.
      await tx.asset.delete({ where: { id: rows.asset.id } });
      await tx.assetModel.delete({ where: { id: rows.model.id } });
      await tx.assetCategory.delete({ where: { id: rows.category.id } });
      await tx.location.delete({ where: { id: rows.location.id } });
      await tx.permissionScopeGrant.delete({ where: { id: rows.grant.id } });
      if (rows.createdEdge) await tx.rolePermission.delete({ where: { id: rows.edge.id } });
      await tx.userRole.delete({ where: { id: rows.membership.id } });
      if (rows.createdRole) await tx.role.delete({ where: { id: rows.role.id } });
      await tx.user.delete({ where: { id: rows.user.id } });
    });
    await Promise.all([first.$disconnect(), second.$disconnect(), businessDb !== second ? businessDb?.$disconnect() : undefined]);
  }
});
