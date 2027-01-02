import { createHash, randomUUID } from "node:crypto";
import { Prisma, type Asset, type PrismaClient, type Repair } from "@prisma/client";
import { z } from "zod";
import { AppError, BadRequestError, ConflictError } from "../../lib/errors";
import { databaseUnavailableError } from "../../lib/prisma-errors";
import type { CanonicalRole, Permission } from "../../lib/security/grants";
import * as schema from "./repair.schema";
import { assetDto, observationDto, originalResult, originalResultSummary, repairDto, repairResultDto, repairResultSummary } from "./repair.mapper";
import { forbidden, notFound, RepairPolicy, stateConflict, type RepairActor, type RepairTx } from "./repair.policy";
import { RepairRepository, repairWithInitial } from "./repair.repository";
import { assessmentUnavailable, equalAssessments, validatedAssessment, type RepairAssessment } from "./repair-assessment";

const actions = z.discriminatedUnion("action", [
  z.object({ action: z.literal("CLAIM_START"), body: schema.Versioned }),
  z.object({ action: z.literal("ASSIGN"), body: schema.Assign }),
  z.object({ action: z.literal("START"), body: schema.Versioned }),
  z.object({ action: z.literal("PAUSE"), body: schema.Pause }),
  z.object({ action: z.literal("RESUME"), body: schema.Resume }),
  z.object({ action: z.literal("CANCEL"), body: schema.Cancel }),
  z.object({ action: z.literal("RESET_START"), body: schema.Reset }),
  z.object({ action: z.literal("EDIT"), body: schema.Edit }),
  z.object({ action: z.literal("REVIEW_DATE"), body: schema.ReviewDate }),
  z.object({ action: z.literal("OBSERVE"), body: schema.Observe }),
  z.object({ action: z.literal("EXCLUDE"), body: schema.Exclude }),
]);
type Command = z.output<typeof actions>;
export type RepairAction = Command["action"];
const resultAction = "CONFIRM_RESULT";
const resultPermissions = ["repair.execute", "repair.result.create", "repair.assessment.update"] as const;
type Receipt = ReturnType<typeof repairDto> & { observationId?: string };
type ResultReceipt = { repair: ReturnType<typeof repairDto>; result: ReturnType<typeof repairResultDto> };
type Change = {
  patch?: Prisma.RepairUncheckedUpdateInput;
  before?: Prisma.InputJsonObject;
  evidence?: Prisma.InputJsonObject;
  observationId?: string;
};
type Context = { tx: RepairTx; actor: RepairActor; repair: Repair; now: Date };
const { openStatuses, priorities } = schema;
const open = (status: string) => openStatuses.some(value => value === status);
const eligible = (asset: Asset) => {
  if (asset.lifecycleStatus === "RETIRED") throw new ConflictError("Tài sản đã ngừng sử dụng.", "ASSET_RETIRED");
};
const activeRequired = (repair: Repair) => { if (!open(repair.status)) throw stateConflict(); };
const versionError = () => new ConflictError("Phiếu đã thay đổi. Vui lòng tải lại.", "VERSION_CONFLICT");
const receiptConflict = () => new ConflictError("Khóa yêu cầu đã được dùng cho nội dung khác.", "IDEMPOTENCY_CONFLICT");
const observationConflict = () => new ConflictError("Phát hiện không còn phù hợp với thao tác.", "OBSERVATION_CONFLICT");
const invalidOutcome = () => new BadRequestError("Kết luận, phát hiện hoặc đánh giá kỹ thuật không nhất quán.", "INVALID_OUTCOME");
const paging = (page: number, limit: number, total: number) => ({ page, limit, total, totalPages: Math.ceil(total / limit) });
const businessDay = (instant: Date) => new Date(instant.valueOf() + 7 * 3600000).toISOString().slice(0, 10);
const day = (input: string) => new Date(input + "T00:00:00.000Z");
function localDay(input: string, end = false) {
  return new Date(day(input).valueOf() + (end ? 17 : -7) * 3600000);
}
function notFuture(value: string | undefined, now: Date) {
  const date = value === undefined ? now : new Date(value);
  if (date > now) throw new BadRequestError("Thời điểm phát hiện không được ở tương lai.", "VALIDATION_ERROR");
  return date;
}
function reviewDate(value: string | null | undefined, pausedAt: Date) {
  if (value && value < businessDay(pausedAt))
    throw new BadRequestError("Ngày xem lại không được trước ngày tạm dừng.", "VALIDATION_ERROR");
  return value ? day(value) : null;
}
function requestHash(action: string, target: string, input: object) {
  return createHash("sha256").update(JSON.stringify([action, target, input])).digest("hex");
}

function validateOutcome(body: schema.ConfirmResultInput) {
  const assessment = body.assessment;
  const contains = (value: string) => body.observationDispositions.some(d => d.disposition === value);
  switch (body.outcome) {
    case "REPAIRED":
      if (!body.hasRepairActivity || !body.functionalCheckPassed || !contains("RESOLVED") || contains("UNRESOLVED") ||
        assessment.mode !== "NEW" || !["GOOD", "DEGRADED"].includes(assessment.conditionAfter)) throw invalidOutcome();
      break;
    case "NO_FAULT_FOUND":
      if (body.hasRepairActivity || contains("RESOLVED") || contains("UNRESOLVED") ||
        assessment.mode !== "NEW" || !["GOOD", "DEGRADED"].includes(assessment.conditionAfter)) throw invalidOutcome();
      break;
    case "UNRESOLVED":
      if (!contains("UNRESOLVED") ||
        (assessment.mode === "NEW" && !["DEGRADED", "BROKEN"].includes(assessment.conditionAfter))) throw invalidOutcome();
      break;
  }
}

function historyWhere(query: z.output<typeof schema.AssetHistory>): Prisma.RepairWhereInput {
  return {
    status: query.outcome ? "CLOSED" : query.status,
    priority: query.priority,
    ...(query.outcome ? { results: { some: { revisions: { some: { revisionNo: 1, outcome: query.outcome } } } } } : {}),
    detectedAt: { gte: query.detectedFrom ? localDay(query.detectedFrom) : undefined,
      lt: query.detectedTo ? localDay(query.detectedTo, true) : undefined },
  };
}

export class RepairService {
  constructor(
    private readonly db: PrismaClient,
    private readonly repo = new RepairRepository(),
    private readonly policy = new RepairPolicy(),
    private readonly assessment?: RepairAssessment,
  ) {}

  private async transaction<T>(actor: RepairActor, read: boolean, operation: (tx: RepairTx) => Promise<T>) {
    try {
      return await this.db.$transaction(async tx => {
        await this.repo.assertRuntime(tx);
        await this.policy.identity(tx, actor);
        return operation(tx);
      }, { isolationLevel: read ? "RepeatableRead" : "ReadCommitted", maxWait: 10000, timeout: 30000 });
    } catch (error) {
      if (error instanceof AppError || error instanceof z.ZodError) throw error;
      const unavailable = databaseUnavailableError(error);
      if (unavailable) throw unavailable;
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        const sql = String(error.meta?.code);
        if (error.code === "P2034" || ["40001", "40P01", "55P03"].includes(sql)) throw versionError();
        if (error.code === "P2002") {
          const duplicate = JSON.stringify(error.meta?.target);
          if (duplicate?.includes("request_key")) throw receiptConflict();
          if (duplicate?.includes("asset_id") || duplicate?.includes("repairs_one_open_asset"))
            throw new ConflictError("Tài sản đang có phiếu sửa chữa mở.", "OPEN_REPAIR_EXISTS");
        }
        if (["P2021", "P2022", "P1010"].includes(error.code) || ["42P01", "42703", "42501"].includes(sql))
          throw new AppError("Nguồn dữ liệu sửa chữa chưa cấu hình đầy đủ.", 503, "DEPENDENCY_UNAVAILABLE");
      }
      throw error;
    }
  }

  private async readReplay(tx: RepairTx, actorId: bigint, key: string, hash: string, repairId?: bigint) {
    const record = await tx.repairRequest.findUnique({ where: { actorId_requestKey: { actorId, requestKey: key } } });
    if (!record) return null;
    if (record.requestHash !== hash || (repairId !== undefined && record.repairId !== repairId)) throw receiptConflict();
    return { repairId: record.repairId, data: record.receipt as Receipt };
  }

  private recordReceipt(tx: RepairTx, actorId: bigint, key: string, hash: string, operation: string, repairId: bigint, data: Prisma.InputJsonObject) {
    return tx.repairRequest.create({ data: { actorId, requestKey: key, requestHash: hash, operation, repairId, receipt: data } });
  }

  private async assertStart(tx: RepairTx, assetId: bigint) {
    const block = await this.repo.startBlock(tx, assetId);
    if (block === "DEPENDENCY_UNAVAILABLE") throw new AppError("Kh?ng th? x?c minh xung ??t nghi?p v?.", 503, block);
    if (block) throw new ConflictError(block === "HANDOVER_PENDING"
      ? "Tài sản còn giao nhận hoặc đối chiếu chưa xử lý." : "Chưa xác minh bảo trì đã dừng kỹ thuật.", block);
  }

  private async addObservation(tx: RepairTx, actorId: bigint, repair: Repair, data: z.output<typeof schema.Observe> | schema.CreateInput,
    detectedAt: Date, now: Date, initial = false) {
    const reporter = data.reporterUserId ? BigInt(data.reporterUserId) : null;
    if (reporter && !await tx.user.findFirst({ where: { id: reporter, isActive: true }, select: { id: true } }))
      throw new BadRequestError("Người báo không hợp lệ.", "VALIDATION_ERROR");
    return tx.repairObservation.create({ data: {
      repairId: repair.id, assetId: repair.assetId, isInitial: initial, createdAt: now, recordedBy: actorId, detectedAt,
      description: data.description, reporterName: data.reporterName, reporterUserId: reporter,
    } });
  }

  private async audit(tx: RepairTx, actor: RepairActor, repair: Repair, action: string, requestKey: string, now: Date, change: Change,
    reason?: string) {
    await tx.repairAuditLog.create({ data: {
      repairId: repair.id, assetId: repair.assetId, actorId: actor.id, action, requestKey, createdAt: now, reason,
      entityType: change.observationId ? "OBSERVATION" : "REPAIR",
      entityId: change.observationId ? BigInt(change.observationId) : repair.id,
      beforeData: change.before ?? Prisma.DbNull,
      afterData: { ...repairDto(repair), ...change.evidence },
    } });
  }

  async create(actor: RepairActor, requestKey: string, input: unknown) {
    const key = schema.RequestKey.parse(requestKey);
    const body = schema.Create.parse(input);
    const assetId = BigInt(body.assetId), hash = requestHash("CREATE", body.assetId, body);
    return this.transaction(actor, false, async tx => {
      await this.repo.lockRequest(tx, actor.id, key);
      const role = body.mode === "START" ? "NVKT" : body.assigneeId ? "NVQLTS" : undefined;
      const scope = await this.policy.scope(tx, actor.id, "repair.create", role);
      await this.policy.asset(tx, assetId, scope);
      await this.repo.lockAsset(tx, assetId);
      const asset = await this.policy.asset(tx, assetId, scope);
      if (body.mode === "START") {
        await this.policy.asset(tx, assetId, await this.policy.scope(tx, actor.id, "repair.execute", "NVKT"));
      } else if (body.assigneeId) {
        await this.policy.asset(tx, assetId, await this.policy.scope(tx, actor.id, "repair.assign", "NVQLTS"));
      }
      const recovered = await this.readReplay(tx, actor.id, key, hash);
      if (recovered) {
        const visible = await this.policy.scope(tx, actor.id, "repair.read");
        if (!await tx.repair.findFirst({ where: { id: recovered.repairId, assetId, asset: { AND: [visible, { deletedAt: null }] } }, select: { id: true } }))
          throw notFound();
        return { data: recovered.data, replayed: true };
      }
      eligible(asset);
      const repairState = await this.repo.inspect(tx, assetId);
      if (repairState === "UNKNOWN") throw new AppError("Kh?ng th? x?c minh phi?u s?a ch?a.", 503, "DEPENDENCY_UNAVAILABLE");
      if (repairState === "OPEN")
        throw new ConflictError("Tài sản đang có phiếu sửa chữa mở.", "OPEN_REPAIR_EXISTS");
      const previousRepairId = body.previousRepairId ? BigInt(body.previousRepairId) : null;
      if (previousRepairId && !await tx.repair.findFirst({ where: { id: previousRepairId, assetId, status: { in: ["CLOSED", "CANCELLED"] } }, select: { id: true } }))
        throw new BadRequestError("Phiếu trước không hợp lệ.", "VALIDATION_ERROR");
      const assigneeId = body.mode === "START" ? actor.id : body.assigneeId ? BigInt(body.assigneeId) : null;
      if (body.mode === "START") {
        await this.assertStart(tx, assetId);
      } else if (assigneeId && !await this.policy.isEligibleAssignee(tx, assigneeId, assetId)) {
        throw new ConflictError("Người xử lý không đủ quyền hoặc phạm vi.", "ASSIGNEE_INELIGIBLE");
      }
      const now = await this.repo.now(tx), detectedAt = notFuture(body.detectedAt, now);
      const repair = await tx.repair.create({ data: {
        assetId, previousRepairId, repairCode: "SC-" + randomUUID(), priority: body.priority, detectedAt,
        status: body.mode === "START" ? "IN_PROGRESS" : "WAITING", startedAt: body.mode === "START" ? now : null,
        assigneeId, assignedBy: assigneeId ? actor.id : null, assignedAt: assigneeId ? now : null,
        createdBy: actor.id, createdAt: now, updatedAt: now,
        creationContext: { departmentId: asset.departmentId?.toString() ?? null, locationId: asset.locationId?.toString() ?? null, custodianId: asset.custodianId?.toString() ?? null },
      } });
      const initial = await this.addObservation(tx, actor.id, repair, body, detectedAt, now, true);
      const data = repairDto(repair);
      await this.audit(tx, actor, repair, "CREATE", key, now, { evidence: { initialObservation: observationDto(initial), mode: body.mode } });
      await this.recordReceipt(tx, actor.id, key, hash, "CREATE", repair.id, data);
      return { data, replayed: false };
    });
  }

  private async hasPermission(tx: RepairTx, actorId: bigint, assetId: bigint, permission: Permission, role?: CanonicalRole) {
    const where = await this.policy.optionalScope(tx, actorId, permission, role);
    return !!where && !!await tx.asset.findFirst({ where: { id: assetId, deletedAt: null, AND: [where] }, select: { id: true } });
  }

  private async authorize(tx: RepairTx, actor: RepairActor, repair: Repair, command: Command) {
    const assigned = repair.assigneeId === actor.id;
    const check = async (permission: Permission, role?: CanonicalRole) => {
      const scope = await this.policy.scope(tx, actor.id, permission, role);
      await this.policy.asset(tx, repair.assetId, scope);
    };
    switch (command.action) {
      case "ASSIGN": case "CANCEL":
        await check(command.action === "ASSIGN" ? "repair.assign" : "repair.cancel", "NVQLTS");
        return;
      case "OBSERVE":
        return check("repair.observe");
      case "EDIT":
        await check("repair.edit");
        return;
      case "CLAIM_START":
        await check("repair.claim", "NVKT");
        await check("repair.create", "NVKT");
        return check("repair.execute", "NVKT");
      case "PAUSE":
        if (command.body.mode === "HANDOVER") {
          if (assigned) throw forbidden();
          return check("repair.coordinate", "NVQLTS");
        }
        break;
      case "REVIEW_DATE": case "RESET_START":
        if (!assigned) return check("repair.coordinate", "NVQLTS");
        break;
      case "EXCLUDE":
        if (!assigned) throw forbidden();
        return check("repair.observe.exclude", "NVKT");
    }
    if (!assigned) throw forbidden();
    return check("repair.execute", "NVKT");
  }

  async change(actor: RepairActor, id: bigint, requestKey: string, action: RepairAction, input: unknown, observationId?: bigint) {
    const key = schema.RequestKey.parse(requestKey), command = actions.parse({ action, body: input });
    const target = observationId === undefined ? String(id) : id + "/" + observationId;
    const hash = requestHash(action, target, command.body);
    return this.transaction(actor, false, async tx => {
      await this.repo.lockRequest(tx, actor.id, key);
      const visible = await this.policy.scope(tx, actor.id, "repair.read");
      const repairWhere = { id, asset: { AND: [visible, { deletedAt: null }] } } satisfies Prisma.RepairWhereInput;
      const before = await tx.repair.findFirst({ where: repairWhere });
      if (!before) throw notFound();
      await this.repo.lockAsset(tx, before.assetId);
      const current = await tx.repair.findFirst({ where: repairWhere, select: { status: true } });
      if (!current) throw notFound();
      if (open(current.status)) await this.repo.lockRepair(tx, id);
      const repair = await tx.repair.findFirst({ where: repairWhere });
      if (!repair) throw notFound();
      const asset = await this.policy.asset(tx, repair.assetId, visible);
      await this.authorize(tx, actor, repair, command);
      // Edit ownership is mutable, so check it even on retries. State and version checks apply to new commands.
      if (command.action === "EDIT") await this.authorizeEdit(tx, actor, repair, command.body);
      if (command.action === "CLAIM_START" && repair.assigneeId && repair.assigneeId !== actor.id) throw stateConflict();
      const recovered = await this.readReplay(tx, actor.id, key, hash, id);
      if (recovered) return { data: recovered.data, replayed: true };
      if (repair.lockVersion !== BigInt(command.body.expectedVersion)) throw versionError();
      activeRequired(repair);
      // Ending or pausing an existing obligation must still be possible after a legacy asset change.
      if (!["CANCEL", "PAUSE", "RESET_START"].includes(action)) eligible(asset);
      const now = await this.repo.now(tx);
      const change = await this.transition({ tx, actor, repair, now }, command, observationId);
      const next = change.patch ? await this.repo.apply(tx, repair, now, change.patch) : repair;
      const data: Receipt = { ...repairDto(next), ...(change.observationId ? { observationId: change.observationId } : {}) };
      if (change.patch) await this.audit(tx, actor, next, action, key, now,
        { ...change, before: { ...repairDto(repair), ...change.before } }, "reason" in command.body ? command.body.reason : undefined);
      await this.recordReceipt(tx, actor.id, key, hash, action, id, data);
      return { data, replayed: false };
    });
  }

  async confirmResult(actor: RepairActor, id: bigint, requestKey: string, input: unknown) {
    const key = schema.RequestKey.parse(requestKey), body = schema.ConfirmResult.parse(input);
    const hash = requestHash(resultAction, String(id), { actorId: String(actor.id), ...body });
    return this.transaction(actor, false, async tx => {
      await this.repo.lockRequest(tx, actor.id, key);
      const visible = await this.policy.scope(tx, actor.id, "repair.read");
      const where = { id, asset: { AND: [visible, { deletedAt: null }] } } satisfies Prisma.RepairWhereInput;
      const first = await tx.repair.findFirst({ where, select: { assetId: true } });
      if (!first) throw notFound();
      const actionScopes = await Promise.all(resultPermissions.map(permission => this.policy.scope(tx, actor.id, permission, "NVKT")));
      const scope = { AND: [visible, ...actionScopes] };
      await this.policy.asset(tx, first.assetId, scope);
      await this.repo.lockAsset(tx, first.assetId);
      const asset = await this.policy.asset(tx, first.assetId, scope);
      const current = await tx.repair.findFirst({ where, select: { status: true, assigneeId: true } });
      if (!current) throw notFound();
      // CLOSED is read-only under RLS. A receipt is replayed under the request-key and Asset locks.
      const receipt = await tx.repairRequest.findUnique({ where: { actorId_requestKey: { actorId: actor.id, requestKey: key } } });
      if (receipt?.repairId === id && receipt.operation === resultAction) {
        if (current.assigneeId !== actor.id) throw forbidden();
        if (receipt.requestHash !== hash) throw receiptConflict();
        return { data: receipt.receipt as ResultReceipt, replayed: true };
      }
      if (current.status !== "IN_PROGRESS") throw stateConflict();
      if (current.assigneeId !== actor.id) throw forbidden();
      if (receipt) throw receiptConflict();

      await this.repo.lockRepair(tx, id);
      const repair = await tx.repair.findFirst({ where });
      if (!repair) throw notFound();
      if (repair.status !== "IN_PROGRESS") throw stateConflict();
      if (repair.assigneeId !== actor.id) throw forbidden();
      if (repair.lockVersion !== BigInt(body.expectedVersion)) throw versionError();
      eligible(asset);
      await this.assertStart(tx, asset.id);
      await this.repo.requireCompleteObservations(tx);
      const observations = await tx.repairObservation.findMany({ where: { repairId: id, excludedAt: null }, select: { id: true } });
      const provided = new Set(body.observationDispositions.map(d => d.observationId));
      if (provided.size !== body.observationDispositions.length || provided.size !== observations.length ||
        observations.some(o => !provided.has(String(o.id)))) throw observationConflict();
      validateOutcome(body);

      const { now, instant } = await this.repo.resultClock(tx);
      const provider = this.assessment;
      if (!provider) throw assessmentUnavailable();
      const before = validatedAssessment(await provider.read(tx, asset.id));
      if (!before || before.effectiveCondition !== asset.conditionStatus) throw assessmentUnavailable();
      if (before.assetVersion !== BigInt(body.expectedAssetVersion))
        throw new ConflictError("Phiên bản hồ sơ tài sản đã thay đổi.", "ASSET_VERSION_CONFLICT");
      const decision = body.assessment;
      const assessment = decision.mode === "NEW" ? {
        assetId: asset.id, conditionAfter: decision.conditionAfter,
        assessedAt: decision.assessedAt, evidence: decision.evidence,
      } : null;
      let after = before;
      if (assessment) {
        if (assessment.assessedAt > instant)
          throw new BadRequestError("Thời điểm đánh giá không được ở tương lai.", "VALIDATION_ERROR");
        if (before.effectiveAssessedAt && assessment.assessedAt <= before.effectiveAssessedAt)
          throw new ConflictError("Đánh giá kỹ thuật đã cũ.", "STALE_ASSESSMENT");
        const prepared = validatedAssessment(await provider.prepareNew(tx, assessment, before));
        if (!prepared || prepared.effectiveCondition !== assessment.conditionAfter ||
          prepared.effectiveAssessedAt !== assessment.assessedAt ||
          prepared.assetVersion <= before.assetVersion) throw assessmentUnavailable();
        after = prepared;
      }

      const { resultId, revisionId } = await this.repo.insertFinalResult(tx, {
        repairId: id, assetId: asset.id, content: body.content, notes: body.notes,
        hasRepairActivity: body.hasRepairActivity, functionalCheckPassed: body.functionalCheckPassed,
        assessmentMode: decision.mode, conditionBefore: before.effectiveCondition, conditionAfter: after.effectiveCondition,
        assessmentEvidence: decision.mode === "NEW" ? decision.evidence : decision.reason, assessedAt: assessment?.assessedAt ?? null,
        assetVersionBefore: before.assetVersion, assetVersionAfter: after.assetVersion, confirmedBy: actor.id,
        confirmedAt: instant, outcome: body.outcome,
      });
      if (body.observationDispositions.length) {
        await tx.repairRevisionObservation.createMany({ data: body.observationDispositions.map(d => ({
          revisionId, repairId: id, observationId: BigInt(d.observationId), disposition: d.disposition, evidence: d.evidence,
        })) });
      }
      if (assessment) {
        const applied = validatedAssessment(await provider.applyNew(tx, { ...assessment, before, after, actorId: actor.id, resultId }));
        if (!applied || !equalAssessments(after, applied)) throw assessmentUnavailable();
      }
      const closed = await this.repo.closeWithResult(tx, repair, instant);
      const saved = await tx.repairResult.findUniqueOrThrow({ where: { id: resultId }, include: originalResult });
      const data = { repair: repairDto(closed, body.outcome), result: repairResultDto(saved, assessment?.assessedAt ?? null) };
      await this.audit(tx, actor, closed, resultAction, key, now, {
        before: repairDto(repair),
        evidence: { finalOutcome: body.outcome, resultId: String(resultId), revisionId: String(revisionId),
          conditionBefore: before.effectiveCondition, conditionAfter: after.effectiveCondition,
          assetVersionBefore: String(before.assetVersion), assetVersionAfter: String(after.assetVersion) },
      });
      await this.recordReceipt(tx, actor.id, key, hash, resultAction, id, data);
      return { data, replayed: false };
    });
  }

  private async authorizeEdit(tx: RepairTx, actor: RepairActor, repair: Repair, body: z.output<typeof schema.Edit>) {
    const manager = await this.hasPermission(tx, actor.id, repair.assetId, "repair.edit", "NVQLTS");
    const technician = await this.hasPermission(tx, actor.id, repair.assetId, "repair.edit", "NVKT");
    const creator = repair.assigneeId === null && repair.createdBy === actor.id && (manager || technician);
    const assigned = repair.assigneeId === actor.id && technician;
    if ((body.description !== undefined || body.detectedAt !== undefined) && !creator && !assigned) throw forbidden();
    if (body.priority !== undefined && !manager && !creator && !assigned) throw forbidden();
  }

  private async transition({ tx, actor, repair, now }: Context, command: Command, observationId?: bigint): Promise<Change> {
    switch (command.action) {
      case "ASSIGN": {
        if (repair.status !== "WAITING" && repair.status !== "PAUSED") throw stateConflict();
        const id = BigInt(command.body.assigneeId);
        if (!await this.policy.isEligibleAssignee(tx, id, repair.assetId))
          throw new ConflictError("Người xử lý không đủ quyền hoặc phạm vi.", "ASSIGNEE_INELIGIBLE");
        if (repair.assigneeId === id) return {};
        if (repair.assigneeId && !command.body.reason) throw new BadRequestError("Cần lý do đổi người.", "VALIDATION_ERROR");
        return { patch: { assigneeId: id, assignedBy: actor.id, assignedAt: now } };
      }
      case "START": case "CLAIM_START": {
        if (repair.status !== "WAITING" || (command.action === "CLAIM_START" ? repair.assigneeId !== null : repair.assigneeId !== actor.id)) throw stateConflict();
        await this.assertStart(tx, repair.assetId);
        return { patch: { status: "IN_PROGRESS", startedAt: now,
          ...(command.action === "CLAIM_START" ? { assigneeId: actor.id, assignedBy: actor.id, assignedAt: now } : {}) } };
      }
      case "PAUSE": {
        if (repair.status !== "IN_PROGRESS") throw stateConflict();
        return {
          patch: { status: "PAUSED", pausedAt: now, reviewDate: reviewDate(command.body.reviewDate, now),
            technicalActivityDeclared: repair.technicalActivityDeclared || command.body.technicalActivityDeclared },
          evidence: { mode: command.body.mode, remainingWork: command.body.remainingWork },
        };
      }
      case "RESUME": {
        if (repair.status !== "PAUSED" || !repair.pausedAt) throw stateConflict();
        const latest = await tx.repairAuditLog.findFirst({ where: { repairId: repair.id, action: { in: ["PAUSE", "ASSIGN"] } },
          orderBy: { id: "desc" }, select: { action: true } });
        if (latest?.action !== "PAUSE" && !command.body.handoverCheck)
          throw new BadRequestError("Cần xác nhận đã kiểm tra việc bàn giao.", "VALIDATION_ERROR");
        await this.assertStart(tx, repair.assetId);
        return { patch: { status: "IN_PROGRESS", pausedAt: null, reviewDate: null },
          evidence: { handoverCheck: command.body.handoverCheck ?? null } };
      }
      case "REVIEW_DATE":
        if (repair.status !== "PAUSED" || !repair.pausedAt) throw stateConflict();
        return { patch: { reviewDate: reviewDate(command.body.reviewDate, repair.pausedAt) }, evidence: { coordinationNote: command.body.coordinationNote ?? null } };
      case "CANCEL":
        if (repair.status !== "WAITING" || repair.technicalActivityDeclared) throw stateConflict();
        return { patch: { status: "CANCELLED", cancelledAt: now, cancelledBy: actor.id, cancelReason: command.body.reason } };
      case "RESET_START":
        if ((repair.status !== "IN_PROGRESS" && repair.status !== "PAUSED") || repair.technicalActivityDeclared) throw stateConflict();
        if (repair.assigneeId !== actor.id && repair.assigneeId && await this.policy.isEligibleAssignee(tx, repair.assigneeId, repair.assetId))
          throw forbidden();
        return { patch: { status: "WAITING", startedAt: null, pausedAt: null, reviewDate: null },
          evidence: { verificationEvidence: command.body.verificationEvidence, noTechnicalActivity: true } };
      case "EDIT": {
        const { detectedAt, description, priority } = command.body;
        if (detectedAt === undefined && description === undefined) return { patch: { priority } };
        if (repair.status !== "WAITING" || repair.technicalActivityDeclared) throw stateConflict();
        const initial = await tx.repairObservation.findFirst({ where: { repairId: repair.id, isInitial: true } });
        if (initial?.sourceType !== "DIRECT" || initial.excludedAt) throw observationConflict();
        const date = detectedAt === undefined ? repair.detectedAt : notFuture(detectedAt, now);
        const updated = await tx.repairObservation.update({ where: { id: initial.id }, data: { description, detectedAt: date } });
        return { patch: { detectedAt: date, priority }, before: { initialObservation: observationDto(initial) },
          evidence: { initialObservation: observationDto(updated) } };
      }
      case "OBSERVE": {
        const item = await this.addObservation(tx, actor.id, repair, command.body, notFuture(command.body.detectedAt, now), now);
        return { patch: {}, observationId: String(item.id), evidence: { observation: observationDto(item) } };
      }
      case "EXCLUDE": {
        const item = await tx.repairObservation.findFirst({ where: { id: observationId, repairId: repair.id } });
        if (observationId === undefined || !item) throw notFound();
        if (item.excludedAt) throw observationConflict();
        const duplicateOfId = command.body.duplicateOfId ? BigInt(command.body.duplicateOfId) : null;
        if (duplicateOfId && (duplicateOfId === observationId || !await tx.repairObservation.findFirst({
          where: { id: duplicateOfId, repairId: repair.id, excludedAt: null }, select: { id: true },
        }))) throw observationConflict();
        if (repair.technicalActivityDeclared && await tx.repairObservation.count({ where: { repairId: repair.id, excludedAt: null } }) <= 1)
          throw observationConflict();
        const updated = await tx.repairObservation.update({ where: { id: observationId },
          data: { excludedAt: now, excludedBy: actor.id, excludeReason: command.body.reason, duplicateOfId } });
        return { patch: {}, observationId: String(updated.id), before: { observation: observationDto(item) }, evidence: { observation: observationDto(updated) } };
      }
    }
  }

  private async coordination(tx: RepairTx, base: Prisma.RepairWhereInput) {
    const people = await tx.repair.findMany({ where: { AND: [base, { assigneeId: { not: null }, status: { in: [...openStatuses] } }] },
      distinct: ["assigneeId"], select: { assigneeId: true } });
    const or: Prisma.RepairWhereInput[] = [];
    for (const { assigneeId } of people) {
      if (!assigneeId) continue;
      const scope = await this.policy.technicianScope(tx, assigneeId);
      or.push({ assigneeId, ...(scope ? { asset: { NOT: scope } } : {}) });
    }
    return { status: { in: [...openStatuses] }, OR: or } satisfies Prisma.RepairWhereInput;
  }

  async list(actor: RepairActor, input: unknown) {
    const q = schema.List.parse(input);
    return this.transaction(actor, true, async tx => {
      const scope = await this.policy.scope(tx, actor.id, "repair.read");
      const query: Prisma.RepairWhereInput = {
        ...historyWhere(q),
        asset: { AND: [scope, { deletedAt: null }] },
        assetId: q.assetId ? BigInt(q.assetId) : undefined,
        assigneeId: q.mine ? actor.id : q.assigneeId ? BigInt(q.assigneeId) : q.unassigned === undefined ? undefined : q.unassigned ? null : { not: null },
        ...(q.reviewDateFrom || q.reviewDateTo ? { reviewDate: { gte: q.reviewDateFrom ? day(q.reviewDateFrom) : undefined,
          lte: q.reviewDateTo ? day(q.reviewDateTo) : undefined } } : {}),
      };
      const canSearchAsset = q.q ? await this.policy.optionalScope(tx, actor.id, "asset.read") : null;
      if (q.q) {
        const term = { contains: q.q.replace(/[\\%_]/g, "\\$&"), mode: "insensitive" as const };
        query.OR = [{ repairCode: term }, ...(canSearchAsset ? [{ asset: { AND: [canSearchAsset, { OR: [{ assetCode: term }, { assetName: term }] }] } }] : [])];
      }
      const coordination = await this.coordination(tx, query);
      const where = { AND: [query, ...(q.needsCoordination === undefined ? [] : [q.needsCoordination ? coordination : { NOT: coordination }])] };
      const counts = await tx.repair.groupBy({ by: ["status", "priority"], where, _count: { _all: true } });
      const total = counts.reduce((n, row) => n + row._count._all, 0);
      const countOpen = counts.filter(row => open(row.status)).reduce((n, row) => n + row._count._all, 0);
      const cancelled = counts.filter(row => row.status === "CANCELLED").reduce((n, row) => n + row._count._all, 0);
      const closed = total - countOpen - cancelled;
      const outcomeCounts = closed ? await tx.repairResultRevision.groupBy({
        by: ["outcome"], _count: { _all: true },
        where: { revisionNo: 1, result: { repair: { AND: [where, { status: "CLOSED" }] } } },
      }) : [];
      const countOutcome = (outcome: typeof schema.outcomes[number]) =>
        outcomeCounts.find(row => row.outcome === outcome)?._count._all ?? 0;
      const buckets = priorities.map(priority => ({
        count: counts.filter(row => open(row.status) && row.priority === priority).reduce((n, row) => n + row._count._all, 0),
        filter: { priority, status: { in: [...openStatuses] } }, direction: "asc" as const,
      }));
      const ranges = [...buckets, { count: total - countOpen, filter: { status: { notIn: [...openStatuses] } }, direction: "desc" as const }];
      let skip = (q.page - 1) * q.limit;
      const include = { ...repairWithInitial, results: { include: originalResultSummary } } satisfies Prisma.RepairInclude;
      const rows: Prisma.RepairGetPayload<{ include: typeof include }>[] = [];
      for (const range of ranges) {
        if (rows.length === q.limit) break;
        if (skip >= range.count) { skip -= range.count; continue; }
        rows.push(...await tx.repair.findMany({ where: { AND: [where, range.filter] }, include,
          skip, take: q.limit - rows.length, orderBy: [{ detectedAt: range.direction }, { id: range.direction }] }));
        skip = 0;
      }
      const ids = rows.map(row => row.id);
      const flagged = new Set(ids.length ? (await tx.repair.findMany({ where: { id: { in: ids }, AND: [coordination] },
        select: { id: true } })).map(row => row.id) : []);
      return { data: rows.map(row => ({ ...repairDto(row, row.results[0]?.revisions[0]?.outcome ?? null),
        description: row.observations[0]?.description ?? null,
        needsCoordination: flagged.has(row.id) })), pagination: paging(q.page, q.limit, total),
        summary: { open: countOpen, closed, cancelled, repaired: countOutcome("REPAIRED"),
          noFaultFound: countOutcome("NO_FAULT_FOUND"), unresolved: countOutcome("UNRESOLVED") } };
    });
  }

  async assetHistory(actor: RepairActor, assetId: bigint, input: unknown) {
    const q = schema.AssetHistory.parse(input);
    return this.transaction(actor, true, async tx => {
      const scope = await this.policy.scope(tx, actor.id, "repair.read");
      const asset = await this.policy.asset(tx, assetId, scope);
      const where = { ...historyWhere(q), assetId, asset: { AND: [scope, { deletedAt: null }] } } satisfies Prisma.RepairWhereInput;
      const total = await tx.repair.count({ where });
      const rows = await tx.repair.findMany({
        where, include: { ...repairWithInitial, results: { include: originalResultSummary } },
        skip: (q.page - 1) * q.limit, take: q.limit, orderBy: [{ detectedAt: "desc" }, { id: "desc" }],
      });
      const assessedTimes = await this.repo.resultAssessmentTimes(tx, rows.flatMap(row => row.results.map(result => result.id)));
      return {
        data: rows.map(row => {
          const saved = row.results[0];
          const result = saved ? repairResultSummary(saved, assessedTimes.get(saved.id) ?? null) : null;
          const repairId = String(row.id);
          return {
            repairId, repairCode: row.repairCode, assetId: String(row.assetId), status: row.status, priority: row.priority,
            detectedAt: row.detectedAt.toISOString(), assigneeId: row.assigneeId?.toString() ?? null,
            initialSource: row.initialSource, previousRepairId: row.previousRepairId?.toString() ?? null,
            description: row.observations[0]?.description ?? null, closedAt: row.closedAt?.toISOString() ?? null,
            finalOutcome: result?.effectiveOutcome ?? null, result,
            detailPath: "/api/repairs/" + repairId, auditPath: "/api/repairs/" + repairId + "?auditPage=1",
          };
        }),
        currentAsset: await this.hasPermission(tx, actor.id, asset.id, "asset.read") ? assetDto(asset) : null,
        pagination: paging(q.page, q.limit, total),
      };
    });
  }

  async detail(actor: RepairActor, id: bigint, input: unknown) {
    const q = schema.Detail.parse(input);
    return this.transaction(actor, true, async tx => {
      const scope = await this.policy.scope(tx, actor.id, "repair.read");
      const repair = await tx.repair.findFirst({ where: { id, asset: { AND: [scope, { deletedAt: null }] } },
        include: { observations: { orderBy: [{ detectedAt: "asc" }, { id: "asc" }] }, asset: true,
          results: { include: originalResult } } });
      if (!repair) throw notFound();
      const canReadAsset = await this.hasPermission(tx, actor.id, repair.assetId, "asset.read");
      const auditTotal = await tx.repairAuditLog.count({ where: { repairId: id } });
      const audit = await tx.repairAuditLog.findMany({ where: { repairId: id }, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (q.auditPage - 1) * q.auditLimit, take: q.auditLimit });
      const inScope = (permission: Permission, role?: CanonicalRole) => this.hasPermission(tx, actor.id, repair.assetId, permission, role);
      const allowedActions: (RepairAction | typeof resultAction)[] = [];
      const blockReasons: string[] = [];
      let assessmentContext: { assetVersion: string; effectiveCondition: string; effectiveAssessedAt: string | null } | null = null;
      const needsCoordination = open(repair.status) && !!repair.assigneeId && !await this.policy.isEligibleAssignee(tx, repair.assigneeId, repair.assetId);
      if (open(repair.status)) {
        const assigned = repair.assigneeId === actor.id;
        const executes = assigned && await inScope("repair.execute", "NVKT");
        const coordinates = await inScope("repair.coordinate", "NVQLTS");
        const startAction = repair.status === "WAITING" && !repair.assigneeId && await inScope("repair.claim", "NVKT")
          && await inScope("repair.create", "NVKT") && await inScope("repair.execute", "NVKT") ? "CLAIM_START"
          : executes && repair.status === "WAITING" ? "START" : executes && repair.status === "PAUSED" ? "RESUME" : null;
        const retired = repair.asset.lifecycleStatus === "RETIRED";
        if (retired) blockReasons.push("ASSET_RETIRED");
        if (startAction && !retired) {
          const block = await this.repo.startBlock(tx, repair.assetId);
          if (block) blockReasons.push(block); else allowedActions.push(startAction);
        }
        if (!retired && await inScope("repair.observe")) allowedActions.push("OBSERVE");
        if (!retired && assigned && await inScope("repair.observe.exclude", "NVKT") &&
          repair.observations.filter(o => !o.excludedAt).length > (repair.technicalActivityDeclared ? 1 : 0)) allowedActions.push("EXCLUDE");
        if (!retired && ["WAITING", "PAUSED"].includes(repair.status) && await inScope("repair.assign", "NVQLTS")) allowedActions.push("ASSIGN");
        if (repair.status === "WAITING" && !repair.technicalActivityDeclared && await inScope("repair.cancel", "NVQLTS")) allowedActions.push("CANCEL");
        if (repair.status === "IN_PROGRESS" && (executes || !assigned && coordinates)) allowedActions.push("PAUSE");
        if (repair.status === "PAUSED" && !retired && (executes || !assigned && coordinates)) allowedActions.push("REVIEW_DATE");
        if (repair.status !== "WAITING" && !repair.technicalActivityDeclared && (executes || !assigned && coordinates && needsCoordination)) allowedActions.push("RESET_START");
        if (!retired && (await inScope("repair.edit", "NVQLTS") ||
          (assigned || !repair.assigneeId && repair.createdBy === actor.id) && await inScope("repair.edit", "NVKT"))) allowedActions.push("EDIT");
        if (repair.status === "IN_PROGRESS" && !retired && executes &&
          await inScope("repair.result.create", "NVKT") && await inScope("repair.assessment.update", "NVKT")) {
          const snapshot = validatedAssessment(await this.assessment?.read(tx, repair.assetId));
          if (!snapshot || snapshot.effectiveCondition !== repair.asset.conditionStatus) {
            blockReasons.push("ASSESSMENT_UNAVAILABLE");
          } else {
            assessmentContext = { assetVersion: String(snapshot.assetVersion), effectiveCondition: snapshot.effectiveCondition,
              effectiveAssessedAt: snapshot.effectiveAssessedAt };
          }
          const conflict = await this.repo.startBlock(tx, repair.assetId);
          if (conflict) blockReasons.push(conflict);
          if (assessmentContext && !conflict) allowedActions.push(resultAction);
        }
      }
      const saved = repair.results[0];
      const result = saved ? repairResultDto(saved, (await this.repo.resultAssessmentTimes(tx, [saved.id])).get(saved.id) ?? null) : null;
      return { ...repairDto(repair, result?.effectiveOutcome ?? null), creationContext: canReadAsset ? repair.creationContext : null,
        currentAsset: canReadAsset ? assetDto(repair.asset) : null, observations: repair.observations.map(observationDto),
        needsCoordination, allowedActions, blockReasons, result, assessmentContext,
        audit: audit.map(event => ({ id: String(event.id), action: event.action, actorId: String(event.actorId),
          entityType: event.entityType, entityId: String(event.entityId), reason: event.reason, beforeData: event.beforeData,
          afterData: event.afterData, createdAt: event.createdAt.toISOString() })), auditPagination: paging(q.auditPage, q.auditLimit, auditTotal),
      };
    });
  }
}
