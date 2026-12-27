import { AppError } from "../../lib/errors";
import { PERMISSION_CONTRACT } from "../../lib/security/grants";
import { NotificationRepository } from "../notifications/notification.repository";
import { maintenanceNotificationTemplates } from "../notifications/notification.templates";
import { MAINTENANCE_NOTIFICATION_REFERENCES, type MaintenanceNotificationEvent } from "../notifications/notification.types";
import type { MaintenanceTx } from "./maintenance-plan.types";
import { MaintenanceWorkPolicy, type WorkReaderRole } from "./maintenance-work.policy";

type Recipient = { id: bigint; role: WorkReaderRole };
type Event = {
  type: MaintenanceNotificationEvent;
  actorId: bigint;
  referenceId: bigint;
  occurrenceId: bigint;
} & ({ workId: bigint } | { inspectionId: bigint });

export class MaintenanceWorkNotifications {
  constructor(
    private readonly enabled = process.env.MAINTENANCE_NOTIFICATIONS_ENABLED === "true",
    private readonly repository = new NotificationRepository(),
    private readonly workPolicy = new MaintenanceWorkPolicy(),
  ) {}

  async assignment(tx: MaintenanceTx, workId: bigint, actorId: bigint, auditId: bigint,
    oldAssigneeId: bigint | null, assigneeId: bigint) {
    if (!this.enabled) return;
    const recipients: Recipient[] = [{ id: assigneeId, role: "NVKT" }];
    if (oldAssigneeId !== null) recipients.push({ id: oldAssigneeId, role: "NVKT" });
    await this.deliver(tx, {
      type: oldAssigneeId === null ? "MAINTENANCE_WORK_ASSIGNED" : "MAINTENANCE_WORK_REASSIGNED",
      workId, actorId, referenceId: workId, occurrenceId: auditId,
    }, recipients);
  }

  async result(tx: MaintenanceTx, work: { id: bigint; assetId: bigint }, actorId: bigint,
    result: { id: bigint; outcome: string }) {
    if (!this.enabled || (result.outcome !== "FOLLOW_UP" && result.outcome !== "PASSED")) return;
    const recipients = await this.managers(tx);
    if (result.outcome === "PASSED") {
      const asset = await tx.asset.findUniqueOrThrow({ where: { id: work.assetId }, select: { custodianId: true } });
      if (asset.custodianId !== null) recipients.push({ id: asset.custodianId, role: "NPT" });
      await this.deliver(tx, {
        type: "MAINTENANCE_WORK_COMPLETED", workId: work.id, actorId, referenceId: work.id, occurrenceId: work.id,
      }, recipients);
    } else {
      await this.deliver(tx, {
        type: "MAINTENANCE_RESULT_FOLLOW_UP", workId: work.id, actorId, referenceId: result.id, occurrenceId: result.id,
      }, recipients);
    }
  }

  async finding(tx: MaintenanceTx, actorId: bigint, source: { workId: bigint; resultId: bigint } | { inspectionId: bigint }) {
    if (!this.enabled) return;
    const event: Event = "resultId" in source
      ? { type: "MAINTENANCE_RESULT_DEFECT_FOUND", actorId, workId: source.workId,
        referenceId: source.resultId, occurrenceId: source.resultId }
      : { type: "MAINTENANCE_INSPECTION_DEFECT_FOUND", actorId, inspectionId: source.inspectionId,
        referenceId: source.inspectionId, occurrenceId: source.inspectionId };
    await this.deliver(tx, event, await this.managers(tx));
  }

  private async managers(tx: MaintenanceTx): Promise<Recipient[]> {
    const managers = await tx.user.findMany({
      where: {
        isActive: true, authUserId: { not: null },
        userRoles: { some: {
          isActive: true, revokedAt: null,
          role: { isActive: true, roleCode: { in: ["NVQLTS", ...PERMISSION_CONTRACT.roles.NVQLTS.aliases] } },
          scopeGrants: { some: {
            isActive: true, revokedAt: null,
            rolePermission: { permission: { permissionCode: "maintenance.work.read" } },
          } },
        } },
      },
      select: { id: true },
      orderBy: { id: "asc" },
    });
    return managers.map(({ id }) => ({ id, role: "NVQLTS" }));
  }

  private async deliver(tx: MaintenanceTx, event: Event, recipients: Recipient[]) {
    const referenceType = MAINTENANCE_NOTIFICATION_REFERENCES[event.type];
    const template = maintenanceNotificationTemplates[event.type];
    const eventKey = event.type === "MAINTENANCE_RESULT_DEFECT_FOUND" || event.type === "MAINTENANCE_INSPECTION_DEFECT_FOUND"
      ? `MAINTENANCE_DEFECT:${referenceType}:${event.referenceId}:V1`
      : `${referenceType}:${event.referenceId}:${event.type}:${event.occurrenceId}:V1`;
    const delivered = new Set<bigint>();
    for (const { id, role } of recipients) {
      if (delivered.has(id)) continue;
      const user = await tx.user.findFirst({
        where: { id, isActive: true, authUserId: { not: null } },
        select: { authUserId: true },
      });
      if (!user?.authUserId) continue;
      try {
        const access = await this.workPolicy.visible(tx, { id, subject: user.authUserId }, role);
        const target = "inspectionId" in event
          ? await tx.maintenanceInspection.findFirst({
            where: { id: event.inspectionId, AND: [access.inspection] }, select: { id: true },
          })
          : await tx.maintenanceWork.findFirst({
            where: { id: event.workId, AND: [access.work] }, select: { id: true },
          });
        if (!target) continue;
      } catch (error) {
        if (error instanceof AppError && (error.code === "FORBIDDEN" || error.code === "AUTH_REQUIRED")) continue;
        throw error;
      }
      await this.repository.insertIfAbsent(tx, {
        recipientId: id, actorId: event.actorId, eventType: event.type, referenceType,
        referenceId: event.referenceId, eventKey, ...template,
      });
      delivered.add(id);
    }
  }
}
