import type { Asset, Prisma, Repair, RepairObservation } from "@prisma/client";

export function repairDto(repair: Repair, finalOutcome: string | null = null) {
  return {
    id: String(repair.id), repairCode: repair.repairCode, assetId: String(repair.assetId),
    status: repair.status, priority: repair.priority, version: String(repair.lockVersion),
    initialSource: repair.initialSource, previousRepairId: repair.previousRepairId?.toString() ?? null,
    assigneeId: repair.assigneeId?.toString() ?? null, assignedBy: repair.assignedBy?.toString() ?? null,
    assignedAt: repair.assignedAt?.toISOString() ?? null,
    createdBy: String(repair.createdBy), createdAt: repair.createdAt.toISOString(), updatedAt: repair.updatedAt.toISOString(),
    detectedAt: repair.detectedAt.toISOString(), startedAt: repair.startedAt?.toISOString() ?? null,
    pausedAt: repair.pausedAt?.toISOString() ?? null, reviewDate: repair.reviewDate?.toISOString().slice(0, 10) ?? null,
    closedAt: repair.closedAt?.toISOString() ?? null,
    cancelledAt: repair.cancelledAt?.toISOString() ?? null, cancelledBy: repair.cancelledBy?.toString() ?? null,
    cancelReason: repair.cancelReason, technicalActivityDeclared: repair.technicalActivityDeclared, finalOutcome,
  };
}

export const originalResult = {
  revisions: { where: { revisionNo: 1 }, include: { dispositions: { orderBy: { observationId: "asc" } } } },
} satisfies Prisma.RepairResultInclude;
export const originalResultSummary = {
  revisions: { where: { revisionNo: 1 }, select: { id: true, outcome: true } },
} satisfies Prisma.RepairResultInclude;
type FullResult = Prisma.RepairResultGetPayload<{ include: typeof originalResult }>;
type ResultSummary = Prisma.RepairResultGetPayload<{ include: typeof originalResultSummary }>;

export function repairResultSummary(result: ResultSummary, assessedAt: string | null) {
  const revision = result.revisions[0];
  if (!revision) throw new Error("Repair result has no original revision");
  return {
    resultId: String(result.id), confirmedBy: String(result.confirmedBy), confirmedAt: result.confirmedAt.toISOString(),
    originalOutcome: revision.outcome, effectiveOutcome: revision.outcome, effectiveRevisionId: String(revision.id),
    assessmentMode: result.assessmentMode, conditionBefore: result.conditionBefore, conditionAfter: result.conditionAfter,
    assessedAt,
  };
}

export function repairResultDto(result: FullResult, assessedAt: string | null) {
  const { resultId, ...summary } = repairResultSummary(result, assessedAt);
  const revision = result.revisions[0];
  return {
    id: resultId, ...summary, effectiveRevision: revision.revisionNo, content: result.content, notes: result.notes,
    hasRepairActivity: result.hasRepairActivity, functionalCheckPassed: result.functionalCheckPassed,
    assessmentEvidence: result.assessmentEvidence,
    assetVersionBefore: String(result.assetVersionBefore), assetVersionAfter: String(result.assetVersionAfter),
    observationDispositions: revision.dispositions.map(d => ({ observationId: String(d.observationId), disposition: d.disposition, evidence: d.evidence })),
  };
}

export function observationDto(observation: RepairObservation) {
  return {
    id: String(observation.id), isInitial: observation.isInitial, sourceType: observation.sourceType,
    description: observation.description, detectedAt: observation.detectedAt.toISOString(),
    reporterName: observation.reporterName, reporterUserId: observation.reporterUserId?.toString() ?? null,
    recordedBy: String(observation.recordedBy), createdAt: observation.createdAt.toISOString(),
    excluded: !!observation.excludedAt, excludedAt: observation.excludedAt?.toISOString() ?? null,
    excludedBy: observation.excludedBy?.toString() ?? null, excludeReason: observation.excludeReason,
    duplicateOfId: observation.duplicateOfId?.toString() ?? null,
  };
}

export function assetDto(asset: Asset) {
  return {
    id: String(asset.id), assetCode: asset.assetCode, assetName: asset.assetName, modelId: String(asset.modelId),
    lifecycleStatus: asset.lifecycleStatus, conditionStatus: asset.conditionStatus,
    departmentId: asset.departmentId?.toString() ?? null, locationId: asset.locationId?.toString() ?? null,
    custodianId: asset.custodianId?.toString() ?? null,
  };
}
