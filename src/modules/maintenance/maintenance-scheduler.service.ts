// Trusted server-only system entry. The CLI supplies exact stage12/profile
// preflight; there is no human actor, grant override, timer or HTTP consumer.
import { Prisma, type PrismaClient } from "@prisma/client";
import { AppError } from "../../lib/errors";
import { addDays, businessDateFromInstant, MAX_DATE } from "./maintenance.calendar";
import { MaintenancePlanRepository } from "./maintenance-plan.repository";
import { MaintenanceAuditRepository } from "./maintenance-audit.repository";
import { MaintenanceGenerationService } from "./maintenance-generation.service";
import { SchedulerState, SchedulerOptions, schedulerInput, type SchedulerContinuation, type SchedulerSummary } from "./maintenance-scheduler.types";
import type { MaintenanceTx } from "./maintenance-plan.types";

export function schedulerError(error: unknown): { code: string; transient: boolean } {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    const state = String(error.meta?.code ?? "");
    if (error.code === "P2034" || error.code === "P2010" && ["40001", "40P01"].includes(state))
      return { code: "TRANSACTION_RETRY", transient: true };
    if (["23503", "23514", "42501"].includes(state)) return { code: `DB_${state}`, transient: false };
    return { code: "DATABASE_FAILURE", transient: false };
  }
  if (error instanceof AppError && ["VALIDATION_ERROR", "INVALID_STATE", "AUTHORIZATION_NOT_CONFIGURED", "SCHEDULER_DATE_CHANGED"].includes(error.code))
    return { code: error.code, transient: false };
  return { code: "SCHEDULER_PLAN_FAILED", transient: false };
}
export class MaintenanceSchedulerService {
  private readonly generation: MaintenanceGenerationService;
  constructor(private readonly db: PrismaClient, private readonly verify: () => Promise<unknown>,
    private readonly repository = new MaintenancePlanRepository(), audit = new MaintenanceAuditRepository()) {
    if (typeof verify !== "function") throw new AppError("Scheduler preflight is required.", 503, "AUTHORIZATION_NOT_CONFIGURED");
    this.generation = new MaintenanceGenerationService(repository, audit);
  }
  private transaction<T>(read: boolean, action: (tx: MaintenanceTx) => Promise<T>) {
    return this.db.$transaction(async tx => {
      if (read) await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      await tx.$executeRaw`SET LOCAL statement_timeout='10s'`;
      await this.repository.assertRuntime(tx);
      return action(tx);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, maxWait: 15000, timeout: 30000 });
  }
  private batch(id: bigint, assetId: bigint, slots: number) {
    return this.transaction(false, async tx => {
      const repo = this.repository;
      await repo.lockAsset(tx, assetId); await repo.lockPlan(tx, id);
      const p = await repo.schedulerTarget(tx, id);
      if (!p || p.assetId !== assetId || p.status !== "ACTIVE" || !p.asset || p.asset.deletedAt !== null
        || p.asset.lifecycleStatus === "RETIRED" || await repo.schedulerLiveResume(tx, id)) return null;
      const now = await repo.now(tx), today = businessDateFromInstant(now.toISOString());
      const rows = (await repo.loadComplete(tx, [p])).get(id)!;
      const answer = await this.generation.run(tx, rows, true, now, today > "9999-12-24" ? MAX_DATE : addDays(today, 7),
        { catchUp: true, maxSlots: slots, initiator: null });
      if (businessDateFromInstant((await repo.now(tx)).toISOString()) !== today)
        throw new AppError("Scheduler business date changed; batch rolled back.", 409, "SCHEDULER_DATE_CHANGED");
      return { ...answer, today, advanced: answer.cursor !== BigInt(p.generationCursorSequenceNo) };
    });
  }
  async run(input: unknown = {}, continuation: unknown = null,
    save: (state: SchedulerContinuation) => Promise<void> = async () => {}): Promise<SchedulerSummary> {
    const config = schedulerInput(SchedulerOptions, input);
    let state = continuation === null ? null : schedulerInput(SchedulerState, continuation);
    await this.verify(); // Exact history/catalog/ACL/RLS before business writes.
    const started = performance.now(), start = new Date().toISOString();
    const initial = await this.transaction(true, async tx => ({ today: businessDateFromInstant((await this.repository.now(tx)).toISOString()),
      high: state && !state.finished ? BigInt(state.throughId) : await this.repository.schedulerHighWater(tx) }));
    if (!state || state.finished) state = { afterId: "0", throughId: initial.high.toString(), finished: false,
      hadFailure: false, hadBacklog: false, retrySweep: Boolean(state?.hadFailure || state?.retrySweep), businessDate: initial.today };
    if (state.businessDate !== initial.today) state.hadBacklog = true;
    // A checkpoint covers one finite cyclic sweep. Tainted sweeps cannot report
    // COMPLETE. A new sweep revisits every failed/backlogged plan, one batch per
    // plan, rather than letting a low-ID failure monopolize a retry queue.
    const summary: SchedulerSummary = { status: "HAS_BACKLOG", start, end: start, businessDate: initial.today, businessDatesSeen: [initial.today],
      plansScanned: 0, plansProcessed: 0, plansSkipped: 0, plansFailed: 0, periodsCreated: 0, worksCreated: 0, cursorAdvances: 0,
      logicalSlots: 0, retries: 0, pendingRetry: state.hadFailure || state.retrySweep, discoveryComplete: false, knownBacklog: true,
      durationMs: 0, errors: [], continuation: state };
    const persist = async () => {
      if (state!.finished && !state!.hadFailure) state!.retrySweep = false;
      await save({ ...state! });
    };
    const available = () => summary.plansScanned < config.maxPlans && summary.logicalSlots < config.runSlots
      && performance.now() - started < config.runMs;
    while (available() && !state.finished) {
      const page = await this.transaction(true, tx => this.repository.schedulerCandidates(tx, BigInt(state!.afterId), BigInt(state!.throughId), config.pageSize));
      if (!page.length) { state.finished = true; await persist(); break; }
      let visited = 0;
      for (const candidate of page) {
        if (!available()) break;
        summary.plansScanned++; visited++;
        let tries = 0;
        for (;;) {
          try {
            const result = await this.batch(candidate.id, candidate.assetId, Math.min(config.batchSlots, config.runSlots - summary.logicalSlots));
            if (result === null) summary.plansSkipped++;
            else {
              summary.plansProcessed++; summary.periodsCreated += result.insertedPeriods; summary.worksCreated += result.insertedWorks;
              summary.logicalSlots += result.processed; summary.cursorAdvances += Number(result.advanced);
              if (!summary.businessDatesSeen.includes(result.today)) summary.businessDatesSeen.push(result.today);
              if (!result.complete || result.today !== state.businessDate) state.hadBacklog = true;
            }
            break;
          } catch (error) {
            const safe = schedulerError(error);
            if (safe.transient && tries < config.retries && performance.now() - started < config.runMs) { tries++; summary.retries++; continue; }
            summary.plansFailed++; state.hadFailure = true; summary.errors.push({ planId: candidate.id.toString(), code: safe.code }); break;
          }
        }
        // Only after TX commit/rollback. A failure is persisted as a tainted
        // sweep before moving discovery; crash/replay never loses the retry.
        state.afterId = candidate.id.toString(); await persist();
      }
      if (visited === page.length && page.length < config.pageSize) { state.finished = true; await persist(); }
    }
    summary.discoveryComplete = state.finished; summary.pendingRetry = state.hadFailure || state.retrySweep;
    summary.knownBacklog = !state.finished || state.hadBacklog;
    summary.status = summary.pendingRetry ? "PARTIAL_FAILURE" : summary.knownBacklog ? "HAS_BACKLOG" : "COMPLETE";
    summary.end = new Date().toISOString(); summary.durationMs = performance.now() - started; summary.continuation = { ...state };
    return summary;
  }
}
