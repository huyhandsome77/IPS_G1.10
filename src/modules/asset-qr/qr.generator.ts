import { randomUUID } from "node:crypto";
import QRCode from "qrcode";
import { AppError } from "../../lib/errors";
import { parseQrValue, QrTokenSchema } from "./qr.schema";

export const generateQrToken = () => randomUUID();

export function qrOrigin(value = process.env.ASSET_QR_BASE_URL): string {
  try {
    if (!value || value !== value.trim() || /[\x00-\x20\x7f]/.test(value) || value.length > 2048) throw new Error();
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || url.pathname !== "/") throw new Error();
    return url.origin;
  } catch {
    throw new AppError("Configure ASSET_QR_BASE_URL with the official HTTPS origin.");
  }
}

export function buildQrUrl(token: string, origin = qrOrigin()): string {
  return `${qrOrigin(origin)}/qr/${parseQrValue(QrTokenSchema, token).toLowerCase()}`;
}

export async function generateQrImage(token: string, format: "png" | "svg", origin = qrOrigin()) {
  const url = buildQrUrl(token, origin);
  const options = { errorCorrectionLevel: "Q" as const, margin: 4, width: 512,
    color: { dark: "#000000FF", light: "#FFFFFFFF" } };
  try {
    return format === "svg" ? await QRCode.toString(url, { ...options, type: "svg" })
      // node-qrcode floors a floating point scale; 512 can round down to 511
      // for some symbol sizes. A subpixel epsilon retains a 512px PNG.
      : new Uint8Array(await QRCode.toBuffer(url, { ...options, width: 512.000001, type: "png" }));
  } catch {
    throw new AppError("QR image generation failed.");
  }
}
