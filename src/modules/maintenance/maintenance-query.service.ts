import { Prisma, type PrismaClient, type MaintenancePlan, type MaintenanceWork } from "@prisma/client";
import { AppError, NotFoundError } from "../../lib/errors";
import { MaintenanceAuthorization } from "./maintenance-authorization";
import { MaintenanceQueryRepository } from "./maintenance-query.repository";
import { businessDateFromInstant, MAX_DATE } from "./maintenance.calendar";
import { projectSchedule, nextApplicableOccurrence, dueStatus } from "./maintenance.schedule";
import { scheduleContext, sqlDate, maintenanceFailure } from "./maintenance-plan.mapper";
import { PeriodListQuery, PeriodDetailQuery, AssetMaintenanceQuery, ProgressQuery } from "./maintenance.schema";
import { queryWindow, pagination, statusCounts, MaintenanceQueryBudgetError, QUERY_LIMITS,
  type CommonFilter, type ProgressFilter, type AssetSchedule } from "./maintenance-query.types";
import { parseInput, entityId, type Actor, type MaintenanceTx, type PlanRows } from "./maintenance-plan.types";
import type { BusinessDate, Occurrence, DueStatus, PeriodLifecycle } from "./maintenance.types";

const missing = () => new NotFoundError("Maintenance resource not found.", "MAINTENANCE_NOT_FOUND");
const workDto = (w: MaintenanceWork | null) => w ? { id: w.id.toString(), workCode: w.workCode, status: w.status,
  dueDate: sqlDate(w.dueDate), createdAt: w.createdAt.toISOString(), cancelledAt: w.cancelledAt?.toISOString() ?? null, cancelReason: w.cancelReason } : null;
export class MaintenanceQueryService {
  constructor(private readonly db: PrismaClient, private readonly repository = new MaintenanceQueryRepository(),
    private readonly authorization = new MaintenanceAuthorization(undefined, repository)) {}
  private async read<T>(action: (tx: MaintenanceTx, today: BusinessDate) => Promise<T>): Promise<T> {
    try { return await this.db.$transaction(async tx => {
      // Grant authorization retains existing FOR SHARE locks; no business writes.
      await tx.$executeRaw`SET LOCAL statement_timeout='10s'`;
      await this.repository.assertRuntime(tx);
      const today = businessDateFromInstant((await this.repository.now(tx)).toISOString()); return action(tx, today);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, maxWait: 15000, timeout: 30000 }); }
    catch (error) { maintenanceFailure(error); }
  }
  private async completeRows(tx: MaintenanceTx, plans: MaintenancePlan[]) {
    if (plans.length > QUERY_LIMITS.plans) throw new MaintenanceQueryBudgetError("PLANS");
    try { return await this.repository.loadComplete(tx, plans); }
    catch (error) {
      if (error instanceof AppError && error.code === "VALIDATION_ERROR" && error.message === "Maintenance metadata budget exceeded.")
        throw new MaintenanceQueryBudgetError("METADATA");
      throw error;
    }
  }
  private periodDto(rows: PlanRows, item: Occurrence & { dueStatus: DueStatus }, asset: object | null) {
    const stored = rows.periods.find(p => p.id === item.periodId), revision = rows.revisions.find(r => r.id === item.revisionId)!;
    return { id: item.periodId?.toString() ?? null, periodCode: stored?.periodCode ?? null, planId: rows.plan.id.toString(),
      assetId: rows.plan.assetId.toString(), revisionNo: item.revisionNo, sequenceNo: Number(item.sequenceNo), occurrenceIndex: Number(item.occurrenceIndex),
      logicalIdentity: { planId: item.planId.toString(), revisionNo: item.revisionNo, sequenceNo: Number(item.sequenceNo), occurrenceIndex: Number(item.occurrenceIndex) },
      isProjected: item.periodId === null, dueDate: item.dueDate, status: item.status, dueStatus: item.dueStatus,
      workId: item.works.find(w => w.status !== "CANCELLED")?.id.toString() ?? null, checklist: stored?.checklist ?? revision.checklist, asset };
  }
  private async collect(tx: MaintenanceTx, scope: Prisma.AssetWhereInput, q: CommonFilter & { from?: string; to?: string }, today: BusinessDate) {
    const window = queryWindow(q, today), plans = await this.repository.matchingPlans(tx, scope, q), rows = await this.completeRows(tx, plans);
    const assets = await this.repository.assetEligibility(tx, plans.map(p => p.assetId));
    const matches = q.q ? await this.repository.textMatches(tx, plans.map(p => p.id), q.q) : null;
    const planMatches = new Set(matches?.[0].map(p => p.id)), periodMatches = new Set(matches?.[1].map(p => p.id));
    const items: Array<{ rows: PlanRows; item: Occurrence & { dueStatus: DueStatus } }> = []; let examined = 0;
    for (const plan of plans) {
      const budget = QUERY_LIMITS.occurrences - examined;
      if (budget < 1) throw new MaintenanceQueryBudgetError("OCCURRENCES");
      const data = rows.get(plan.id)!, asset = assets.find(a => a.id === plan.assetId)!;
      const result = projectSchedule(scheduleContext(data, asset.lifecycleStatus !== "RETIRED"), { from: window.from, through: window.to }, today,
        { maxExamined: budget, maxResults: budget });
      if (!result.complete) throw new MaintenanceQueryBudgetError("OCCURRENCES");
      examined += result.examined;
      for (const item of result.items) if (!q.q || planMatches.has(plan.id) || item.periodId !== null && periodMatches.has(item.periodId)) items.push({ rows: data, item });
    }
    items.sort((a, b) => a.item.dueDate.localeCompare(b.item.dueDate) || (a.item.planId < b.item.planId ? -1 : a.item.planId > b.item.planId ? 1
      : a.item.sequenceNo < b.item.sequenceNo ? -1 : a.item.sequenceNo > b.item.sequenceNo ? 1 : 0));
    return { items, window };
  }
  async listPeriods(actor: Actor, input: unknown = {}) {
    const q = parseInput(PeriodListQuery, input);
    return this.read(async (tx, today) => {
      const scope = await this.authorization.authorize(tx, actor, "maintenance.read"), result = await this.collect(tx, scope, q, today);
      const filtered = result.items.filter(x => !q.dueStatus || x.item.dueStatus === q.dueStatus), page = filtered.slice((q.page - 1) * q.limit, q.page * q.limit);
      const visible = await this.authorization.readableAssets(tx, actor, page.map(x => x.rows.plan.assetId), q.include === "asset");
      return { data: page.map(x => this.periodDto(x.rows, x.item, visible.get(x.rows.plan.assetId.toString()) ?? null)),
        pagination: pagination(q.page, q.limit, filtered.length), queryWindow: result.window };
    });
  }
  async progress(actor: Actor, input: unknown = {}) {
    const q: ProgressFilter = parseInput(ProgressQuery, input);
    return this.read(async (tx, today) => {
      const scope = await this.authorization.authorize(tx, actor, "maintenance.progress.read"), result = await this.collect(tx, scope, q, today), counts = statusCounts();
      for (const { item } of result.items) counts[item.dueStatus]++;
      const total = result.items.length, planned = total - counts.NOT_APPLICABLE;
      return { queryWindow: result.window, total, planned, completed: counts.COMPLETED, notApplicable: counts.NOT_APPLICABLE,
        completionRate: planned ? Math.round(10000 * counts.COMPLETED / planned) / 100 : 0, statusCounts: counts };
    });
  }
  async periodDetail(actor: Actor, id: bigint, input: unknown = {}) {
    entityId(id); const q = parseInput(PeriodDetailQuery, input);
    return this.read(async (tx, today) => {
      const scope = await this.authorization.authorize(tx, actor, "maintenance.read"), p = await this.repository.period(tx, id, scope);
      if (!p) throw missing();
      const revision = await tx.maintenancePlanRevision.findUniqueOrThrow({ where: { id: p.revisionId } });
      const [current, total, cancelled] = await this.repository.workHistory(tx, id, q.workPage, q.workLimit);
      const visible = await this.authorization.readableAssets(tx, actor, [p.assetId], q.include === "asset");
      return { id: p.id.toString(), periodCode: p.periodCode, planId: p.planId.toString(), assetId: p.assetId.toString(), revisionNo: revision.revisionNo,
        sequenceNo: p.sequenceNo, occurrenceIndex: p.occurrenceIndex, logicalIdentity: { planId: p.planId.toString(), revisionNo: revision.revisionNo,
          sequenceNo: p.sequenceNo, occurrenceIndex: p.occurrenceIndex }, isProjected: false, dueDate: sqlDate(p.dueDate), status: p.status,
        dueStatus: dueStatus(p.status as PeriodLifecycle, sqlDate(p.dueDate), today), checklist: p.checklist, workId: current?.id.toString() ?? null,
        currentWork: workDto(current), cancelledWorks: { data: cancelled.map(workDto), pagination: pagination(q.workPage, q.workLimit, total) },
        asset: visible.get(p.assetId.toString()) ?? null };
    });
  }
  private assetSummary(rows: PlanRows, today: BusinessDate, meter: { examined: number }): AssetSchedule {
    const context = scheduleContext(rows, true), first = context.revisions.map(r => r.effectiveFrom).sort()[0];
    const next = nextApplicableOccurrence(context, first, false, MAX_DATE, Math.max(1, QUERY_LIMITS.occurrences - meter.examined)); meter.examined += next.examined;
    const future = nextApplicableOccurrence(context, today, true, MAX_DATE, Math.max(1, QUERY_LIMITS.occurrences - meter.examined)); meter.examined += future.examined;
    if (!next.complete || !future.complete || meter.examined > QUERY_LIMITS.occurrences) throw new MaintenanceQueryBudgetError("OCCURRENCES");
    return { assetId: rows.plan.assetId.toString(), planId: rows.plan.id.toString(), planStatus: rows.plan.status, nextDueDate: next.occurrence?.dueDate ?? null,
      nextFutureDueDate: future.occurrence?.dueDate ?? null, dueStatus: next.occurrence ? dueStatus(next.occurrence.status, next.occurrence.dueDate, today) : null,
      hasOutstandingObligations: Boolean(next.occurrence && next.occurrence.dueDate <= today), asset: null as object | null };
  }
  async listAssets(actor: Actor, input: unknown = {}) {
    const q = parseInput(AssetMaintenanceQuery, input);
    return this.read(async (tx, today) => {
      const scope = await this.authorization.authorize(tx, actor, "maintenance.read");
      let where = this.repository.assetsWhere(scope, q);
      if (q.q) {
        let profileScope: Prisma.AssetWhereInput;
        try { profileScope = await this.authorization.authorize(tx, actor, "asset.read"); }
        catch (error) { if (!(error instanceof AppError && error.code === "FORBIDDEN")) throw error; profileScope = { id: { in: [] } }; }
        where = { AND: [where, profileScope, { OR: [{ assetCode: { contains: q.q, mode: "insensitive" } }, { assetName: { contains: q.q, mode: "insensitive" } }] }] };
      }
      if (q.dueStatus === "NO_PLAN") where = { AND: [where, { maintenancePlans: { none: { status: { in: ["ACTIVE", "PAUSED"] } } } }] };
      let total: number, ids: bigint[], plans: MaintenancePlan[];
      const meter = { examined: 0 };
      let summaries: AssetSchedule[];
      if (q.dueStatus && q.dueStatus !== "NO_PLAN") {
        plans = await this.repository.matchingPlans(tx, where, {}, true); const rows = await this.completeRows(tx, plans);
        const all = plans.map(p => this.assetSummary(rows.get(p.id)!, today, meter)).filter(x => x.dueStatus === q.dueStatus)
          .sort((a, b) => BigInt(a.assetId) < BigInt(b.assetId) ? -1 : 1);
        total = all.length; summaries = all.slice((q.page - 1) * q.limit, q.page * q.limit); ids = summaries.map(x => BigInt(x.assetId));
      } else {
        const [count, assets] = await this.repository.assetPage(tx, where, q.page, q.limit); total = count; ids = assets.map(a => a.id);
        plans = await this.repository.matchingPlans(tx, { AND: [where, { id: { in: ids } }] }, {}, true);
        const rows = await this.completeRows(tx, plans);
        summaries = ids.map(id => {
          const plan = plans.find(p => p.assetId === id);
          return plan ? this.assetSummary(rows.get(plan.id)!, today, meter) : { assetId: id.toString(), planId: null, planStatus: "NO_PLAN",
            nextDueDate: null, nextFutureDueDate: null, dueStatus: "NO_PLAN", hasOutstandingObligations: false, asset: null };
        });
      }
      const visible = await this.authorization.readableAssets(tx, actor, ids, q.include === "asset");
      return { data: summaries.map(x => ({ ...x, asset: visible.get(x.assetId) ?? null })), pagination: pagination(q.page, q.limit, total) };
    });
  }
}
