
import type { UIAsset } from "@/types/asset";
import {
  initialAssets,
  type Asset,
} from "@/components/assets/mockData";

export type MovementDocumentType =
  | "TRANSFER"
  | "RECALL"
  | "RELOCATE"
  | "RETIRE";

export type MovementDocumentStatus =
  | "PENDING_HANDOVER"
  | "PENDING_RECEIPT"
  | "REJECTED"
  | "PENDING_RECONCILIATION"
  | "COMPLETED"
  | "CANCELLED";

export interface MovementDocumentRecord {
  id: string;
  code: string;
  type: MovementDocumentType;
  status: MovementDocumentStatus;
  assetId: string;
  assetCode: string;
  assetName: string;
  departmentName: string | null;
  receiverName: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  details?: unknown;
}

interface MovementStore {
  assets: UIAsset[];
  documents: MovementDocumentRecord[];
}

const STORAGE_KEY = "ips_g110_fr03_movement_store";
const CHANGE_EVENT = "ips-g110-fr03-movement-changed";

function toUIAsset(asset: Asset): UIAsset {
  return {
    id: asset.id,
    asset_code: asset.asset_code,
    asset_name: asset.asset_name,
    parent_category: asset.parent_category,
    category_id: asset.category_id,
    category_name: asset.category_name,
    model_id: asset.model_id,
    model_name: asset.model_name,
    manufacturer: asset.manufacturer,
    serial_number: asset.serial_number,
    condition_status: asset.condition_status,
    lifecycle_status: asset.lifecycle_status,
    location_id: asset.location_id,
    location_name: asset.location_name,
    department_id: null,
    department_name: asset.department_name,
    custodian_id: null,
    custodian_name: asset.custodian_name,
    specifications: asset.specifications,
    created_by: asset.created_by,
    created_at: asset.created_at,
  };
}

function getInitialStore(): MovementStore {
  return {
    assets: initialAssets.map(toUIAsset),
    documents: [],
  };
}

function readStore(): MovementStore {
  if (typeof window === "undefined") {
    return getInitialStore();
  }

  try {
    const raw = localStorage.getItem(STORAGE_KEY);

    if (!raw) {
      const initial = getInitialStore();
      writeStore(initial);
      return initial;
    }

    const parsed = JSON.parse(raw) as Partial<MovementStore>;

    if (
      !Array.isArray(parsed.assets) ||
      !Array.isArray(parsed.documents)
    ) {
      const initial = getInitialStore();
      writeStore(initial);
      return initial;
    }

    return {
      assets: parsed.assets,
      documents: parsed.documents,
    };
  } catch {
    return getInitialStore();
  }
}

function writeStore(store: MovementStore): void {
  if (typeof window === "undefined") {
    throw new Error("Không thể lưu dữ liệu preview ngoài trình duyệt.");
  }

  localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function getStore(): MovementStore {
  return readStore();
}

export function getMovementAssets(): UIAsset[] {
  return getStore().assets;
}

export function getMovementAssetById(
  assetId: string
): UIAsset | null {
  return (
    getStore().assets.find(
      (asset) => String(asset.id) === String(assetId)
    ) ?? null
  );
}

export function upsertMovementAsset(asset: UIAsset): UIAsset {
  if (!asset?.id) {
    throw new Error("Thông tin tài sản không hợp lệ.");
  }

  const store = getStore();

  const index = store.assets.findIndex(
    (item) => String(item.id) === String(asset.id)
  );

  if (index === -1) {
    writeStore({
      ...store,
      assets: [...store.assets, asset],
    });

    return asset;
  }

  const currentAsset = store.assets[index];

  const updatedAsset: UIAsset = {
    ...currentAsset,
    ...asset,
    id: currentAsset.id,
    department_id:
      asset.department_id ?? currentAsset.department_id,
    custodian_id:
      asset.custodian_id ?? currentAsset.custodian_id,
  };

  const assets = [...store.assets];
  assets[index] = updatedAsset;

  writeStore({
    ...store,
    assets,
  });

  return updatedAsset;
}

export function updateMovementAsset(
  assetId: string,
  changes: Partial<UIAsset>
): UIAsset {
  const store = getStore();

  const index = store.assets.findIndex(
    (asset) => String(asset.id) === String(assetId)
  );

  if (index === -1) {
    throw new Error("Không tìm thấy tài sản cần cập nhật.");
  }

  const updatedAsset: UIAsset = {
    ...store.assets[index],
    ...changes,
    id: store.assets[index].id,
  };

  const assets = [...store.assets];
  assets[index] = updatedAsset;

  writeStore({
    ...store,
    assets,
  });

  return updatedAsset;
}

export function getMovementDocuments(): MovementDocumentRecord[] {
  return [...getStore().documents].sort(
    (a, b) =>
      new Date(b.createdAt).getTime() -
      new Date(a.createdAt).getTime()
  );
}

export function getMovementDocumentById(
  id: string
): MovementDocumentRecord | null {
  return (
    getStore().documents.find(
      (document) => document.id === id || document.code === id
    ) ?? null
  );
}

export function saveMovementDocument(
  document: MovementDocumentRecord
): MovementDocumentRecord {
  const store = getStore();

  const exists = store.documents.some(
    (item) => item.id === document.id
  );

  const documents = exists
    ? store.documents.map((item) =>
        item.id === document.id ? document : item
      )
    : [document, ...store.documents];

  writeStore({
    ...store,
    documents,
  });

  return document;
}

export function updateMovementDocument(
  id: string,
  changes: Partial<MovementDocumentRecord>
): MovementDocumentRecord {
  const store = getStore();

  const current = store.documents.find(
    (item) => item.id === id
  );

  if (!current) {
    throw new Error("Không tìm thấy phiếu biến động.");
  }

  const updated: MovementDocumentRecord = {
    ...current,
    ...changes,
    id: current.id,
    updatedAt: new Date().toISOString(),
  };

  writeStore({
    ...store,
    documents: store.documents.map((item) =>
      item.id === id ? updated : item
    ),
  });

  return updated;
}

export function subscribeMovementStore(
  listener: () => void
): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }

  const handleChange = () => listener();

  window.addEventListener(CHANGE_EVENT, handleChange);
  window.addEventListener("storage", handleChange);

  return () => {
    window.removeEventListener(CHANGE_EVENT, handleChange);
    window.removeEventListener("storage", handleChange);
  };
}

export function resetMovementPreview(): void {
  writeStore(getInitialStore());
}

export function createMovementId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.floor(
    Math.random() * 1000
  )
    .toString()
    .padStart(3, "0")}`;
}
