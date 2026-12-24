import type { NextRequest } from "next/server";
import { maintenanceController } from "../../../../../modules/maintenance/maintenance.controller";

export const GET = (request: NextRequest, context: { params: Promise<{ id: string }> }) => maintenanceController.periodDetail(request, context);
