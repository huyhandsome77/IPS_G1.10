import {
  mockQRAssets,
  mockQRReferences,
  mockQRScenarios,
} from "./mockData";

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
  ) {
    super(message);
    this.name = "QRRepositoryError";
  }
}

export function getQRErrorMessage(error: unknown): string {
  if (error instanceof QRRepositoryError) {
    return error.message;
  }

  return "Không thể tải dữ liệu. Bạn thử lại nhé.";
}

export function isValidQRToken(token: string): boolean {
  return /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(
    token,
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

export async function getQRAssets(
  filter?: QRFilter,
): Promise<QRAsset[]> {
  const keyword = normalizeKeyword(filter?.keyword ?? "");

  return mockQRAssets
    .filter((asset) => {
      const text = normalizeKeyword(
        `${asset.asset_code} ${asset.asset_name}`,
      );

      return (
        text.includes(keyword) &&
        (!filter?.category ||
          asset.parent_category === filter.category) &&
        (!filter?.status ||
          asset.lifecycle_status === filter.status)
      );
    })
    .map((asset) => ({ ...asset }));
}

export async function getQRGroups(): Promise<string[]> {
  return [...new Set(mockQRAssets.map((asset) => asset.parent_category))];
}

export async function getQRAssetById(
  assetId: string,
): Promise<QRAsset> {
  const asset = mockQRAssets.find((item) => item.id === assetId);

  if (!asset) {
    throw new QRRepositoryError(
      404,
      "Không tìm thấy tài sản trong phạm vi tra cứu.",
    );
  }

  return { ...asset };
}

// origin lấy từ window.location.origin khi mở popup xem QR.
export async function getQRMetadata(
  assetId: string,
  origin: string,
): Promise<QRMetadata> {
  const asset = await getQRAssetById(assetId);

  const entry = Object.entries(mockQRReferences).find(
    ([, reference]) => reference.assetId === assetId,
  );

  if (!entry) {
    throw new QRRepositoryError(404, "Tài sản chưa có tem QR.");
  }

  const [token] = entry;

  return {
    assetId: asset.id,
    assetCode: asset.asset_code,
    token,
    qrUrl: new URL(`/qr/${token}`, origin).href,
    // Bản mock sẽ tạo ảnh QR ở phần xem tem.
    imageUrl: "",
    createdAt: "2026-12-18T00:00:00.000Z",
  };
}

export async function resolveQRToken(
  token: string,
): Promise<QRResolveResult> {
  if (!isValidQRToken(token)) {
    throw new QRRepositoryError(400, "Tem QR không hợp lệ.");
  }

  const normalizedToken = token.toLowerCase();

  // Các tình huống này chỉ dùng để kiểm tra giao diện.
  if (normalizedToken === mockQRScenarios.forbiddenToken) {
    throw new QRRepositoryError(
      403,
      "Bạn không có quyền tra cứu tài sản này.",
    );
  }

  if (
    normalizedToken === mockQRScenarios.deletedToken ||
    normalizedToken === mockQRScenarios.unknownToken
  ) {
    throw new QRRepositoryError(
      404,
      "Không tìm thấy tài sản trong phạm vi tra cứu.",
    );
  }

  const reference = mockQRReferences[normalizedToken];

  if (!reference) {
    throw new QRRepositoryError(
      404,
      "Không tìm thấy tài sản trong phạm vi tra cứu.",
    );
  }

  return { ...reference };
}

export async function lookupQRToken(
  token: string,
): Promise<QRAsset> {
  const reference = await resolveQRToken(token);
  return getQRAssetById(reference.assetId);
}

export async function lookupAssetCode(
  assetCode: string,
): Promise<QRAsset> {
  const code = assetCode.trim();

  if (!code) {
    throw new QRRepositoryError(400, "Bạn chưa nhập mã tài sản.");
  }

  const asset = mockQRAssets.find(
    (item) => item.asset_code.toLowerCase() === code.toLowerCase(),
  );

  if (!asset) {
    throw new QRRepositoryError(
      404,
      "Không tìm thấy tài sản trong phạm vi tra cứu.",
    );
  }

  return { ...asset };
}

export function getQRPath(
  scannedText: string,
  origin: string,
): string | null {
  try {
    const url = new URL(scannedText.trim(), origin);

    if (
      url.origin !== new URL(origin).origin ||
      url.username ||
      url.password
    ) {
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