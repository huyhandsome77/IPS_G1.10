import { assetService, type AssetService } from "../assets/asset.service";
import { NotFoundError } from "../../lib/errors";
import { QrRepository } from "./qr.repository";
import { assertQrReadAuthorization, type QrReadAuthorization } from "./qr.policy";
import { parseQrValue, QrAssetIdSchema, QrTokenSchema } from "./qr.schema";
import { mapQrMetadata } from "./qr.mapper";
import { generateQrImage } from "./qr.generator";
import { assertAssetReadAuthorization, type AssetReadAuthorization } from "../assets/asset-write-authorization";

export class QrService {
  constructor(private readonly repository = new QrRepository(), private readonly assets: AssetService = assetService,
    private readonly render = generateQrImage) {}

  async metadata(id: string, authorization: QrReadAuthorization) {
    assertQrReadAuthorization(authorization);
    parseQrValue(QrAssetIdSchema, id);
    const asset = await this.assets.getAssetById(id, authorization.assetRead);
    const qr = await this.repository.findByAssetId(BigInt(id), authorization);
    if (!qr) throw new NotFoundError("QR code not found.", "QR_NOT_FOUND");
    return mapQrMetadata(qr, asset.assetCode);
  }

  async image(id: string, format: "png" | "svg", authorization: QrReadAuthorization) {
    const metadata = await this.metadata(id, authorization);
    return { assetCode: metadata.assetCode, body: await this.render(metadata.token, format) };
  }

  async resolve(token: string, authorization: AssetReadAuthorization) {
    assertAssetReadAuthorization(authorization);
    const valid = parseQrValue(QrTokenSchema, token).toLowerCase();
    const asset = await this.repository.findByToken(valid, authorization);
    if (!asset) throw new NotFoundError("QR code not found.", "QR_NOT_FOUND");
    return { assetId: asset.id.toString(), assetCode: asset.assetCode };
  }
}
