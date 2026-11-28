/**
 * Tầng Tích hợp FE/BE (API Client & Data Mapper)
 * Dự án: IPS_G1.10 - Security Asset Management System
 * Task: G1GO-14 & G1GO-26 (Trần Nguyễn Hữu Trí)
 */

import {
  AssetApiClientError,
  type ApiAssetResponseDto,
  type ApiCategoryDto,
  type ApiCreateAssetRequestDto,
  type ApiEnvelope,
  type ApiModelDto,
  type ConditionStatus,
  type LifecycleStatus,
  type UIAsset,
  type UICategoryOption,
  type UILocationOption,
  type UIModelOption,
} from "@/types/asset";

import {
  categories as fallbackCategories,
  locations as fallbackLocations,
  models as fallbackModels,
  specLabels as defaultSpecLabels,
} from "@/components/assets/mockData";

/**
 * Header xác thực người dùng mặc định trong môi trường Development (G1GO-21 / G1GO-25)
 */
const DEFAULT_DEV_USER_ID =
  typeof process !== "undefined" && process.env.NEXT_PUBLIC_DEV_USER_ID
    ? process.env.NEXT_PUBLIC_DEV_USER_ID
    : "1";

/**
 * Bản đồ ánh xạ Nhóm tài sản cha theo mã hoặc tên danh mục khi danh mục không có parentId trực tiếp
 */
const CATEGORY_PARENT_FALLBACK: Record<string, string> = {
  CAT_CAM_IP: "Camera giám sát",
  CAT_CAM_PTZ: "Camera giám sát",
  CAT_CAM_THERMAL: "Camera giám sát",
  CAT_SEN_MOTION: "Cảm biến và thiết bị cảnh báo",
  CAT_SEN_SMOKE: "Cảm biến và thiết bị cảnh báo",
  CAT_SEN_ALARM: "Cảm biến và thiết bị cảnh báo",
  CAT_COM_SWITCH: "Thiết bị truyền tin",
  CAT_COM_ROUTER: "Thiết bị truyền tin",
  CAT_COM_RADIO: "Thiết bị truyền tin",
  CAT_SRV_SERVER: "Máy chủ và thiết bị lưu trữ",
  CAT_SRV_NVR: "Máy chủ và thiết bị lưu trữ",
  CAT_SRV_STORAGE: "Máy chủ và thiết bị lưu trữ",
  CAT_SPC_ACCESS: "Thiết bị an ninh chuyên dụng",
  CAT_SPC_GATE: "Thiết bị an ninh chuyên dụng",
  LAPTOP: "Máy chủ và thiết bị lưu trữ",
};

/**
 * Chuẩn hóa chuỗi điều kiện kỹ thuật về đúng Enum ConditionStatus
 */
function normalizeCondition(status: string | undefined | null): ConditionStatus {
  const upper = (status || "UNKNOWN").toUpperCase();
  if (
    upper === "GOOD" ||
    upper === "DEGRADED" ||
    upper === "BROKEN" ||
    upper === "UNKNOWN"
  ) {
    return upper;
  }
  return "UNKNOWN";
}

/**
 * Chuẩn hóa chuỗi trạng thái vòng đời về đúng Enum LifecycleStatus
 */
function normalizeLifecycle(status: string | undefined | null): LifecycleStatus {
  const upper = (status || "IN_STOCK").toUpperCase();
  if (
    upper === "IN_STOCK" ||
    upper === "IN_USE" ||
    upper === "RETIRED" ||
    upper === "LOST"
  ) {
    return upper;
  }
  return "IN_STOCK";
}

/**
 * Chuyển đổi DTO trả về từ Backend (ApiAssetResponseDto) sang cấu trúc hiển thị của Giao diện (UIAsset)
 */
export function mapApiAssetToUIAsset(
  dto: ApiAssetResponseDto,
  catalogLookup?: {
    categoriesById?: Map<number, UICategoryOption>;
    modelsById?: Map<number, UIModelOption>;
    locationsById?: Map<number, UILocationOption>;
  }
): UIAsset {
  const categoryId = Number(dto.model.category.id);
  const modelId = Number(dto.model.id);
  const locationId = dto.locationId ? Number(dto.locationId) : null;

  const catalogCat = catalogLookup?.categoriesById?.get(categoryId);
  const catalogModel = catalogLookup?.modelsById?.get(modelId);
  const catalogLocation =
    locationId !== null ? catalogLookup?.locationsById?.get(locationId) : undefined;

  const parentCategory =
    dto.model.category.parentCategoryName ||
    catalogCat?.parent ||
    CATEGORY_PARENT_FALLBACK[dto.model.category.categoryCode] ||
    "Thiết bị an ninh chuyên dụng";

  const manufacturer =
    dto.model.manufacturerName ?? catalogModel?.manufacturer ?? "";

  const specsRecord: Record<string, string> = {};
  for (const spec of dto.specifications || []) {
    if (spec.value !== null && spec.value !== undefined) {
      specsRecord[spec.key] = String(spec.value);
    }
  }

  const locationName =
    dto.locationName ??
    catalogLocation?.name ??
    (locationId !== null
      ? fallbackLocations.find((l) => l.id === locationId)?.name ?? null
      : null);

  return {
    id: dto.id,
    asset_code: dto.assetCode,
    asset_name: dto.assetName,
    parent_category: parentCategory,
    category_id: categoryId,
    category_name: dto.model.category.categoryName,
    model_id: modelId,
    model_name: dto.model.modelName,
    manufacturer,
    serial_number: dto.serialNumber,
    condition_status: normalizeCondition(dto.conditionStatus),
    lifecycle_status: normalizeLifecycle(dto.lifecycleStatus),
    location_id: locationId,
    location_name: locationName,
    department_id: dto.departmentId ? Number(dto.departmentId) : null,
    department_name: dto.departmentName ?? null,
    custodian_id: dto.custodianId ? Number(dto.custodianId) : null,
    custodian_name: dto.custodianName ?? null,
    specifications: specsRecord,
    created_by: dto.createdByName || `Người dùng #${dto.createdBy}`,
    created_at: dto.createdAt,
  };
}

/**
 * Tải danh mục Nhóm/Loại thiết bị, Thông số kỹ thuật động và Model từ API Backend
 * (/api/categories?includeSpecs=true & /api/models)
 */
export async function fetchAssetCatalogs(): Promise<{
  categories: UICategoryOption[];
  models: UIModelOption[];
  locations: UILocationOption[];
  specLabels: Record<string, string>;
}> {
  const [catRes, modRes] = await Promise.all([
    fetch("/api/categories?isActive=true&includeSpecs=true", {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
    }),
    fetch("/api/models?isActive=true", {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
    }),
  ]);

  const catJson = (await catRes.json()) as ApiEnvelope<ApiCategoryDto[]>;
  const modJson = (await modRes.json()) as ApiEnvelope<ApiModelDto[]>;

  if (!catRes.ok || !catJson.success || !modRes.ok || !modJson.success) {
    throw new Error("Không thể tải danh mục thiết bị từ máy chủ.");
  }

  const rawCategories = catJson.data;
  const rawModels = modJson.data;

  // Map parent category ID -> categoryName
  const parentNameById = new Map<string, string>();
  for (const c of rawCategories) {
    if (!c.parentId) {
      parentNameById.set(c.id, c.categoryName);
    }
  }

  // Lọc lấy các danh mục con (Loại thiết bị) thuộc 5 nhóm thiết bị an ninh
  const leafCategories = rawCategories.filter((c) => c.parentId !== null);
  const categoriesToUse =
    leafCategories.length > 0 ? leafCategories : rawCategories;

  const mergedSpecLabels: Record<string, string> = { ...defaultSpecLabels };

  const uiCategories: UICategoryOption[] = categoriesToUse.map((c) => {
    const parentName =
      (c.parentId ? parentNameById.get(c.parentId) : null) ||
      CATEGORY_PARENT_FALLBACK[c.categoryCode] ||
      "Thiết bị an ninh chuyên dụng";

    const specs: string[] = [];
    const required: string[] = [];
    const specDefinitionIds: Record<string, string> = {};
    const catSpecLabels: Record<string, string> = {};

    for (const def of c.specDefinitions || []) {
      specs.push(def.key);
      if (def.isRequired) {
        required.push(def.key);
      }
      specDefinitionIds[def.key] = def.id;
      const labelWithUnit = def.unit ? `${def.label} (${def.unit})` : def.label;
      catSpecLabels[def.key] = def.label;
      mergedSpecLabels[def.key] = labelWithUnit;
      mergedSpecLabels[def.key.toLowerCase()] = labelWithUnit;
    }

    return {
      id: Number(c.id),
      code: c.categoryCode,
      parent: parentName,
      name: c.categoryName,
      specs,
      required,
      specDefinitionIds,
      specLabels: catSpecLabels,
    };
  });

  const validCategoryIds = new Set(uiCategories.map((c) => c.id));

  const uiModels: UIModelOption[] = rawModels
    .filter((m) => validCategoryIds.has(Number(m.categoryId)))
    .map((m) => ({
      id: Number(m.id),
      categoryId: Number(m.categoryId),
      code: m.modelCode,
      name: m.modelName,
      manufacturer: m.manufacturer?.manufacturerName ?? "",
    }));

  return {
    categories: uiCategories.length > 0 ? uiCategories : fallbackCategories.map((fc) => ({
      ...fc,
      code: `CAT_${fc.id}`,
      specDefinitionIds: {},
      specLabels: defaultSpecLabels,
    })),
    models: uiModels.length > 0 ? uiModels : fallbackModels.map((fm) => ({
      ...fm,
      code: null,
    })),
    locations: fallbackLocations,
    specLabels: mergedSpecLabels,
  };
}

/**
 * Lấy danh sách toàn bộ hồ sơ tài sản từ GET /api/assets
 */
export async function fetchAssetsList(): Promise<UIAsset[]> {
  const response = await fetch("/api/assets", {
    method: "GET",
    headers: { Accept: "application/json" },
    cache: "no-store",
  });

  const json = (await response.json()) as ApiEnvelope<ApiAssetResponseDto[]>;

  if (!response.ok || !json.success) {
    const errMsg = !json.success
      ? json.message
      : "Không thể tải danh sách hồ sơ tài sản.";
    throw new AssetApiClientError(
      errMsg,
      response.status,
      !json.success ? json.error.code : "FETCH_ASSETS_ERROR"
    );
  }

  return json.data.map((dto) => mapApiAssetToUIAsset(dto));
}

/**
 * Lấy thông tin chi tiết 1 hồ sơ tài sản theo ID từ GET /api/assets/[id]
 */
export async function fetchAssetDetailById(id: string): Promise<UIAsset | null> {
  const response = await fetch(`/api/assets/${encodeURIComponent(id)}`, {
    method: "GET",
    headers: { Accept: "application/json" },
    cache: "no-store",
  });

  if (response.status === 404) {
    return null;
  }

  const json = (await response.json()) as ApiEnvelope<ApiAssetResponseDto>;

  if (!response.ok || !json.success) {
    const errMsg = !json.success
      ? json.message
      : "Không thể tải thông tin chi tiết hồ sơ tài sản.";
    throw new AssetApiClientError(
      errMsg,
      response.status,
      !json.success ? json.error.code : "FETCH_ASSET_DETAIL_ERROR"
    );
  }

  return mapApiAssetToUIAsset(json.data);
}

/**
 * Gửi yêu cầu tạo mới hồ sơ tài sản lên POST /api/assets
 * Tự động ánh xạ từ dữ liệu Form (UIAsset) sang DTO Backend (ApiCreateAssetRequestDto)
 * và phân tích lỗi 400 / 409 sang fieldErrors cho UI Form.
 */
export async function createAssetProfile(
  formAsset: UIAsset,
  categoryOption?: UICategoryOption
): Promise<UIAsset> {
  // 1. Ánh xạ specifications từ Record<key, value> sang Array<{ definitionId, value }>
  const specItems: Array<{ definitionId: string; value: string }> = [];
  const defIdMap = categoryOption?.specDefinitionIds || {};

  for (const [key, val] of Object.entries(formAsset.specifications || {})) {
    const trimmedVal = val?.trim();
    if (!trimmedVal) continue;

    const definitionId = defIdMap[key];
    if (definitionId) {
      specItems.push({
        definitionId: String(definitionId),
        value: trimmedVal,
      });
    }
  }

  const payload: ApiCreateAssetRequestDto = {
    modelId: String(formAsset.model_id),
    assetCode: formAsset.asset_code.trim().toUpperCase(),
    assetName: formAsset.asset_name.trim(),
    serialNumber: formAsset.serial_number?.trim() || null,
    conditionStatus: formAsset.condition_status,
    locationId:
      formAsset.location_id !== null && formAsset.location_id !== undefined
        ? String(formAsset.location_id)
        : null,
    specifications: specItems,
  };

  const response = await fetch("/api/assets", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "x-user-id": DEFAULT_DEV_USER_ID,
    },
    body: JSON.stringify(payload),
  });

  const json = (await response.json()) as ApiEnvelope<ApiAssetResponseDto>;

  if (!response.ok || !json.success) {
    const code = !json.success ? json.error.code : "UNKNOWN_ERROR";
    const field = !json.success ? json.error.field : null;
    const message = !json.success
      ? json.message
      : "Không thể lưu hồ sơ tài sản.";

    const fieldErrors: Record<string, string> = {};

    if (code === "ASSET_CODE_DUPLICATE" || code === "DUPLICATE_ASSET_CODE") {
      fieldErrors.asset_code = "Mã tài sản đã tồn tại trong hệ thống.";
    } else if (code === "SERIAL_NUMBER_DUPLICATE") {
      fieldErrors.serial_number = "Số serial đã tồn tại trên một tài sản khác.";
    } else if (code === "MODEL_NOT_FOUND" || code === "MODEL_INACTIVE") {
      fieldErrors.model_id = message;
    } else if (code === "CATEGORY_INACTIVE") {
      fieldErrors.category_id = message;
    } else if (code === "REQUIRED_SPECIFICATION_MISSING" && categoryOption) {
      // Tìm trường thông số bắt buộc bị thiếu dựa trên thông báo lỗi
      for (const reqKey of categoryOption.required) {
        const label = categoryOption.specLabels[reqKey] || reqKey;
        if (message.includes(label)) {
          fieldErrors[`spec.${reqKey}`] = message;
        }
      }
    } else if (field === "assetCode") {
      fieldErrors.asset_code = message;
    } else if (field === "assetName") {
      fieldErrors.asset_name = message;
    } else if (field === "serialNumber") {
      fieldErrors.serial_number = message;
    } else if (field === "modelId") {
      fieldErrors.model_id = message;
    }

    throw new AssetApiClientError(
      message,
      response.status,
      code,
      field,
      fieldErrors
    );
  }

  return mapApiAssetToUIAsset(json.data);
}
