import { AppError } from "../errors";

export const MOVEMENT_PERMISSION_STATUS = "RESERVED_NOT_ENABLED" as const;

export const MOVEMENT_ENABLED_PERMISSIONS = [
  "asset.transfer.read",
  "asset.transfer.create",
  "asset.transfer.update",
  "asset.transfer.cancel",
  "asset.transfer.deliver",
  "asset.transfer.receive",
  "asset.recovery.read",
  "asset.recovery.create",
  "asset.recovery.update",
  "asset.recovery.cancel",
  "asset.recovery.deliver",
  "asset.recovery.receive",
  "asset.relocation.create",
  "asset.movement.history.read",
  "asset.movement.reconcile",
] as const;

// Remains strictly RESERVED_NOT_ENABLED until retirement API + guards are implemented.
export const MOVEMENT_RESERVED_PERMISSIONS = [
  "asset.retirement.create",
] as const;

export type EnabledMovementPermission = typeof MOVEMENT_ENABLED_PERMISSIONS[number];
export type ReservedMovementPermission = typeof MOVEMENT_RESERVED_PERMISSIONS[number];
export type MovementPermissionCode = EnabledMovementPermission | ReservedMovementPermission;
export type MovementCanonicalRole = "NVQLTS" | "NVKT" | "NPT" | "NQL";
export type MovementScope = "ALL" | "DEPARTMENT_TREE" | "DEPARTMENT" | "LOCATION_TREE" | "LOCATION" | "SELF";

export interface MovementPermissionSpec {
  readonly code: MovementPermissionCode;
  readonly status: "ENABLED" | typeof MOVEMENT_PERMISSION_STATUS;
  readonly eligibleRoles: readonly MovementCanonicalRole[];
  readonly allowedScopesByRole: Readonly<Partial<Record<MovementCanonicalRole, readonly MovementScope[]>>>;
  readonly requiresSourceAndDestination: boolean;
  readonly supportsVisibility: readonly ("FULL" | "PERSONAL")[];
  readonly noSubstituteReceipt: true;
  readonly receiptActorCondition?: "actorId === expectedReceiverId";
  readonly requiresLocationBeforeAfterCheck?: boolean;
  readonly businessRule: string;
}

const ALL_BUSINESS_ROLES: readonly MovementCanonicalRole[] = Object.freeze(["NVQLTS", "NVKT", "NPT", "NQL"]);
const MANAGER_ONLY_ROLES: readonly MovementCanonicalRole[] = Object.freeze(["NVQLTS"]);
const FULL_AND_PERSONAL: readonly ("FULL" | "PERSONAL")[] = Object.freeze(["FULL", "PERSONAL"]);
const FULL_ONLY: readonly ("FULL" | "PERSONAL")[] = Object.freeze(["FULL"]);
const PERSONAL_ONLY: readonly ("FULL" | "PERSONAL")[] = Object.freeze(["PERSONAL"]);
const FULL_SCOPES: readonly MovementScope[] = Object.freeze(["ALL", "DEPARTMENT_TREE", "DEPARTMENT", "LOCATION_TREE", "LOCATION", "SELF"]);
const SELF_ONLY: readonly MovementScope[] = Object.freeze(["SELF"]);

const READ_SCOPES_BY_ROLE: Readonly<Partial<Record<MovementCanonicalRole, readonly MovementScope[]>>> = Object.freeze({
  NVQLTS: FULL_SCOPES,
  NVKT: FULL_SCOPES,
  NPT: SELF_ONLY,
  NQL: FULL_SCOPES,
});

const MANAGER_ONLY_SCOPES: Readonly<Partial<Record<MovementCanonicalRole, readonly MovementScope[]>>> = Object.freeze({
  NVQLTS: FULL_SCOPES,
});

export const MOVEMENT_CONTRACT = Object.freeze({
  status: "PARTIALLY_ENABLED" as const,
  noSubstituteReceipt: true as const,
  receiptActorCondition: "actorId === expectedReceiverId" as const,
  adminEligible: false as const,
  permissions: Object.freeze<Record<MovementPermissionCode, MovementPermissionSpec>>({
    "asset.transfer.read": Object.freeze({
      code: "asset.transfer.read",
      status: "ENABLED",
      eligibleRoles: ALL_BUSINESS_ROLES,
      allowedScopesByRole: READ_SCOPES_BY_ROLE,
      requiresSourceAndDestination: true,
      supportsVisibility: FULL_AND_PERSONAL,
      noSubstituteReceipt: true,
      businessRule: "Xem phiếu điều chuyển FULL khi đủ quyền nguồn và đích; PERSONAL khi liên quan trực tiếp.",
    }),
    "asset.transfer.create": Object.freeze({
      code: "asset.transfer.create",
      status: "ENABLED",
      eligibleRoles: MANAGER_ONLY_ROLES,
      allowedScopesByRole: MANAGER_ONLY_SCOPES,
      requiresSourceAndDestination: true,
      supportsVisibility: FULL_ONLY,
      noSubstituteReceipt: true,
      businessRule: "Chỉ NVQLTS lập điều chuyển cho tài sản đang sử dụng, đổi trách nhiệm quản lý, có quyền nguồn và đích.",
    }),
    "asset.transfer.update": Object.freeze({
      code: "asset.transfer.update",
      status: "ENABLED",
      eligibleRoles: MANAGER_ONLY_ROLES,
      allowedScopesByRole: MANAGER_ONLY_SCOPES,
      requiresSourceAndDestination: true,
      supportsVisibility: FULL_ONLY,
      noSubstituteReceipt: true,
      businessRule: "Chỉ NVQLTS sửa phiếu điều chuyển ở trạng thái Chờ bàn giao (DRAFT), không đổi tài sản.",
    }),
    "asset.transfer.cancel": Object.freeze({
      code: "asset.transfer.cancel",
      status: "ENABLED",
      eligibleRoles: MANAGER_ONLY_ROLES,
      allowedScopesByRole: MANAGER_ONLY_SCOPES,
      requiresSourceAndDestination: true,
      supportsVisibility: FULL_ONLY,
      noSubstituteReceipt: true,
      businessRule: "Chỉ NVQLTS hủy phiếu điều chuyển hợp lệ (DRAFT hoặc hủy ngoại lệ PENDING) với lý do bắt buộc.",
    }),
    "asset.transfer.deliver": Object.freeze({
      code: "asset.transfer.deliver",
      status: "ENABLED",
      eligibleRoles: MANAGER_ONLY_ROLES,
      allowedScopesByRole: MANAGER_ONLY_SCOPES,
      requiresSourceAndDestination: true,
      supportsVisibility: FULL_ONLY,
      noSubstituteReceipt: true,
      businessRule: "Chỉ NVQLTS ghi nhận đã giao phiếu điều chuyển ở trạng thái Chờ bàn giao (DRAFT -> PENDING).",
    }),
    "asset.transfer.receive": Object.freeze({
      code: "asset.transfer.receive",
      status: "ENABLED",
      eligibleRoles: ALL_BUSINESS_ROLES,
      allowedScopesByRole: READ_SCOPES_BY_ROLE,
      requiresSourceAndDestination: false,
      supportsVisibility: PERSONAL_ONLY,
      noSubstituteReceipt: true,
      receiptActorCondition: "actorId === expectedReceiverId",
      businessRule: "Bốn vai trò nghiệp vụ tiếp nhận/từ chối điều chuyển khi actorId === expectedReceiverId; cấm xác nhận thay.",
    }),
    "asset.recovery.read": Object.freeze({
      code: "asset.recovery.read",
      status: "ENABLED",
      eligibleRoles: ALL_BUSINESS_ROLES,
      allowedScopesByRole: READ_SCOPES_BY_ROLE,
      requiresSourceAndDestination: true,
      supportsVisibility: FULL_AND_PERSONAL,
      noSubstituteReceipt: true,
      businessRule: "Xem phiếu thu hồi FULL khi đủ quyền nguồn và đích; PERSONAL khi liên quan trực tiếp.",
    }),
    "asset.recovery.create": Object.freeze({
      code: "asset.recovery.create",
      status: "ENABLED",
      eligibleRoles: MANAGER_ONLY_ROLES,
      allowedScopesByRole: MANAGER_ONLY_SCOPES,
      requiresSourceAndDestination: true,
      supportsVisibility: FULL_ONLY,
      noSubstituteReceipt: true,
      businessRule: "Chỉ NVQLTS lập phiếu thu hồi tài sản đang sử dụng về kho hợp lệ, có quyền nguồn và đích.",
    }),
    "asset.recovery.update": Object.freeze({
      code: "asset.recovery.update",
      status: "ENABLED",
      eligibleRoles: MANAGER_ONLY_ROLES,
      allowedScopesByRole: MANAGER_ONLY_SCOPES,
      requiresSourceAndDestination: true,
      supportsVisibility: FULL_ONLY,
      noSubstituteReceipt: true,
      businessRule: "Chỉ NVQLTS sửa phiếu thu hồi ở trạng thái Chờ bàn giao (DRAFT), không đổi tài sản.",
    }),
    "asset.recovery.cancel": Object.freeze({
      code: "asset.recovery.cancel",
      status: "ENABLED",
      eligibleRoles: MANAGER_ONLY_ROLES,
      allowedScopesByRole: MANAGER_ONLY_SCOPES,
      requiresSourceAndDestination: true,
      supportsVisibility: FULL_ONLY,
      noSubstituteReceipt: true,
      businessRule: "Chỉ NVQLTS hủy phiếu thu hồi hợp lệ (DRAFT hoặc hủy ngoại lệ PENDING) với lý do bắt buộc.",
    }),
    "asset.recovery.deliver": Object.freeze({
      code: "asset.recovery.deliver",
      status: "ENABLED",
      eligibleRoles: MANAGER_ONLY_ROLES,
      allowedScopesByRole: MANAGER_ONLY_SCOPES,
      requiresSourceAndDestination: true,
      supportsVisibility: FULL_ONLY,
      noSubstituteReceipt: true,
      businessRule: "Chỉ NVQLTS ghi nhận đã giao phiếu thu hồi (DRAFT -> PENDING).",
    }),
    "asset.recovery.receive": Object.freeze({
      code: "asset.recovery.receive",
      status: "ENABLED",
      eligibleRoles: MANAGER_ONLY_ROLES,
      allowedScopesByRole: MANAGER_ONLY_SCOPES,
      requiresSourceAndDestination: false,
      supportsVisibility: PERSONAL_ONLY,
      noSubstituteReceipt: true,
      receiptActorCondition: "actorId === expectedReceiverId",
      businessRule: "Chỉ đúng NVQLTS được chỉ định nhận lại thu hồi (actorId === expectedReceiverId); NVKT/NPT/NQL/Admin bị từ chối; cấm xác nhận thay.",
    }),
    "asset.relocation.create": Object.freeze({
      code: "asset.relocation.create",
      status: "ENABLED",
      eligibleRoles: MANAGER_ONLY_ROLES,
      allowedScopesByRole: MANAGER_ONLY_SCOPES,
      requiresSourceAndDestination: true,
      supportsVisibility: FULL_ONLY,
      noSubstituteReceipt: true,
      requiresLocationBeforeAfterCheck: true,
      businessRule: "Chỉ NVQLTS thay đổi vị trí tài sản khi kiểm tra đầy đủ phạm vi vị trí trước và sau.",
    }),
    "asset.movement.history.read": Object.freeze({
      code: "asset.movement.history.read",
      status: "ENABLED",
      eligibleRoles: ALL_BUSINESS_ROLES,
      allowedScopesByRole: READ_SCOPES_BY_ROLE,
      requiresSourceAndDestination: true,
      supportsVisibility: FULL_AND_PERSONAL,
      noSubstituteReceipt: true,
      businessRule: "Tra cứu lịch sử biến động FULL theo phạm vi nguồn và đích hoặc PERSONAL cho phiếu liên quan.",
    }),
    "asset.retirement.create": Object.freeze({
      code: "asset.retirement.create",
      status: MOVEMENT_PERMISSION_STATUS,
      eligibleRoles: MANAGER_ONLY_ROLES,
      allowedScopesByRole: MANAGER_ONLY_SCOPES,
      requiresSourceAndDestination: true,
      supportsVisibility: FULL_ONLY,
      noSubstituteReceipt: true,
      businessRule: "Chỉ NVQLTS ngừng sử dụng tài sản chưa phân bổ, không người phụ trách, có nơi lưu giữ và lý do/căn cứ (RESERVED_NOT_ENABLED).",
    }),
    "asset.movement.reconcile": Object.freeze({
      code: "asset.movement.reconcile",
      status: "ENABLED",
      eligibleRoles: MANAGER_ONLY_ROLES,
      allowedScopesByRole: MANAGER_ONLY_SCOPES,
      requiresSourceAndDestination: true,
      supportsVisibility: FULL_ONLY,
      noSubstituteReceipt: true,
      businessRule: "Chỉ NVQLTS ghi nhận đối chiếu sau từ chối tiếp nhận để mở khóa theo nguồn/vị trí cũ.",
    }),
  }),
});

const RESERVED_SET: ReadonlySet<string> = new Set(MOVEMENT_RESERVED_PERMISSIONS);
const ENABLED_SET: ReadonlySet<string> = new Set(MOVEMENT_ENABLED_PERMISSIONS);

export function isReservedMovementPermission(code: string): code is ReservedMovementPermission {
  return RESERVED_SET.has(code);
}

export function isEnabledMovementPermission(code: string): code is EnabledMovementPermission {
  return ENABLED_SET.has(code);
}

/**
 * Mandatory receipt-identity guard enforced on FR-03 transfer/recovery receipt APIs.
 * Enforces no-substitute receipt even though database schema can persist received_by != expected_receiver_id.
 */
export function assertMovementReceiptActorMatchesExpected(
  actorId: bigint,
  expectedReceiverId: bigint | null | undefined
): void {
  if (
    typeof actorId !== "bigint" ||
    actorId <= BigInt(0) ||
    typeof expectedReceiverId !== "bigint" ||
    expectedReceiverId <= BigInt(0) ||
    actorId !== expectedReceiverId
  ) {
    throw new AppError(
      "Only the designated expected receiver can confirm receipt (no substitute receipt).",
      403,
      "RECEIPT_FORBIDDEN"
    );
  }
}
