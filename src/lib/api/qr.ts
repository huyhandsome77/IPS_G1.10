/**
 * Tầng API Client tích hợp FE–BE cho chức năng Quản lý & Tra cứu QR Code (PA1)
 * Dự án: IPS_G1.10 - Security Asset Management System
 * Task: G1GO-83 (Sprint 5)
 * Contract: docs/api/ASSET-QR-API.md
 */

import { authorizedFetch, clearStoredAuthSession } from "@/lib/api/auth";
import { mapApiAssetToUIAsset } from "@/lib/api/assets";
import type { ApiAssetResponseDto, ApiEnvelope, UIAsset } from "@/types/asset";
import type { QRMetadata, QRResolveResult } from "@/components/qr/qrTypes";

export class QrApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code: string = "QR_API_ERROR"
  ) {
    super(message);
    this.name = "QrApiError";
  }
}

export interface QrImageBlobResult {
  blob: Blob;
  contentType: string;
  filename: string;
}

function defaultErrorMessage(status: number, code?: string): string {
  if (status === 401) {
    return "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.";
  }
  if (status === 403) {
    return "Bạn không có quyền truy cập hoặc thực hiện thao tác này.";
  }
  if (status === 404 && code === "QR_NOT_FOUND") {
    return "Không tìm thấy mã QR hợp lệ trong phạm vi tra cứu của bạn.";
  }
  if (status === 404) {
    return "Không tìm thấy tài sản trong phạm vi tra cứu của bạn.";
  }
  if (status === 400) {
    return "Dữ liệu yêu cầu hoặc mã QR không hợp lệ.";
  }
  if (status === 429) {
    return "Hệ thống đang bận do quá nhiều yêu cầu. Vui lòng thử lại sau ít phút.";
  }
  if (status === 503) {
    return "Hệ thống tạm thời không khả dụng. Vui lòng thử lại sau.";
  }
  return "Không thể kết nối tới máy chủ. Vui lòng thử lại.";
}

async function parseJsonError(response: Response): Promise<QrApiError> {
  const payload = (await response.json().catch(() => null)) as
    | {
        success?: boolean;
        message?: string;
        error?: { code?: string };
      }
    | null;

  const code = payload?.error?.code ?? `HTTP_${response.status}`;
  const message =
    payload && typeof payload.message === "string" && payload.message.trim()
      ? payload.message
      : defaultErrorMessage(response.status, code);

  if (response.status === 401) {
    clearStoredAuthSession();
  }

  return new QrApiError(response.status, message, code);
}

function parseFilename(
  contentDisposition: string | null,
  fallback: string
): string {
  if (!contentDisposition) return fallback;
  const match = contentDisposition.match(/filename="?([^";\r\n]+)"?/i);
  if (!match?.[1]) return fallback;
  return match[1].trim() || fallback;
}

/**
 * API 02: GET /api/assets/{assetId}/qr
 * Yêu cầu đồng thời asset.read + asset.qr.read (giao hai phạm vi).
 */
export async function fetchAssetQrMetadata(
  assetId: string,
  signal?: AbortSignal
): Promise<QRMetadata> {
  const response = await authorizedFetch(
    `/api/assets/${encodeURIComponent(assetId)}/qr`,
    {
      method: "GET",
      cache: "no-store",
      signal,
    }
  );

  if (!response.ok) {
    throw await parseJsonError(response);
  }

  const json = (await response.json().catch(() => null)) as
    | ApiEnvelope<QRMetadata>
    | null;

  if (!json || !json.success || !json.data?.token) {
    throw new QrApiError(
      500,
      "Dữ liệu mã QR trả về không hợp lệ.",
      "INVALID_QR_METADATA"
    );
  }

  return json.data;
}

/**
 * API 03: GET /api/assets/{assetId}/qr/image?format=png|svg&download=false|true
 * Tải ảnh nhị phân qua Authorization: Bearer -> Blob để tạo Blob URL an toàn.
 */
export async function fetchAssetQrImageBlob(
  assetId: string,
  options: {
    format?: "png" | "svg";
    download?: boolean;
    fallbackCode?: string;
    signal?: AbortSignal;
  } = {}
): Promise<QrImageBlobResult> {
  const format = options.format ?? "png";
  const download = options.download ?? false;
  const query = new URLSearchParams({
    format,
    download: String(download),
  });

  const response = await authorizedFetch(
    `/api/assets/${encodeURIComponent(assetId)}/qr/image?${query.toString()}`,
    {
      method: "GET",
      headers: {
        Accept:
          format === "svg"
            ? "image/svg+xml, application/json"
            : "image/png, application/json",
      },
      cache: "no-store",
      signal: options.signal,
    }
  );

  if (!response.ok) {
    throw await parseJsonError(response);
  }

  const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
  const expectedPrefix = format === "svg" ? "image/svg+xml" : "image/png";
  if (!contentType.startsWith(expectedPrefix)) {
    throw new QrApiError(
      500,
      "Định dạng ảnh QR trả về từ máy chủ không hợp lệ.",
      "INVALID_QR_IMAGE_MIME"
    );
  }

  const blob = await response.blob();
  const safeBase = (options.fallbackCode || `asset-${assetId}`).replace(
    /[^A-Za-z0-9._-]/g,
    "_"
  );
  const filename = parseFilename(
    response.headers.get("content-disposition"),
    `${safeBase}-qr.${format}`
  );

  return { blob, contentType, filename };
}

/**
 * API 04 (Bước 1): GET /api/qr/{token}
 * Chỉ yêu cầu asset.read + Data Scope; trả định danh tối thiểu { assetId, assetCode }.
 */
export async function resolveQrTokenApi(
  token: string,
  signal?: AbortSignal
): Promise<QRResolveResult> {
  const response = await authorizedFetch(
    `/api/qr/${encodeURIComponent(token)}`,
    {
      method: "GET",
      cache: "no-store",
      signal,
    }
  );

  if (!response.ok) {
    throw await parseJsonError(response);
  }

  const json = (await response.json().catch(() => null)) as
    | ApiEnvelope<QRResolveResult>
    | null;

  if (!json || !json.success || !json.data?.assetId) {
    throw new QrApiError(
      500,
      "Không nhận diện được định danh tài sản từ mã QR.",
      "INVALID_QR_RESOLVE"
    );
  }

  return json.data;
}

/**
 * Bước 2 tra cứu QR: GET /api/assets/{assetId}
 * Gọi độc lập API hồ sơ FR-01 để kiểm tra lại asset.read + Data Scope hiện tại.
 */
export async function fetchQrAssetDetailApi(
  assetId: string,
  signal?: AbortSignal
): Promise<UIAsset> {
  const response = await authorizedFetch(
    `/api/assets/${encodeURIComponent(assetId)}`,
    {
      method: "GET",
      cache: "no-store",
      signal,
    }
  );

  if (!response.ok) {
    throw await parseJsonError(response);
  }

  const json = (await response.json().catch(() => null)) as
    | ApiEnvelope<ApiAssetResponseDto>
    | null;

  if (!json || !json.success || !json.data?.id) {
    throw new QrApiError(
      500,
      "Không thể đọc thông tin hồ sơ tài sản.",
      "INVALID_ASSET_DETAIL"
    );
  }

  return mapApiAssetToUIAsset(json.data);
}

/**
 * Tra cứu thay thế bằng mã tài sản (05.5.1): GET /api/assets?assetCode={code}
 */
export async function fetchQrAssetByCodeApi(
  assetCode: string,
  signal?: AbortSignal
): Promise<UIAsset> {
  const normalized = assetCode.trim();
  const query = new URLSearchParams({ assetCode: normalized });
  const response = await authorizedFetch(`/api/assets?${query.toString()}`, {
    method: "GET",
    cache: "no-store",
    signal,
  });

  if (!response.ok) {
    throw await parseJsonError(response);
  }

  const json = (await response.json().catch(() => null)) as
    | ApiEnvelope<ApiAssetResponseDto>
    | null;

  if (!json || !json.success || !json.data?.id) {
    throw new QrApiError(
      404,
      "Không tìm thấy tài sản trong phạm vi tra cứu.",
      "ASSET_NOT_FOUND"
    );
  }

  return mapApiAssetToUIAsset(json.data);
}
