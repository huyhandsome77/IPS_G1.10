import type { QrMetadata, QrRecord } from "./qr.types";
import { buildQrUrl } from "./qr.generator";

export function mapQrMetadata(qr: QrRecord, assetCode: string, origin?: string): QrMetadata {
  return { assetId: qr.assetId.toString(), assetCode, token: qr.token,
    qrUrl: buildQrUrl(qr.token, origin), imageUrl: `/api/assets/${qr.assetId}/qr/image`,
    createdAt: qr.createdAt.toISOString() };
}

export function qrFilename(assetCode: string, format: "png" | "svg") {
  const safe = assetCode.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 50) || "asset";
  return `${safe}-qr.${format}`;
}
