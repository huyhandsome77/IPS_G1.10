import type { NextRequest } from "next/server";
import { qrController } from "../../../../../../modules/asset-qr/qr.controller";

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return qrController.image(request, context);
}
