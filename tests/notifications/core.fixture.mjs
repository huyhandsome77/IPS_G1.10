import '../allocation/register.mjs';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { connectCluster, createDatabase, migrate, executeProfile, stageSource } from './helpers.mjs';
import { renderQrRuntimeProfile } from '../../scripts/prepare-qr-runtime-profile.mjs';
import { renderNotificationRuntimeProfile } from '../../scripts/prepare-notification-runtime-profile.mjs';
import { inspectNotificationHistory, loadNotificationMigrationPlan } from '../../prisma/notification-deployment-safety.mjs';
import { grant } from '../asset-qr/fixture.mjs';

const require = createRequire(import.meta.url);
export const { NotificationService } = require('../../src/modules/notifications/notification.service.ts');
export const { NotificationRepository } = require('../../src/modules/notifications/notification.repository.ts');
export const { AuthoritativeNotificationRecipientPolicy } = require('../../src/modules/notifications/notification.policy.ts');
export const { notificationTemplate } = require('../../src/modules/notifications/notification.templates.ts');

export function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}
export async function waitForLock(admin, pid) {
  const until = Date.now() + 5000;
  while (Date.now() < until) {
    const [row] = await admin.$queryRaw`SELECT wait_event_type FROM pg_stat_activity WHERE pid=${pid}`;
    if (row?.wait_event_type === 'Lock') return;
    await new Promise(done => setTimeout(done, 10));
  }
  throw Error('Expected isolated database lock wait was not observed');
}

export async function coreFixture() {
  const cluster = await connectCluster(); let target, runtime, anon;
  try {
    target = await createDatabase(cluster, 'core'); migrate(target, 9);
    const staged = stageSource(9);
    try {
      const { sql, binding } = renderQrRuntimeProfile({ count: 9, root: staged.directory,
        target: { host: '127.0.0.1', port: cluster.url.port, database: target.name, username: 'notification_local_admin' },
        adminRole: 'notification_local_admin' });
      executeProfile(cluster, target, sql, { PGOPTIONS: '-c ips.qr_profile_target=' + binding });
    } finally { staged.close(); }
    migrate(target, 10);
    executeProfile(cluster, target, renderNotificationRuntimeProfile({ database: target.name,
      port: Number(cluster.url.port), adminRole: 'notification_local_admin' }));
    const verified = await inspectNotificationHistory(target.db, loadNotificationMigrationPlan(process.cwd()), { runtimeProfile: true });
    if (!verified.profile.pass) throw Error('Local non-owner profile did not verify');
    await cluster.cluster.$executeRawUnsafe('ALTER ROLE ips_app_runtime_v1 LOGIN');
    await cluster.cluster.$executeRawUnsafe('ALTER ROLE anon LOGIN');
    const url = new URL(target.url); url.username = 'ips_app_runtime_v1';
    runtime = new PrismaClient({ datasourceUrl: url.toString(), log: [] });
    url.username = 'anon'; anon = new PrismaClient({ datasourceUrl: url.toString(), log: [] });
    const admin = target.db;
    const department = await admin.department.create({ data: { departmentCode: 'NT-ROOT', departmentName: 'Notification root' } });
    const source = await admin.department.create({ data: { parentId: department.id, departmentCode: 'NT-SRC', departmentName: 'Source' } });
    const destination = await admin.department.create({ data: { parentId: department.id, departmentCode: 'NT-DST', departmentName: 'Destination' } });
    const outside = await admin.department.create({ data: { departmentCode: 'NT-OUT', departmentName: 'Outside' } });
    const warehouse = await admin.location.create({ data: { locationCode: 'NT-W', locationName: 'Warehouse', locationType: 'WAREHOUSE', departmentId: source.id } });
    const room = await admin.location.create({ data: { locationCode: 'NT-R', locationName: 'Room', locationType: 'ROOM', departmentId: destination.id } });
    const category = await admin.assetCategory.create({ data: { categoryCode: 'NT', categoryName: 'Core fixture' } });
    const model = await admin.assetModel.create({ data: { categoryId: category.id, modelName: 'Core fixture' } });
    let counter = 0;
    async function user(tag, { active = true, mapped = true } = {}) {
      const authUserId = mapped ? randomUUID() : null;
      if (authUserId) await admin.$executeRaw`INSERT INTO auth.users(id) VALUES(${authUserId}::uuid)`;
      return admin.user.create({ data: { fullName: 'Fixture ' + tag, username: tag, email: tag + '@notification.example.invalid', authUserId, isActive: active } });
    }
    const actor = await user('actor'), creator = await user('creator'), receiver = await user('receiver'), handover = await user('physical-handover');
    const receiverGrants = [];
    for (const permission of ['asset.handover.read', 'asset.handover.receive']) receiverGrants.push(await grant(admin, receiver, permission, 'SELF', {}, 'NPT'));
    await grant(admin, creator, 'asset.allocation.read', 'DEPARTMENT_TREE', { departmentId: department.id }, 'NVQLTS');
    async function reference({ post = 'PENDING', to = receiver, by = creator } = {}) {
      const stamp = new Date(), received = post === 'RECEIVED', refused = post === 'NOT_RECEIVED';
      const asset = await admin.asset.create({ data: { assetCode: 'NT-' + (++counter), assetName: 'Private asset fixture', modelId: model.id, createdBy: actor.id,
        departmentId: received ? destination.id : source.id, locationId: received ? room.id : warehouse.id,
        custodianId: received ? to.id : null, lifecycleStatus: received ? 'IN_USE' : 'IN_STOCK' } });
      const header = await admin.assetTransaction.create({ data: { transactionCode: 'NT-' + randomUUID(), transactionType: 'ALLOCATION',
        status: received ? 'COMPLETED' : refused ? 'CANCELLED' : 'PENDING', allocationType: 'INDIVIDUAL', createdBy: by.id,
        handoverBy: handover.id, expectedHandoverAt: stamp, reason: 'Existing caller value',
        receiptResult: received ? 'RECEIVED' : refused ? 'NOT_RECEIVED' : null,
        receiptNote: refused ? 'Private refusal fixture' : null, respondedBy: received || refused ? to.id : null,
        respondedAt: received || refused ? stamp : null, receivedBy: received ? to.id : null, receivedAt: received ? stamp : null,
        completedBy: received ? to.id : null, completedAt: received ? stamp : null,
        items: { create: { assetId: asset.id, fromDepartmentId: source.id, fromLocationId: warehouse.id,
          toDepartmentId: destination.id, toLocationId: room.id, toCustodianId: to.id } },
      } });
      return { header, asset, context: { eventType: 'ALLOCATION_' + (post === 'PENDING' ? 'HANDOVER_PENDING' : post),
        referenceType: 'ALLOCATION', headerId: header.id, actorId: received || refused ? to.id : actor.id } };
    }
    const repository = new NotificationRepository(), service = new NotificationService(runtime);
    let inboxId = 100000n;
    async function inbox(recipientId, { tx, referenceId } = {}) {
      const id = referenceId ?? ++inboxId;
      const data = { recipientId, actorId: actor.id, referenceId: id, referenceType: 'ALLOCATION', eventType: 'ALLOCATION_RECEIVED',
        eventKey: `ALLOCATION:${id}:ALLOCATION_RECEIVED:V1`, ...notificationTemplate('ALLOCATION_RECEIVED') };
      return tx ? repository.insertIfAbsent(tx, data) : runtime.$transaction(client => repository.insertIfAbsent(client, data));
    }
    return { admin, runtime, anon, actor, creator, receiver, receiverGrants, handover, department, source, destination, outside,
      user, reference, repository, service, inbox, grant: (u, permission, scope = 'ALL', targets = {}, role = 'NVQLTS') => grant(admin, u, permission, scope, targets, role),
      verify: () => inspectNotificationHistory(admin, loadNotificationMigrationPlan(process.cwd()), { runtimeProfile: true }),
      async close() { await runtime.$disconnect(); await anon.$disconnect(); await target.close(); await cluster.cluster.$disconnect(); } };
  } catch (error) {
    if (runtime) await runtime.$disconnect(); if (anon) await anon.$disconnect(); if (target) await target.close();
    await cluster.cluster.$disconnect(); throw error;
  }
}
