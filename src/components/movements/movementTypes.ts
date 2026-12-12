import type { UIAsset } from "@/types/asset";

// Các loại giao dịch trong FR03.
export type MovementKind =
  | "TRANSFER"
  | "RECALL"
  | "RELOCATE"
  | "RETIRE";

// Trạng thái xử lý phiếu.
export type MovementState =
  | "PENDING_HANDOVER"
  | "PENDING_RECEIPT"
  | "REJECTED"
  | "PENDING_RECONCILIATION"
  | "COMPLETED"
  | "CANCELLED";

export type ReceiptResult = "RECEIVED" | "NOT_RECEIVED";

export type MovementCondition =
  | "UNKNOWN"
  | "GOOD"
  | "DEGRADED"
  | "BROKEN";

export interface MovementParty {
  department: string | null;
  custodian: string | null;
  location: string | null;
}

export interface MovementHandover {
  actualHandoverPerson: string | null;
  handedOverAt: string | null;
  conditionAtHandover: MovementCondition | null;
}

export interface MovementReceipt {
  confirmedBy: string | null;
  confirmedAt: string | null;
  result: ReceiptResult | null;
  conditionAtReceipt: MovementCondition | null;
  note: string | null;
}

export interface MovementReconciliation {
  holderId: string;
  holderName: string;
  locationId: string;
  locationName: string;
  note: string;
  result: "RETURNED" | "UNCONFIRMED";
  reconciledBy: string;
  reconciledAt: string;
}

export interface MovementDocumentBase {
  id: string;
  code: string;
  movementType: MovementKind;
  status: MovementState;
  assetId: string;
  assetCode: string;
  assetName: string;
  reason: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface MovementAsset {
  asset: UIAsset;
  originalParty: MovementParty;
  currentParty: MovementParty;
}

export interface MovementOption {
  id: string;
  name: string;
}

export interface TransferPersonOption extends MovementOption {
  departmentId: string;
  departmentName: string;
}

export interface TransferUiOptions {
  departments: MovementOption[];
  people: TransferPersonOption[];
  locations: MovementOption[];
}

export interface RecallUiOptions {
  staff: Array<MovementOption & { department: string }>;
  warehouses: MovementOption[];
}

export interface RetireAuthorityOption extends MovementOption {}

export interface RelocateMovementDetails {
  movementType: "RELOCATE";
  asset: { id: string | number; code: string; name: string };
  previousLocation: { id: string | number | null; name: string | null };
  newLocation: { id: string; name: string };
  department: string | null;
  custodian: string | null;
  reason: string;
  confirmedMovedAndNotified: true;
  createdBy: string;
  createdAt: string;
}

export interface RetireMovementDetails {
  movementType: "RETIRE";
  asset: { id: string | number; code: string; name: string };
  previous: {
    lifecycleStatus: UIAsset["lifecycle_status"];
    department: string | null;
    custodian: string | null;
    location: string | null;
  };
  authority: MovementOption;
  decisionBasis: string;
  reason: string;
  confirmedPhysicalCheck: true;
  createdBy: string;
  createdAt: string;
}

export interface MovementUiPermissions {
  canView: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canCancel: boolean;
  canHandover: boolean;
  canReceive: boolean;
  canReconcile: boolean;
  canRecall: boolean;
  canChangeLocation: boolean;
  canRetire: boolean;
}

export interface MovementRepositoryContract<TDocument, TCreateInput> {
  list(): Promise<TDocument[]>;
  getById(id: string): Promise<TDocument | null>;
  create(input: TCreateInput): Promise<TDocument>;
  update(id: string, input: Partial<TCreateInput>): Promise<TDocument>;
  cancel(id: string, reason: string): Promise<TDocument>;
}
