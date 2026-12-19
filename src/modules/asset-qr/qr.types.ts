export interface QrRecord {
  assetId: bigint;
  token: string;
  createdAt: Date;
}

export interface QrMetadata {
  assetId: string;
  assetCode: string;
  token: string;
  qrUrl: string;
  imageUrl: string;
  createdAt: string;
}
