import { Prisma, type PrismaClient } from "@prisma/client";
import { ConflictError, NotFoundError } from "../../lib/errors";
import { addDays, businessDateFromInstant, MAX_DATE } from "./maintenance.calendar";
import { MaintenanceAuthorization } from "./maintenance-authorization";
import { MaintenanceAuditRepository } from "./maintenance-audit.repository";
import { MaintenanceGenerationService } from "./maintenance-generation.service";
import { MaintenanceLifecycleRepository } from "./maintenance-lifecycle.repository";
import { maintenanceFailure, planWriteView } from "./maintenance-plan.mapper";
import { entityId, parseInput, type Actor, type MaintenanceTx } from "./maintenance-plan.types";
import { LifecycleInput, SYNCHRONOUS_LIFECYCLE_LIMITS, validateLifecycleLimits, lifecycleIncomplete,
  type LifecycleAction, type LifecycleLimits } from "./maintenance-lifecycle.types";
import { openMetadataSession } from "./maintenance-metadata.repository";
import { assessGlobalEnd, assertEndCertificate } from "./maintenance-end-assessment.proof";

const missing = () => new NotFoundError("Maintenance resource not found.", "MAINTENANCE_NOT_FOUND");
export class MaintenanceLifecycleService {
  private readonly generation: MaintenanceGenerationService;
  private readonly limits: Readonly<LifecycleLimits>;
  constructor(private readonly db: PrismaClient, private readonly repository = new MaintenanceLifecycleRepository(),
    private readonly authorization = new MaintenanceAuthorization(undefined, repository),
    private readonly audit = new MaintenanceAuditRepository(), limits: LifecycleLimits = SYNCHRONOUS_LIFECYCLE_LIMITS) {
    this.limits = validateLifecycleLimits(limits);
    this.generation = new MaintenanceGenerationService(repository, audit);
  }
  pausePlan(actor: Actor, id: bigint, input: unknown) { return this.mutate("PAUSE", actor, id, input); }
  resumePlan(actor: Actor, id: bigint, input: unknown) { return this.mutate("RESUME", actor, id, input); }
  endPlan(actor: Actor, id: bigint, input: unknown) { return this.mutate("END", actor, id, input); }
  private async mutate(action: LifecycleAction, actor: Actor, id: bigint, input: unknown) {
    entityId(id); const data = parseInput(LifecycleInput, input);
    try {
      return await this.db.$transaction(async (tx: MaintenanceTx) => {
        const started = performance.now(), repo = this.repository;
        await repo.assertRuntime(tx);
        await tx.$executeRaw`SELECT set_config('statement_timeout',${String(this.limits.statementTimeoutMs)},true)`;
        const initial = await this.authorization.authorize(tx, actor, "maintenance.plan.manage");
        const located = await repo.find(tx, id, initial); if (!located) throw missing();
        await repo.lockAsset(tx, located.assetId); await repo.lockPlan(tx, id);
        const scope = await this.authorization.authorize(tx, actor, "maintenance.plan.manage");
        const plan = await repo.find(tx, id, scope); if (!plan) throw missing();
        const asset = await this.authorization.assertAsset(tx, plan.assetId, scope);
        // Business eligibility precedes stale-version diagnostics, including replays.
        if (asset.lifecycleStatus === "RETIRED" || (action === "PAUSE" ? plan.status !== "ACTIVE"
          : action === "RESUME" ? plan.status !== "PAUSED" : !["ACTIVE", "PAUSED"].includes(plan.status)))
          throw new ConflictError("Maintenance plan state is not eligible.", "INVALID_STATE");
        const revision = await repo.currentRevision(tx, id);
        if (plan.lockVersion !== BigInt(data.expectedVersion) || revision.revisionNo !== data.expectedRevisionNo)
          throw new ConflictError("Maintenance version/revision changed.", "REVISION_CONFLICT");
        if (plan.lockVersion === BigInt("9223372036854775807")) throw lifecycleIncomplete();
        await repo.assertNoLiveResume(tx, id);
        const now = await repo.now(tx), today = businessDateFromInstant(now.toISOString());
        const fresh = async () => {
          if (performance.now() - started > this.limits.maxDurationMs) throw lifecycleIncomplete();
          const currentScope = await this.authorization.authorize(tx, actor, "maintenance.plan.manage");
          const currentAsset = await this.authorization.assertAsset(tx, plan.assetId, currentScope);
          if (currentAsset.lifecycleStatus === "RETIRED") throw lifecycleIncomplete();
          const time = await repo.now(tx);
          if (businessDateFromInstant(time.toISOString()) !== today) throw lifecycleIncomplete();
          return time;
        };
        let auditBytes = 0;
        const append = async (value: Parameters<MaintenanceAuditRepository["append"]>[1]) => {
          auditBytes += Buffer.byteLength(JSON.stringify(value, (_, v) => typeof v === "bigint" ? String(v) : v), "utf8");
          if (auditBytes > this.limits.maxAuditBytes) throw lifecycleIncomplete();
          await this.audit.append(tx, value);
        };
        const pauses = await repo.openPauses(tx, id);
        if (plan.status === "PAUSED" ? pauses.length !== 1 : pauses.length !== 0) throw lifecycleIncomplete();
        if (pauses.some(p => businessDateFromInstant(p.pausedAt.toISOString()) > today)) throw lifecycleIncomplete();
        let generated: Awaited<ReturnType<MaintenanceGenerationService["runSynchronous"]>> | null = null;
        if (action === "RESUME") {
          if (await repo.inProgress(tx, id)) throw new ConflictError("Maintenance work is in progress.", "INVALID_STATE");
          // Validate complete cancelled-inclusive facts before changing state. Both
          // following writes are real DB writes, visible only in this transaction.
          await repo.loadComplete(tx, [plan]);
          await repo.closePause(tx, pauses[0].id, actor.id, now);
          await repo.candidateActive(tx, plan);
          generated = await this.generation.runSynchronous(tx, id, now,
            today > "9999-12-24" ? MAX_DATE : addDays(today, 7), this.limits);
          auditBytes += generated.estimatedAuditBytes;
          await append({ assetId: plan.assetId, planId: id, entityType: "PAUSE", entityId: pauses[0].id,
            action: "CLOSE_PAUSE", actorId: actor.id, beforeData: { resumedAt: null },
            afterData: { resumedAt: now.toISOString(), resumedBy: actor.id }, reason: data.reason, now });
        } else {
          const session = action === "END" ? await openMetadataSession(tx, actor, { planId: id, expectedVersion: plan.lockVersion,
            expectedRevisionNo: revision.revisionNo, purpose: "END" }, { pageSize: 64, maxFacts: 1000000, maxQueries: 10000,
            maxPayloadBytes: 128 * 1024 * 1024, maxCalendarProbes: 2000000, maxResidentFacts: 2048,
            maxDurationMs: this.limits.maxDurationMs, statementTimeoutMs: this.limits.statementTimeoutMs }) : null;
          const assessment = session ? await assessGlobalEnd(session) : null;
          if (assessment && assessment.kind !== "NO_BLOCKER_IN_COMPLETE_CONTEXT")
            throw new ConflictError(assessment.kind === "BLOCKER_FOUND" ? "Maintenance obligations prevent End." : "Maintenance End assessment is incomplete.", "INVALID_STATE");
          if (action === "PAUSE" && await repo.inProgress(tx, id))
            throw new ConflictError("Maintenance work is in progress.", "INVALID_STATE");
          const effects = await repo.futureEffects(tx, plan, today, this.limits.maxEffects);
          repo.assertEffects(effects, this.limits.maxEffects);
          if (Buffer.byteLength(JSON.stringify(effects, (_, v) => typeof v === "bigint" ? String(v) : v), "utf8")
            + effects.length * (2 * Buffer.byteLength(data.reason, "utf8") + 2048) > this.limits.maxAuditBytes) throw lifecycleIncomplete();
          await fresh();
          if (session && assessment?.kind === "NO_BLOCKER_IN_COMPLETE_CONTEXT") await assertEndCertificate(session, assessment.certificate);
          // The certificate is consumed against this same TX before our own
          // effects. It is neither serialized nor reused after changing facts.
          for (const effect of effects) {
            if (effect.workId !== null) {
              await repo.cancelWork(tx, effect.workId, actor.id, data.reason, now);
              await append({ assetId: plan.assetId, planId: id, entityType: "WORK", entityId: effect.workId,
                action: action === "PAUSE" ? "CANCEL_FOR_PAUSE" : "CANCEL_FOR_END", actorId: actor.id,
                beforeData: { status: effect.workStatus }, afterData: { status: "CANCELLED", periodId: effect.periodId }, reason: data.reason, now });
            }
            await repo.excludePeriod(tx, effect.periodId, now);
            await append({ assetId: plan.assetId, planId: id, entityType: "PERIOD", entityId: effect.periodId, action: "EXCLUDE_PERIOD", actorId: actor.id,
              beforeData: { status: "OPEN" }, afterData: { status: "NOT_APPLICABLE", sequenceNo: effect.sequenceNo }, reason: data.reason, now });
          }
          if (action === "PAUSE") {
            const pause = await repo.openPause(tx, id, actor.id, data.reason, now);
            await append({ assetId: plan.assetId, planId: id, entityType: "PAUSE", entityId: pause.id, action: "OPEN_PAUSE", actorId: actor.id,
              afterData: { pausedAt: pause.pausedAt.toISOString(), pausedBy: actor.id }, reason: data.reason, now });
          }
        }
        const finalTime = await fresh(), state = action === "PAUSE" ? "PAUSED" : action === "RESUME" ? "ACTIVE" : "ENDED";
        const updated = await repo.finish(tx, plan, action === "RESUME" ? "ACTIVE" : plan.status as "ACTIVE" | "PAUSED", state, actor.id, data.reason, finalTime);
        await append({ assetId: plan.assetId, planId: id, entityType: "PLAN", entityId: id,
          action: action === "PAUSE" ? "PAUSE_PLAN" : action === "RESUME" ? "RESUME_PLAN" : "END_PLAN", actorId: actor.id,
          beforeData: { status: plan.status, version: plan.lockVersion }, afterData: { status: state, version: updated.lockVersion }, reason: data.reason, now: finalTime });
        await fresh();
        return { ...planWriteView(updated, revision), endedAt: updated.endedAt?.toISOString() ?? null,
          endReason: updated.endReason, generation: generated };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, maxWait: 15000, timeout: 30000 });
    } catch (error) { maintenanceFailure(error); }
  }
}
