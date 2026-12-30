import type { Asset, Repair, RepairObservation } from "@prisma/client";

export function repairDto(repair: Repair) {
  return {
    id: String(repair.id), repairCode: repair.repairCode, assetId: String(repair.assetId),
    status: repair.status, priority: repair.priority, version: String(repair.lockVersion),
    initialSource: repair.initialSource, previousRepairId: repair.previousRepairId?.toString() ?? null,
    assigneeId: repair.assigneeId?.toString() ?? null, assignedBy: repair.assignedBy?.toString() ?? null,
    assignedAt: repair.assignedAt?.toISOString() ?? null,
    createdBy: String(repair.createdBy), createdAt: repair.createdAt.toISOString(), updatedAt: repair.updatedAt.toISOString(),
    detectedAt: repair.detectedAt.toISOString(), startedAt: repair.startedAt?.toISOString() ?? null,
    pausedAt: repair.pausedAt?.toISOString() ?? null, reviewDate: repair.reviewDate?.toISOString().slice(0, 10) ?? null,
    cancelledAt: repair.cancelledAt?.toISOString() ?? null, cancelledBy: repair.cancelledBy?.toString() ?? null,
    cancelReason: repair.cancelReason, technicalActivityDeclared: repair.technicalActivityDeclared, finalOutcome: null,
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
