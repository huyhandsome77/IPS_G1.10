import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { proveContention } from '../allocation/contention.mjs';
import { deferred } from './core.fixture.mjs';
import { allocationFixture, AllocationService, assertWaiting } from './allocation.fixture.mjs';

const received = { result: 'RECEIVED', conditionAfter: 'GOOD' };
const refused = { result: 'NOT_RECEIVED', note: 'Private concurrency fixture' };
const reached = (barrier, operation) => Promise.race([barrier.promise, operation.then(() => { throw Error('Business operation finished before the required barrier'); })]);

test('Allocation notification concurrency: observed PostgreSQL waits, real transitions and unchanged timeouts', {
  skip: !process.env.NOTIFICATION_TEST_CLUSTER_URL && 'Requires explicit isolated Notification PostgreSQL cluster', timeout: 300000,
}, async t => {
  const f = await allocationFixture(), evidence = [];
  async function pending() { const asset = await f.asset(); return { asset, dto: await f.business.create(f.creator.id, f.input(asset)) }; }
  async function oneWinner(table, first, second, loserCode) {
    // Existing helper holds the first actual row lock, starts the second real
    // runtime transaction and observes pg_blocking_pids before releasing it.
    const results = await proveContention(f.runtime, f.second, f.admin, table,
      db => first(new AllocationService(db)), db => second(new AllocationService(db)));
    assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
    assert.equal(results.find(r => r.status === 'rejected').reason.code, loserCode);
    evidence.push({ scenario: table, coordination: 'Existing proveContention: independent PIDs and observed blocking edge before release',
      outcomes: results.map(r => r.status === 'fulfilled' ? { status: 'fulfilled' } : { status: 'rejected', code: r.reason.code }), unexpectedDeadlock: false });
    return results.find(r => r.status === 'fulfilled').value;
  }
  function pauseAfterEmission() {
    const at = deferred(), release = deferred();
    const service = new AllocationService(f.runtime, undefined, { async emitForBusinessEvent(tx, context) {
      const result = await f.notifications.emitForBusinessEvent(tx, context);
      const [{ pid }] = await tx.$queryRaw`SELECT pg_backend_pid() AS pid`;
      at.resolve({ pid, result }); await release.promise; return result;
    } });
    return { service, at, release };
  }
  async function grantRow(permission) {
    return f.admin.permissionScopeGrant.findFirstOrThrow({ where: { userRole: { userId: f.receiver.id }, rolePermission: { permission: { permissionCode: permission } }, revokedAt: null } });
  }
  try {
    await t.test('concurrent allocation of one asset: one pending header and one notification', async () => {
      const asset = await f.asset();
      const winner = await oneWinner('assets', svc => svc.create(f.creator.id, f.input(asset)), svc => svc.create(f.creator.id, f.input(asset)), 'ASSET_PENDING_TRANSACTION');
      assert.equal((await f.rows(winner.id)).length, 1);
      assert.equal(await f.admin.assetTransaction.count({ where: { items: { some: { assetId: asset.id } }, status: 'PENDING' } }), 1);
    });
    await t.test('concurrent submit of one DRAFT preserves conflict behavior and emits exactly one pending event', async () => {
      const a = await f.asset(), draft = await f.business.create(f.creator.id, f.input(a, { mode: 'DRAFT' }));
      await oneWinner('asset_transactions', svc => svc.submit(f.creator.id, f.submit(draft.id)), svc => svc.submit(f.creator.id, f.submit(draft.id)), 'HANDOVER_ALREADY_CREATED');
      assert.equal((await f.rows(draft.id)).length, 1);
    });
    await t.test('concurrent same-result receipt has one winner, one ALLOCATED history and one result event', async () => {
      const { asset, dto } = await pending();
      await oneWinner('asset_transactions', svc => svc.receipt(f.receiver.id, BigInt(dto.id), received), svc => svc.receipt(f.receiver.id, BigInt(dto.id), received), 'RECEIPT_ALREADY_CONFIRMED');
      const state = await f.snapshot(asset, dto.id); assert.equal(state.header.status, 'COMPLETED'); assert.equal(state.history.length, 1);
      assert.deepEqual(state.notifications.map(r => r.eventType), ['ALLOCATION_HANDOVER_PENDING', 'ALLOCATION_RECEIVED']);
    });
    await t.test('RECEIVED versus NOT_RECEIVED overlaps at header lock; either chosen first transition excludes the contradictory event', async () => {
      for (const [first, second] of [[received, refused], [refused, received]]) {
        const { asset, dto } = await pending(), initialAsset = structuredClone(asset);
        await oneWinner('asset_transactions', svc => svc.receipt(f.receiver.id, BigInt(dto.id), first), svc => svc.receipt(f.receiver.id, BigInt(dto.id), second), 'RECEIPT_ALREADY_CONFIRMED');
        const state = await f.snapshot(asset, dto.id);
        assert.equal(state.header.receiptResult, first.result); assert.equal(state.notifications.length, 2);
        assert.equal(state.notifications.filter(n => n.eventType === 'ALLOCATION_' + first.result).length, 1);
        assert.equal(state.notifications.filter(n => n.eventType === 'ALLOCATION_' + second.result).length, 0);
        if (first.result === 'RECEIVED') assert.equal(state.history.length, 1);
        else { assert.equal(state.history.length, 0); assert.deepEqual(state.asset, initialAsset); }
      }
    });
    await t.test('emission wins grant-read revocation race: writer waits, current event commits, next valid create skips', async () => {
      const grant = await grantRow('asset.handover.read'), a = await f.asset(), paused = pauseAfterEmission();
      const operation = paused.service.create(f.creator.id, f.input(a)); let writer;
      try {
        const locked = await reached(paused.at, operation); assert.equal(locked.result.status, 'CREATED');
        const started = deferred();
        writer = f.admin.$transaction(async tx => { const [{ pid }] = await tx.$queryRaw`SELECT pg_backend_pid() AS pid`; started.resolve(pid);
          await tx.permissionScopeGrant.update({ where: { id: grant.id }, data: { revokedAt: new Date() } }); });
        const waiterPid = await started.promise; const wait = await assertWaiting(f.admin, waiterPid, locked.pid);
        paused.release.resolve(); const dto = await operation; await writer;
        assert.equal((await f.rows(dto.id)).length, 1);
        const nextAsset = await f.asset(), next = await f.business.create(f.creator.id, f.input(nextAsset));
        assert.equal(next.status, 'PENDING'); assert.equal((await f.rows(next.id)).length, 0);
        evidence.push({ scenario: 'emission before read-grant revoke', wait, eligibilityAtDecision: 'ELIGIBLE', business: 'committed', notifications: 1, nextEmission: 'SKIPPED_PERMISSION_DENIED' });
      } finally { paused.release.resolve(); await Promise.allSettled([operation, ...(writer ? [writer] : [])]);
        await f.admin.permissionScopeGrant.update({ where: { id: grant.id }, data: { revokedAt: grant.revokedAt } }); }
    });
    await t.test('revocation wins before pending eligibility: actual grant-lock wait ends in skip, not technical success masking', async () => {
      const grant = await grantRow('asset.handover.read'), ready = deferred(), release = deferred(), entered = deferred();
      const writer = f.admin.$transaction(async tx => {
        const [{ pid }] = await tx.$queryRaw`SELECT pg_backend_pid() AS pid`;
        await tx.permissionScopeGrant.update({ where: { id: grant.id }, data: { revokedAt: new Date() } }); ready.resolve(pid); await release.promise;
      }, { timeout: 15000 });
      let operation;
      try {
        const writerPid = await ready.promise, a = await f.asset(), results = [];
        const service = new AllocationService(f.runtime, undefined, { async emitForBusinessEvent(tx, context) {
          const [{ pid }] = await tx.$queryRaw`SELECT pg_backend_pid() AS pid`; entered.resolve(pid);
          const result = await f.notifications.emitForBusinessEvent(tx, context); results.push(result); return result;
        } });
        operation = service.create(f.creator.id, f.input(a)); const businessPid = await reached(entered, operation);
        const wait = await assertWaiting(f.admin, businessPid, writerPid); release.resolve(); await writer;
        const dto = await operation; assert.equal(dto.status, 'PENDING'); assert.equal((await f.rows(dto.id)).length, 0);
        assert.deepEqual(results, [{ status: 'SKIPPED', reason: 'RECIPIENT_PERMISSION_DENIED' }]);
        evidence.push({ scenario: 'read-grant revoke before emission', wait, eligibilityAtDecision: 'PERMISSION_DENIED', business: 'committed', notifications: 0 });
      } finally { release.resolve(); await Promise.allSettled([writer, ...(operation ? [operation] : [])]);
        await f.admin.permissionScopeGrant.update({ where: { id: grant.id }, data: { revokedAt: grant.revokedAt } }); }
    });
    await t.test('emission wins deactivation race: user writer waits through commit; next create retains original business rejection', async () => {
      const a = await f.asset(), paused = pauseAfterEmission(); const operation = paused.service.create(f.creator.id, f.input(a)); let writer;
      try {
        const locked = await reached(paused.at, operation), started = deferred();
        writer = f.admin.$transaction(async tx => { const [{ pid }] = await tx.$queryRaw`SELECT pg_backend_pid() AS pid`; started.resolve(pid);
          await tx.user.update({ where: { id: f.receiver.id }, data: { isActive: false } }); });
        const waiterPid = await started.promise, wait = await assertWaiting(f.admin, waiterPid, locked.pid);
        paused.release.resolve(); const dto = await operation; await writer; assert.equal((await f.rows(dto.id)).length, 1);
        const next = await f.asset(); await assert.rejects(f.business.create(f.creator.id, f.input(next)), { code: 'INVALID_RECIPIENT' });
        evidence.push({ scenario: 'emission before recipient deactivation', wait, eligibilityAtDecision: 'ACTIVE', notifications: 1, nextBusinessOutcome: 'INVALID_RECIPIENT' });
      } finally { paused.release.resolve(); await Promise.allSettled([operation, ...(writer ? [writer] : [])]);
        await f.admin.user.update({ where: { id: f.receiver.id }, data: { isActive: true } }); }
    });
    await t.test('creator deactivation wins before result eligibility: receipt writes commit, no result notification', async () => {
      const { asset, dto } = await pending(), ready = deferred(), release = deferred(), entered = deferred();
      const writer = f.admin.$transaction(async tx => {
        const [{ pid }] = await tx.$queryRaw`SELECT pg_backend_pid() AS pid`;
        await tx.user.update({ where: { id: f.creator.id }, data: { isActive: false } }); ready.resolve(pid); await release.promise;
      }, { timeout: 15000 }); let operation;
      try {
        const writerPid = await ready.promise, results = [];
        const service = new AllocationService(f.runtime, undefined, { async emitForBusinessEvent(tx, context) {
          const [{ pid }] = await tx.$queryRaw`SELECT pg_backend_pid() AS pid`; entered.resolve(pid);
          const result = await f.notifications.emitForBusinessEvent(tx, context); results.push(result); return result;
        } });
        operation = service.receipt(f.receiver.id, BigInt(dto.id), received); const businessPid = await reached(entered, operation);
        const wait = await assertWaiting(f.admin, businessPid, writerPid); release.resolve(); await writer; await operation;
        const state = await f.snapshot(asset, dto.id); assert.equal(state.header.status, 'COMPLETED'); assert.equal(state.history.length, 1);
        assert.equal(state.notifications.length, 1); assert.deepEqual(results, [{ status: 'SKIPPED', reason: 'RECIPIENT_INACTIVE' }]);
        evidence.push({ scenario: 'creator deactivation before result eligibility', wait, eligibilityAtDecision: 'INACTIVE', business: 'COMPLETED', resultNotifications: 0 });
      } finally { release.resolve(); await Promise.allSettled([writer, ...(operation ? [operation] : [])]);
        await f.admin.user.update({ where: { id: f.creator.id }, data: { isActive: true } }); }
    });
    await t.test('mark-read overlaps an uncommitted business emission without resetting old readAt or exposing the new row', async () => {
      const { dto } = await pending(), row = (await f.rows(dto.id))[0], paused = pauseAfterEmission();
      const operation = paused.service.receipt(f.receiver.id, BigInt(dto.id), received);
      try {
        await reached(paused.at, operation); assert.equal((await f.rows(dto.id)).length, 1, 'New result remains invisible before business commit');
        const read = await f.notifications.markRead(f.receiver.id, row.id); assert.ok(read.readAt);
        paused.release.resolve(); await operation;
        const rows = await f.rows(dto.id); assert.equal(rows.length, 2);
        assert.equal(rows.find(n => n.id === row.id).readAt.toISOString(), read.readAt); assert.equal(rows.find(n => n.eventType === 'ALLOCATION_RECEIVED').readAt, null);
        evidence.push({ scenario: 'mark-read during paused post-insert business transaction', coordination: 'Barrier after actual INSERT before commit; mark-read completed while barrier held', firstReadRetained: true, newNotificationInvisibleBeforeCommit: true });
      } finally { paused.release.resolve(); await Promise.allSettled([operation]); }
    });
    if (process.env.NOTIFICATION_EVIDENCE_DIR) writeFileSync(join(process.env.NOTIFICATION_EVIDENCE_DIR, 'allocation-concurrency.json'), JSON.stringify({
      runtimeIdentity: f.runtimeIdentity, applicationIsolation: 'READ COMMITTED', applicationMaxWaitMs: 15000, applicationTimeoutMs: 60000,
      timeoutsIncreasedToHideFailures: false, scenarios: evidence, finalProfilePass: (await f.verify()).profile.pass,
      broaderDeadlockFreedomClaimed: false, sharedDeploymentApproved: false,
    }, null, 2) + '\n');
  } finally { await f.close(); }
});
