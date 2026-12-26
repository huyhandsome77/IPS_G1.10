import type { NextRequest } from "next/server";
import { maintenanceController } from "../../../../modules/maintenance/maintenance.controller";

export const GET = (request: NextRequest) => maintenanceController.listPeriods(request);
