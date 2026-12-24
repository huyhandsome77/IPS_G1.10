import type { NextRequest } from "next/server";
import { maintenanceController } from "../../../../../../modules/maintenance/maintenance.controller";

export const POST = (request: NextRequest, context: { params: Promise<{ id: string }> }) => maintenanceController.resume(request, context);
