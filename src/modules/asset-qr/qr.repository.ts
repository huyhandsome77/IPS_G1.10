import { Prisma, type PrismaClient } from "@prisma/client";
import { prisma } from "../../app/api/_lib/prisma";
import { AppError, ConflictError } from "../../lib/errors";
import { assertQrReadAuthorization, type QrReadAuthorization } from "./qr.policy";
import { generateQrToken } from "./qr.generator";
import type { QrRecord } from "./qr.types";
import { assertAssetReadAuthorization, type AssetReadAuthorization } from "../assets/asset-write-authorization";

export function mapQrDatabaseError(error: unknown): unknown {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2010" && /^(08\w{3}|53300|57P01)$/.test(String(error.meta?.code)))
      return new AppError("Database is temporarily unavailable.", 503, "DATABASE_UNAVAILABLE");
    if (error.code === "P2010" && ["40001", "40P01", "23505"].includes(String(error.meta?.code)))
      return new ConflictError("Database transaction conflict.", "CONCURRENT_MODIFICATION");
    if (error.code === "P2010" && error.meta?.code === "PQR01")
      return new ConflictError("QR identifier collision.", "QR_TOKEN_CONFLICT");
    if (error.code === "P2034") return new ConflictError("Transaction conflict; retry the request.", "CONCURRENT_MODIFICATION");
    if (error.code === "P2002") {
      const target = String(error.meta?.target ?? "");
      if (target.includes("asset_id")) return new ConflictError("The asset already has a QR code.", "QR_ASSET_CONFLICT");
      if (target.includes("token")) return new ConflictError("QR identifier collision.", "QR_TOKEN_CONFLICT");
    }
  }
  return error;
}

export async function createAssetQr(tx: Prisma.TransactionClient, assetId: bigint) {
  try {
    const rows = await tx.$queryRaw<QrRecord[]>`SELECT asset_id AS "assetId", token, created_at AS "createdAt"
      FROM public.insert_asset_qr_code(${assetId}, ${generateQrToken()}::uuid)`;
    if (!rows.length) throw new ConflictError("The asset already has a QR code.", "QR_ASSET_CONFLICT");
    return rows[0];
  }
  catch (error) { throw mapQrDatabaseError(error); }
}

export class QrRepository {
  constructor(private readonly db: PrismaClient = prisma) {}

  async findByToken(token: string, authorization: AssetReadAuthorization) {
    assertAssetReadAuthorization(authorization);
    return this.db.asset.findFirst({ where: { AND: [authorization.assets,
      { deletedAt: null, qrCode: { is: { token } } }] }, select: { id: true, assetCode: true } });
  }

  async findByAssetId(assetId: bigint, authorization: QrReadAuthorization) {
    assertQrReadAuthorization(authorization);
    return this.db.assetQrCode.findFirst({ where: { assetId,
      asset: { is: { AND: [{ deletedAt: null }, authorization.assets] } } } });
  }
}
