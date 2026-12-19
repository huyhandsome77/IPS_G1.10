import '../allocation/register.mjs';
import { createRequire } from 'node:module';
import { PrismaClient } from '@prisma/client';
import { coreFixture, NotificationService, AuthoritativeNotificationRecipientPolicy } from './core.fixture.mjs';

const require = createRequire(import.meta.url);
export const { AllocationService } = require('../../src/modules/asset-allocation/allocation.service.ts');
export const { CreateAllocationSchema, ReceiptSchema } = require('../../src/modules/asset-allocation/allocation.schema.ts');
export const { AppError } = require('../../src/lib/errors.ts');

// Owner only seeds/diagnoses this fresh database. All business and notification
// operations below use the verified, non-owner runtime from the Core fixture.
export async function allocationFixture(existing) {
  const f = existing ?? await coreFixture();
  const warehouse = await f.admin.location.findUniqueOrThrow({ where: { locationCode: 'NT-W' } });
  const room = await f.admin.location.findUniqueOrThrow({ where: { locationCode: 'NT-R' } });
  const model = await f.admin.assetModel.findFirstOrThrow({ where: { modelName: 'Core fixture' } });
  for (const permission of ['asset.allocation.create', 'asset.allocation.update', 'asset.allocation.read',
    'asset.handover.create', 'asset.handover.read', 'asset.read']) await f.grant(f.creator, permission);
  await f.grant(f.handover, 'asset.handover.deliver');
  const [target] = await f.admin.$queryRaw`SELECT current_database() AS name`;
  const url = new URL(process.env.NOTIFICATION_TEST_CLUSTER_URL);
  url.pathname = '/' + target.name; url.username = 'ips_app_runtime_v1';
  url.searchParams.set('connection_limit', '5');
  const second = new PrismaClient({ datasourceUrl: url.toString(), log: [] });
  const notifications = new NotificationService(f.runtime), eligibility = new AuthoritativeNotificationRecipientPolicy();
  const business = new AllocationService(f.runtime); let sequence = 0;
  async function asset(extra = {}) {
    return f.admin.asset.create({ data: { assetCode: 'AN-' + (++sequence), assetName: 'Private fixture asset',
      modelId: model.id, createdBy: f.creator.id, locationId: warehouse.id, lifecycleStatus: 'IN_STOCK',
      conditionStatus: 'GOOD', ...extra } });
  }
  function input(a, extra = {}) {
    return CreateAllocationSchema.parse({ assetId: a.id.toString(), allocationType: 'INDIVIDUAL',
      custodianId: f.receiver.id.toString(), locationId: room.id.toString(), handoverBy: f.handover.id.toString(),
      expectedHandoverAt: '2026-12-21T02:00:00Z', ...extra });
  }
  const submit = id => ({ allocationId: String(id), handoverBy: f.handover.id.toString(), expectedHandoverAt: '2026-12-21T02:00:00Z' });
  async function rows(id) { return f.admin.notification.findMany({ where: { referenceType: 'ALLOCATION', referenceId: BigInt(id) }, orderBy: { id: 'asc' } }); }
  async function snapshot(a, id) {
    const history = await f.admin.assetHistory.findMany({ where: { assetId: a.id }, orderBy: { id: 'asc' } });
    return { asset: await f.admin.asset.findUniqueOrThrow({ where: { id: a.id } }),
      header: id ? await f.admin.assetTransaction.findUniqueOrThrow({ where: { id: BigInt(id) }, include: { items: true } }) : null,
      history, assignmentStartedAt: history.filter(h => h.eventType === 'ALLOCATED').at(-1)?.createdAt ?? null,
      notifications: id ? await rows(id) : await f.admin.notification.findMany({ orderBy: { id: 'asc' } }) };
  }
  async function revoke(user, permission) {
    return f.admin.permissionScopeGrant.updateMany({ where: { userRole: { userId: user.id }, rolePermission: { permission: { permissionCode: permission } } }, data: { revokedAt: new Date() } });
  }
  const [identity] = await f.runtime.$queryRaw`SELECT current_user AS name,rolsuper,rolbypassrls,
    pg_has_role(current_user,'ips_migration_owner_v1','MEMBER') AS owner_member FROM pg_roles WHERE rolname=current_user`;
  return { ...f, business, notifications, eligibility, second, runtimeUrl: url, warehouse, room, model, asset, input, submit, rows, snapshot, revoke, runtimeIdentity: identity,
    async close() { await second.$disconnect(); if (!existing) await f.close(); } };
}

// Test-only interception around the genuine interactive transaction. It cannot
// be enabled through production HTTP/config, and never substitutes an owner tx.
export function instrumentRuntime(db, intercept) {
  return new Proxy(db, { get(target, key) {
    if (key !== '$transaction') return typeof target[key] === 'function' ? target[key].bind(target) : target[key];
    return (run, options) => target.$transaction(tx => run(intercept(tx)), options);
  } });
}

export async function assertWaiting(observer, waiterPid, blockerPid) {
  const until = Date.now() + 5000;
  while (Date.now() < until) {
    const [row] = await observer.$queryRaw`SELECT pg_blocking_pids(${waiterPid}::int) AS blockers,wait_event_type AS wait
      FROM pg_stat_activity WHERE pid=${waiterPid}::int`;
    if (row?.wait === 'Lock' && row.blockers.includes(blockerPid)) return { waitEventType: row.wait, blockers: row.blockers };
    await new Promise(done => setTimeout(done, 10));
  }
  throw Error('Actual PostgreSQL lock wait was not observed');
}
