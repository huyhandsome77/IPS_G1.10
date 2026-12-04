import type { NextRequest } from "next/server";
import { AppError, BadRequestError } from "./errors";

export const BODY_LIMITS = Object.freeze({
  AUTH_JSON_BYTES: 16 * 1024,       // 16 KiB: login / refresh
  ALLOCATION_JSON_BYTES: 32 * 1024, // 32 KiB: allocations / handovers / receipts
  ASSET_JSON_BYTES: 64 * 1024,      // 64 KiB: asset profiles + dynamic specs
  CATEGORY_JSON_BYTES: 64 * 1024,   // 64 KiB: categories + initial spec definitions
  MODEL_JSON_BYTES: 32 * 1024,      // 32 KiB: asset models
});

export interface BoundedJsonOptions {
  requireObject?: boolean;
  tooLargeMessage?: string;
}

function isSupportedJsonMediaType(rawHeader: string | null): boolean {
  if (!rawHeader) return true;
  const mediaType = rawHeader.split(";")[0]?.trim().toLowerCase() ?? "";
  if (!mediaType) return true;
  // Fetch/NextRequest defaults string bodies without explicit header to text/plain;
  // JSON parsing still strictly enforces valid JSON below.
  return mediaType === "application/json" || mediaType.endsWith("+json") || mediaType === "text/plain";
}

export async function readBoundedJsonBody(
  request: NextRequest,
  maxBytes: number,
  options: BoundedJsonOptions = {}
): Promise<unknown> {
  if (!isSupportedJsonMediaType(request.headers.get("content-type"))) {
    throw new AppError("Content-Type must be application/json.", 415, "UNSUPPORTED_MEDIA_TYPE");
  }

  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader !== null) {
    const trimmed = contentLengthHeader.trim();
    if (!/^\d+$/.test(trimmed)) {
      throw new BadRequestError("Invalid Content-Length header.", "INVALID_CONTENT_LENGTH");
    }
    const declared = Number(trimmed);
    if (!Number.isSafeInteger(declared) || declared > maxBytes) {
      throw new AppError(options.tooLargeMessage ?? "Request payload too large.", 413, "PAYLOAD_TOO_LARGE");
    }
  }

  const reader = request.body?.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;

  if (reader) {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new AppError(options.tooLargeMessage ?? "Request payload too large.", 413, "PAYLOAD_TOO_LARGE");
      }
      chunks.push(chunk.value);
    }
  }

  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new BadRequestError("Request body must be valid JSON.", "MALFORMED_JSON");
  }

  if (options.requireObject && (!parsed || typeof parsed !== "object" || Array.isArray(parsed))) {
    throw new BadRequestError("Request body must be a JSON object.", "MALFORMED_JSON");
  }

  return parsed;
}
