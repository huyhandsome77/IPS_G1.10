import type { NextRequest } from "next/server";
import { maintenanceController } from "../../../../modules/maintenance/maintenance.controller";

export const GET = (request: NextRequest) => maintenanceController.listPlans(request);

export const POST = (request: NextRequest) => maintenanceController.createPlan(request);
