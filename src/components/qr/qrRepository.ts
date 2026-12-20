import { fetchAssetsList } from "@/lib/api/assets";
import {
  QrApiError,
  fetchAssetQrImageBlob,
  fetchAssetQrMetadata,
  fetchQrAssetByCodeApi,
  fetchQrAssetDetailApi,
  resolveQrTokenApi,
  type QrImageBlobResult,
} from "@/lib/api/qr";
import { AssetApiClientError } from "@/types/asset";

import type {
  QRAsset,
  QRFilter,
  QRMetadata,
  QRResolveResult,
} from "./qrTypes";

export class QRRepositoryError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code: string = "QR_ERROR"
  ) {
    super(message);
    this.name = "QRRepositoryError";
  }
}

function toRepositoryError(error: unknown): QRRepositoryError {
  if (error instanceof QRRepositoryError) {
    return error;
  }
  if (error instanceof QrApiError) {
    return new QRRepositoryError(error.status, error.message, error.code);
  }
  if (error instanceof AssetApiClientError) {
    return new QRRepositoryError(
      error.statusCode,
      error.message,
      error.code
    );
  }
  if (error instanceof Error && error.name === "AbortError") {
    throw error;
  }
  return new QRRepositoryError(
    500,
    "Không thể kết nối tới máy chủ. Vui lòng thử lại.",
    "NETWORK_ERROR"
  );
}

export function getQRErrorMessage(error: unknown): string {
  if (error instanceof QRRepositoryError || error instanceof QrApiError) {
    return error.message;
  }
  if (error instanceof AssetApiClientError) {
    return error.message;
  }
  return "Không thể tải dữ liệu. Vui lòng thử lại.";
}

export function isValidQRToken(token: string): boolean {
  return /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(
    token
  );
}

function normalizeKeyword(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .trim()
    .toLowerCase();
}

export function filterQRAssets(
  assets: readonly QRAsset[],
  filter?: QRFilter
): QRAsset[] {
  const keyword = normalizeKeyword(filter?.keyword ?? "");

  return assets.filter((asset) => {
    const text = normalizeKeyword(
      `${asset.asset_code} ${asset.asset_name} ${asset.serial_number ?? ""}`
    );

    return (
      (!keyword || text.includes(keyword)) &&
      (!filter?.category ||
        asset.parent_category === filter.category ||
        asset.category_name === filter.category) &&
      (!filter?.status || asset.lifecycle_status === filter.status)
    );
  });
}

export async function getQRAssets(filter?: QRFilter): Promise<QRAsset[]> {
  try {
    const assets = await fetchAssetsList();
    return filterQRAssets(assets, filter);
  } catch (error) {
    throw toRepositoryError(error);
  }
}

export async function getQRGroups(): Promise<string[]> {
  try {
    const assets = await fetchAssetsList();
    return [
      ...new Set(
        assets.map((asset) => asset.parent_category).filter(Boolean)
      ),
    ].sort((a, b) => a.localeCompare(b, "vi"));
  } catch {
    return [];
  }
}

export async function getQRAssetById(
  assetId: string,
  signal?: AbortSignal
): Promise<QRAsset> {
  try {
    return await fetchQrAssetDetailApi(assetId, signal);
  } catch (error) {
    throw toRepositoryError(error);
  }
}

export async function getQRMetadata(
  assetId: string,
  signal?: AbortSignal
): Promise<QRMetadata> {
  try {
    return await fetchAssetQrMetadata(assetId, signal);
  } catch (error) {
    throw toRepositoryError(error);
  }
}

export async function getQRImageBlob(
  assetId: string,
  options?: {
    format?: "png" | "svg";
    download?: boolean;
    fallbackCode?: string;
    signal?: AbortSignal;
  }
): Promise<QrImageBlobResult> {
  try {
    return await fetchAssetQrImageBlob(assetId, options);
  } catch (error) {
    throw toRepositoryError(error);
  }
}

export async function resolveQRToken(
  token: string,
  signal?: AbortSignal
): Promise<QRResolveResult> {
  if (!isValidQRToken(token)) {
    throw new QRRepositoryError(
      400,
      "Mã QR không hợp lệ hoặc không đúng định dạng hệ thống.",
      "VALIDATION_ERROR"
    );
  }

  try {
    return await resolveQrTokenApi(token.toLowerCase(), signal);
  } catch (error) {
    throw toRepositoryError(error);
  }
}

/**
 * Tra cứu QR 2 bước theo hợp đồng PA1:
 * Bước 1: GET /api/qr/{token} -> nhận { assetId, assetCode }
 * Bước 2: GET /api/assets/{assetId} -> API FR-01 kiểm tra quyền độc lập
 */
export async function lookupQRToken(
  token: string,
  signal?: AbortSignal
): Promise<QRAsset> {
  const reference = await resolveQRToken(token, signal);
  return getQRAssetById(reference.assetId, signal);
}

/**
 * Tra cứu thay thế bằng mã tài sản (05.5.1): GET /api/assets?assetCode=...
 */
export async function lookupAssetCode(
  assetCode: string,
  signal?: AbortSignal
): Promise<QRAsset> {
  const code = assetCode.trim();

  if (!code) {
    throw new QRRepositoryError(
      400,
      "Vui lòng nhập mã tài sản.",
      "VALIDATION_ERROR"
    );
  }

  try {
    return await fetchQrAssetByCodeApi(code, signal);
  } catch (error) {
    throw toRepositoryError(error);
  }
}

/**
 * Xác thực chuỗi quét từ camera theo BR04-13:
 * Chỉ chấp nhận đường dẫn nội bộ /qr/{uuid-v4}, tuyệt đối chặn domain ngoài.
 * Hỗ trợ đồng thời http/https trên localhost/127.0.0.1 khi kiểm thử local.
 */
export function getQRPath(
  scannedText: string,
  origin: string
): string | null {
  const trimmed = scannedText.trim();
  if (!trimmed) return null;

  try {
    const current = new URL(origin);
    const url = new URL(trimmed, current);

    if (url.username || url.password || url.search || url.hash) {
      return null;
    }

    const isExactOrigin = url.origin === current.origin;
    const isLocalhostSchemeCompat =
      (url.hostname === "localhost" || url.hostname === "127.0.0.1") &&
      url.hostname === current.hostname &&
      url.port === current.port &&
      (url.protocol === "https:" || url.protocol === "http:");

    if (!isExactOrigin && !isLocalhostSchemeCompat) {
      return null;
    }

    const match = url.pathname.match(/^\/qr\/([^/]+)\/?$/);

    if (!match || !isValidQRToken(match[1])) {
      return null;
    }

    return `/qr/${match[1].toLowerCase()}`;
  } catch {
    return null;
  }
}
