import { test } from 'node:test';
import assert from 'node:assert/strict';
import { repairFixture, RepairRepository } from './fixture.mjs';

const code = expected => error => error.code === expected;
const sqlState = expected => error => error.meta?.code === expected;

test('Repair core on an owned PostgreSQL cluster', { timeout: 240000 }, async t => {
  const f = await repairFixture();
  const { service: repair, owner, tech, otherTech, manager, outside, npt, admin, runtime } = f;
  let seq = 0;
  const post = (actor, asset, extra = {}, key = 'create-' + (++seq)) =>
    repair.create(actor.actor, key, { assetId: String(asset.id), description: 'Không có tín hiệu', ...extra });
  const change = (actor, id, version, action, extra = {}, oid, key = 'change-' + (++seq)) =>
    repair.change(actor.actor, BigInt(id), key, action, { expectedVersion: version, ...extra }, oid);
  const create = async (extra = {}, actor = tech) => (await post(actor, await f.asset(), extra)).data;
  try {
    await t.test('TC01 WAITING creates the first observation, audit and receipt under the same asset', async () => {
      const item = await create();
      assert.equal(item.status, 'WAITING');
      const detail = await repair.detail(tech.actor, BigInt(item.id), {});
      assert.equal(detail.observations.length, 1);
      assert.equal(detail.observations[0].isInitial, true);
      assert.equal(detail.audit[0].action, 'CREATE');
      assert.equal(await owner.repairRequest.count({ where: { repairId: BigInt(item.id) } }), 1);
      const repo = new RepairRepository();
      assert.equal(await runtime.$transaction(tx => repo.inspect(tx, BigInt(item.assetId))), 'OPEN');
      assert.equal(await runtime.$transaction(tx => repo.inspect(tx, BigInt('9223372036854775807'))), 'UNKNOWN');
    });
    await t.test('TC02 blocks retired, deleted, nonexistent and invalid assets', async () => {
      const retired = await f.asset({ lifecycleStatus: 'RETIRED' }), deleted = await f.asset({ deletedAt: new Date() });
      await assert.rejects(post(tech, retired), code('ASSET_RETIRED'));
      await assert.rejects(post(tech, deleted), code('REPAIR_NOT_FOUND'));
      await assert.rejects(post(tech, { id: '9223372036854775807' }), code('REPAIR_NOT_FOUND'));
      await assert.rejects(post(tech, { id: '01' }), error => error.name === 'ZodError');
    });
    await t.test('TC03 concurrent creates yield exactly one open repair', async () => {
      const asset = await f.asset();
      const attempts = await Promise.allSettled([post(tech, asset), post(otherTech, asset)]);
      assert.equal(attempts.filter(a => a.status === 'fulfilled').length, 1);
      assert.equal(attempts.find(a => a.status === 'rejected').reason.code, 'OPEN_REPAIR_EXISTS');
      assert.equal(await owner.repair.count({ where: { assetId: asset.id } }), 1);
    });
    await t.test('TC04 scope applied before count and returned rows, including NPT SELF', async () => {
      const visible = await f.asset({ lifecycleStatus: 'IN_USE', custodianId: npt.id });
      const a = (await post(tech, visible)).data;
      const b = (await post(outside, await f.asset({ locationId: f.locB.id }))).data;
      assert.equal((await repair.list(tech.actor, { assetId: a.assetId })).pagination.total, 1);
      assert.equal((await repair.list(tech.actor, { assetId: b.assetId })).pagination.total, 0);
      await assert.rejects(repair.detail(outside.actor, BigInt(a.id), {}), code('REPAIR_NOT_FOUND'));
      assert.equal((await repair.detail(npt.actor, BigInt(a.id), {})).id, a.id);
      await assert.rejects(repair.detail(npt.actor, BigInt(b.id), {}), code('REPAIR_NOT_FOUND'));
    });
    await t.test('TC05 assignment does not start work and reassigning the same user is a no-op', async () => {
      const a = await create();
      const first = (await change(manager, a.id, a.version, 'ASSIGN', { assigneeId: String(tech.id) })).data;
      assert.equal(first.assigneeId, String(tech.id)); assert.equal(first.status, 'WAITING');
      const same = await change(manager, a.id, first.version, 'ASSIGN', { assigneeId: String(tech.id) });
      assert.equal(same.data.version, first.version);
    });
    await t.test('TC06 inactive and out-of-scope assignees are rejected', async () => {
      const a = await create();
      const inactive = await f.user('NVKT');
      await owner.user.update({ where: { id: inactive.id }, data: { isActive: false } });
      const executeOnly = await f.user('NVKT');
      await owner.permissionScopeGrant.updateMany({ where: { userRole: { userId: executeOnly.id }, rolePermission: { permission: { permissionCode: 'repair.read' } } }, data: { isActive: false } });
      for (const who of [inactive, outside, executeOnly]) await assert.rejects(change(manager, a.id, a.version, 'ASSIGN', { assigneeId: String(who.id) }), code('ASSIGNEE_INELIGIBLE'));
    });
    await t.test('TC07 two claims leave one assignee', async () => {
      const a = await create();
      const results = await Promise.allSettled([tech, otherTech].map(user => change(user, a.id, a.version, 'CLAIM_START')));
      assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
      assert.equal((await owner.repair.findUniqueOrThrow({ where: { id: BigInt(a.id) } })).status, 'IN_PROGRESS');
    });
    await t.test('TC08 start checks assignee and rollbacks when current handover or maintenance blocks execution', async () => {
      const asset = await f.asset();
      const row = await owner.assetTransaction.create({ data: { transactionCode: 'REPAIR-BLOCK-ALLOCATION', transactionType: 'ALLOCATION',
        allocationType: 'INDIVIDUAL', status: 'PENDING', handoverBy: manager.id, createdBy: manager.id, expectedHandoverAt: new Date(),
        items: { create: { assetId: asset.id, toCustodianId: npt.id } } } });
      await assert.rejects(post(tech, asset, { mode: 'START' }), code('HANDOVER_PENDING'));
      assert.equal(await owner.repair.count({ where: { assetId: asset.id } }), 0);
      const queued = (await post(manager, asset, { assigneeId: String(tech.id) })).data;
      await assert.rejects(change(otherTech, queued.id, queued.version, 'START'), code('FORBIDDEN'));
      await assert.rejects(change(tech, queued.id, queued.version, 'START'), code('HANDOVER_PENDING'));
      await owner.assetTransaction.update({ where: { id: row.id }, data: { status: 'CANCELLED', cancelledBy: manager.id,
        cancelledAt: new Date(), cancelReason: 'Isolated test' } });
      const inspection = await owner.maintenanceInspection.create({ data: { assetId: asset.id, observedAt: new Date(),
        observation: 'Fixture finding', finding: 'MAINTENANCE_NEEDED', createdBy: tech.id } });
      await owner.maintenanceWork.create({ data: { assetId: asset.id, inspectionId: inspection.id, source: 'CONDITION',
        workCode: 'REPAIR-BLOCK-WORK', dueDate: new Date('2027-01-10'), checklist: [{ key: 'test' }], createdBy: tech.id,
        status: 'IN_PROGRESS', assignedTo: tech.id, assignedBy: manager.id,
        createdAt: new Date('2026-01-01'), updatedAt: new Date('2026-01-01'),
        assignedAt: new Date('2026-01-01'), startedAt: new Date('2026-01-01') } });
      await assert.rejects(change(tech, queued.id, queued.version, 'START'), code('MAINTENANCE_ACTIVE'));
      const clean = await create({}, manager);
      const assigned = (await change(manager, clean.id, clean.version, 'ASSIGN', { assigneeId: String(tech.id) })).data;
      assert.equal((await change(tech, assigned.id, assigned.version, 'START')).data.status, 'IN_PROGRESS');
    });
    await t.test('TC09 pause, review date, reassign with handover and resume', async () => {
      const a = await create({ mode: 'START' });
      const paused = (await change(tech, a.id, a.version, 'PAUSE', { reason: 'Chờ', remainingWork: 'Kiểm tra' })).data;
      const reviewed = (await change(tech, a.id, paused.version, 'REVIEW_DATE', { reviewDate: '2099-01-03', reason: 'Dời lịch' })).data;
      assert.equal(reviewed.reviewDate, '2099-01-03');
      const assigned = (await change(manager, a.id, reviewed.version, 'ASSIGN', { assigneeId: String(otherTech.id), reason: 'Bàn giao' })).data;
      await assert.rejects(change(tech, a.id, assigned.version, 'RESUME', { handoverCheck: 'Đã kiểm' }), code('FORBIDDEN'));
      await assert.rejects(change(otherTech, a.id, assigned.version, 'RESUME'), code('VALIDATION_ERROR'));
      assert.equal((await change(otherTech, a.id, assigned.version, 'RESUME', { handoverCheck: 'Đã kiểm' })).data.status, 'IN_PROGRESS');
    });
    await t.test('TC10 invalid transitions and protected asset identity', async () => {
      const a = await create({ mode: 'START' });
      await assert.rejects(change(manager, a.id, a.version, 'ASSIGN', { assigneeId: String(otherTech.id), reason: 'Không hợp lệ' }), code('INVALID_STATE'));
      await assert.rejects(change(tech, a.id, a.version, 'RESUME'), code('INVALID_STATE'));
      await assert.rejects(runtime.$executeRaw`UPDATE public.repairs SET asset_id=asset_id WHERE id=${BigInt(a.id)}`, sqlState('42501'));
      await assert.rejects(owner.$executeRaw`UPDATE public.repairs SET status='CLOSED', lock_version=lock_version+1 WHERE id=${BigInt(a.id)}`, sqlState('23514'));
    });
    await t.test('TC11 reset a mistaken start then cancel while retaining audit', async () => {
      const a = await create({ mode: 'START' });
      const reset = (await change(tech, a.id, a.version, 'RESET_START', { reason: 'Nhấn nhầm', noTechnicalActivity: true, verificationEvidence: 'Chưa chạm thiết bị' })).data;
      assert.equal(reset.assigneeId, a.assigneeId); assert.equal(reset.startedAt, null);
      const result = (await change(manager, a.id, reset.version, 'CANCEL', { reason: 'Dừng yêu cầu' })).data;
      assert.equal(result.status, 'CANCELLED');
      assert.equal(await owner.repairAuditLog.count({ where: { repairId: BigInt(a.id) } }), 3);
      assert.equal(await runtime.$transaction(tx => new RepairRepository().inspect(tx, BigInt(a.assetId))), 'CLEAR');
    });
    await t.test('TC12 declared technical activity blocks reset/cancel and exclusion of the last active observation', async () => {
      const a = await create({ mode: 'START' });
      const paused = (await change(tech, a.id, a.version, 'PAUSE', { reason: 'Chờ', remainingWork: 'Đo lại', technicalActivityDeclared: true })).data;
      await assert.rejects(change(tech, a.id, paused.version, 'RESET_START', { reason: 'Nhầm', noTechnicalActivity: true, verificationEvidence: 'Khai báo sai' }), code('INVALID_STATE'));
      await assert.rejects(change(manager, a.id, paused.version, 'CANCEL', { reason: 'Không hợp lệ' }), code('INVALID_STATE'));
      await assert.rejects(owner.$executeRaw`UPDATE public.repairs SET technical_activity_declared=false, lock_version=lock_version+1 WHERE id=${BigInt(a.id)}`, sqlState('23514'));
      const detail = await repair.detail(tech.actor, BigInt(a.id), {});
      await assert.rejects(change(tech, a.id, paused.version, 'EXCLUDE', { reason: 'Trùng' }, BigInt(detail.observations[0].id)), code('OBSERVATION_CONFLICT'));
    });
    await t.test('RESET_START requires confirmation and evidence and preserves the start and pause audit', async () => {
      const actor = await f.user('NVKT');
      const queued = await create({ assigneeId: String(actor.id) }, manager);
      const evidence = { reason: 'Bắt đầu nhầm', noTechnicalActivity: true, verificationEvidence: 'Xác nhận chưa thao tác kỹ thuật' };
      await assert.rejects(change(actor, queued.id, queued.version, 'RESET_START', evidence), code('INVALID_STATE'));
      const started = (await change(actor, queued.id, queued.version, 'START')).data;
      const paused = (await change(actor, started.id, started.version, 'PAUSE', { reason: 'Bắt đầu nhầm', remainingWork: 'Chưa thực hiện' })).data;
      await assert.rejects(change(otherTech, paused.id, paused.version, 'RESET_START', evidence), code('FORBIDDEN'));
      await assert.rejects(change(manager, paused.id, paused.version, 'RESET_START', evidence), code('FORBIDDEN'));
      for (const invalid of [{ noTechnicalActivity: false }, { verificationEvidence: ' ' }, { reason: '' }]) {
        await assert.rejects(change(actor, paused.id, paused.version, 'RESET_START', { ...evidence, ...invalid }), error => error.name === 'ZodError');
      }
      await owner.user.update({ where: { id: actor.id }, data: { isActive: false } });
      const reset = (await change(manager, paused.id, paused.version, 'RESET_START', evidence)).data;
      assert.equal(reset.status, 'WAITING');
      assert.equal(reset.assigneeId, String(actor.id));
      assert.equal(reset.startedAt, null);
      assert.equal(reset.pausedAt, null);
      const { audit } = await repair.detail(manager.actor, BigInt(reset.id), {});
      assert.equal(audit.find(event => event.action === 'START').afterData.startedAt, started.startedAt);
      assert.equal(audit.find(event => event.action === 'PAUSE').afterData.pausedAt, paused.pausedAt);
      const resetAudit = audit.find(event => event.action === 'RESET_START');
      assert.equal(resetAudit.beforeData.pausedAt, paused.pausedAt);
      assert.equal(resetAudit.afterData.verificationEvidence, evidence.verificationEvidence);
    });
    await t.test('TC13 no ADMIN bypass, and auth mapping is required inside the service', async () => {
      await assert.rejects(repair.list(admin.actor, {}), code('FORBIDDEN'));
      await assert.rejects(repair.list({ id: tech.id, subject: otherTech.authUserId }, {}), code('AUTH_REQUIRED'));
      await assert.rejects(runtime.$executeRaw`DELETE FROM public.repair_audit_logs WHERE false`, sqlState('42501'));
      const anon = f.connect('anon');
      await assert.rejects(anon.$queryRaw`SELECT id FROM public.repairs`, sqlState('42501'));
    });
    await t.test('TC14 stale version rejects without editing the initial observation', async () => {
      const a = await create();
      const updated = (await change(tech, a.id, a.version, 'EDIT', { description: 'Đã xác minh lại', reason: 'Cập nhật' })).data;
      await assert.rejects(change(tech, a.id, a.version, 'EDIT', { description: 'Ghi đè', reason: 'Cũ' }), code('VERSION_CONFLICT'));
      const detail = await repair.detail(tech.actor, BigInt(a.id), {});
      assert.equal(detail.version, updated.version); assert.equal(detail.observations[0].description, 'Đã xác minh lại');
      const supplemental = (await change(tech, a.id, updated.version, 'OBSERVE', { description: 'Bổ sung' })).data;
      const started = (await change(tech, a.id, supplemental.version, 'CLAIM_START')).data;
      const excluded = (await change(tech, a.id, started.version, 'EXCLUDE', { reason: 'Trùng', duplicateOfId: detail.observations[0].id }, BigInt(supplemental.observationId))).data;
      assert.equal((await repair.detail(tech.actor, BigInt(a.id), {})).observations.find(x => x.id === excluded.observationId).excluded, true);
    });
    await t.test('TC15 same key replays one receipt and different payload is rejected', async () => {
      const asset = await f.asset(), key = 'stable-repair-key';
      const [first, second] = await Promise.all([post(tech, asset, {}, key), post(tech, asset, {}, key)]);
      assert.equal(first.data.id, second.data.id);
      assert.equal([first.replayed, second.replayed].filter(Boolean).length, 1);
      await assert.rejects(post(tech, asset, { description: 'Khác nội dung' }, key), code('IDEMPOTENCY_CONFLICT'));
      assert.equal(await owner.repairAuditLog.count({ where: { repairId: BigInt(first.data.id) } }), 1);
    });
    await t.test('CREATE replay requires current operation and read grants and scope', async () => {
      const actor = await f.user('NVKT');
      const asset = await f.asset(), key = 'create-start-replay-authorization';
      const send = () => post(actor, asset, { mode: 'START' }, key);
      const first = await send();
      assert.equal(first.data.status, 'IN_PROGRESS');
      assert.equal(first.replayed, false);
      const records = () => owner.repair.findMany({ where: { assetId: asset.id },
        include: { observations: true, auditLogs: true, requests: true } });
      const committed = await records();
      assert.equal(committed.length, 1);
      assert.equal(committed[0].auditLogs.length, 1);
      assert.equal(committed[0].requests.length, 1);
      const updateGrant = async (userId, permissionCode, data) => {
        const result = await owner.permissionScopeGrant.updateMany({ where: { userRole: { userId },
          rolePermission: { permission: { permissionCode } } }, data });
        assert.equal(result.count, 1);
      };
      for (const permission of ['repair.execute', 'repair.read', 'repair.create']) {
        await updateGrant(actor.id, permission, { isActive: false });
        await assert.rejects(send(), code('FORBIDDEN'));
        await updateGrant(actor.id, permission, { isActive: true });
        assert.deepEqual(await send(), { data: first.data, replayed: true });
      }
      for (const permission of ['repair.execute', 'repair.read', 'repair.create']) {
        await updateGrant(actor.id, permission, { locationId: f.locB.id });
        await assert.rejects(send(), code('REPAIR_NOT_FOUND'));
        await updateGrant(actor.id, permission, { locationId: f.locA.id });
      }
      assert.deepEqual(await send(), { data: first.data, replayed: true });
      assert.deepEqual(await records(), committed);

      const coordinator = await f.user('NVQLTS'), assignedAsset = await f.asset();
      const sendAssigned = () => post(coordinator, assignedAsset, { assigneeId: String(tech.id) }, 'create-assigned-replay-authorization');
      const assigned = await sendAssigned();
      await updateGrant(coordinator.id, 'repair.assign', { isActive: false });
      await assert.rejects(sendAssigned(), code('FORBIDDEN'));
      await updateGrant(coordinator.id, 'repair.assign', { isActive: true });
      assert.deepEqual(await sendAssigned(), { data: assigned.data, replayed: true });
    });
    await t.test('Asset visible but not lockable fails closed without modifying any Repair data', async () => {
      const queued = await create({ assigneeId: String(tech.id) }, manager);
      const started = await create({ mode: 'START' });
      const paused = (await change(tech, started.id, started.version, 'PAUSE', { reason: 'Chờ', remainingWork: 'Kiểm tra' })).data;
      const unassigned = await create();
      const newAsset = await f.asset();
      const assetIds = [BigInt(queued.assetId), BigInt(paused.assetId), BigInt(unassigned.assetId), newAsset.id];
      const snapshot = () => owner.repair.findMany({ where: { assetId: { in: assetIds } }, orderBy: { id: 'asc' },
        include: { observations: true, auditLogs: true, requests: true } });
      const before = await snapshot();
      const start = () => change(tech, queued.id, queued.version, 'START', {}, undefined, 'start-asset-lock');
      const resume = () => change(tech, paused.id, paused.version, 'RESUME', {}, undefined, 'resume-asset-lock');
      const claim = () => change(tech, unassigned.id, unassigned.version, 'CLAIM_START');
      const assign = () => change(manager, unassigned.id, unassigned.version, 'ASSIGN', { assigneeId: String(tech.id) });
      const observe = () => change(tech, queued.id, queued.version, 'OBSERVE', { description: 'Bổ sung' });
      const postWait = () => post(tech, newAsset, {}, 'create-asset-lock');
      const postStart = () => post(tech, newAsset, { mode: 'START' });
      await owner.$executeRaw`CREATE POLICY repair_test_asset_lock_denied ON public.assets AS RESTRICTIVE FOR UPDATE TO ips_app_runtime_v1 USING (false) WITH CHECK (false)`;
      try {
        const assetId = BigInt(queued.assetId);
        assert.deepEqual(await runtime.$queryRaw`SELECT id FROM public.assets WHERE id=${assetId}`, [{ id: assetId }]);
        assert.deepEqual(await runtime.$transaction(tx => tx.$queryRaw`SELECT id FROM public.assets WHERE id=${assetId} FOR UPDATE`), []);
        assert.equal(await runtime.$transaction(tx => new RepairRepository().inspect(tx, assetId)), 'UNKNOWN');
        for (const command of [start, resume, claim, assign, observe, postWait, postStart]) {
          await assert.rejects(command(), code('DEPENDENCY_UNAVAILABLE'));
        }
        assert.deepEqual(await snapshot(), before);
      } finally {
        await owner.$executeRaw`DROP POLICY repair_test_asset_lock_denied ON public.assets`;
      }
      for (const command of [start, resume]) {
        const result = await command();
        assert.equal(result.data.status, 'IN_PROGRESS');
        assert.equal(result.replayed, false);
      }
      assert.equal((await postWait()).data.status, 'WAITING');
    });
    await t.test('Missing RLS coverage must not return CLEAR or allow technical start', async () => {
      const asset = await f.asset();
      await owner.$executeRawUnsafe('DROP POLICY repair_test_read ON public.repairs');
      try { assert.equal(await runtime.$transaction(tx => new RepairRepository().inspect(tx, asset.id)), 'UNKNOWN'); }
      finally { await owner.$executeRawUnsafe('CREATE POLICY repair_test_read ON public.repairs FOR SELECT TO ips_app_runtime_v1 USING (true)'); }
      await owner.$executeRawUnsafe('CREATE POLICY repair_test_filter ON public.maintenance_works AS RESTRICTIVE FOR SELECT TO ips_app_runtime_v1 USING (false)');
      try { await assert.rejects(post(tech, asset, { mode: 'START' }), code('DEPENDENCY_UNAVAILABLE')); }
      finally { await owner.$executeRawUnsafe('DROP POLICY repair_test_filter ON public.maintenance_works'); }
    });
    await t.test('TC16 audit write failure rolls back repair, observation and receipt', async () => {
      const asset = await f.asset();
      await owner.$executeRawUnsafe("ALTER TABLE public.repair_audit_logs ADD CONSTRAINT repair_test_reject_create CHECK (action <> 'CREATE') NOT VALID");
      try {
        await assert.rejects(post(tech, asset));
        assert.equal(await owner.repair.count({ where: { assetId: asset.id } }), 0);
        assert.equal(await owner.repairObservation.count({ where: { assetId: asset.id } }), 0);
      } finally {
        await owner.$executeRawUnsafe("ALTER TABLE public.repair_audit_logs DROP CONSTRAINT repair_test_reject_create");
      }
    });
  } finally {
    const cleanup = await f.close();
    assert.equal(cleanup.stopped && cleanup.clusterRemoved, true);
  }
});
