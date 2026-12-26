import type { NextRequest } from "next/server";
import { maintenanceController } from "../../../../../modules/maintenance/maintenance.controller";

export const GET = (request: NextRequest, context: { params: Promise<{ id: string }> }) => maintenanceController.planDetail(request, context);

export const PATCH = (request: NextRequest, context: { params: Promise<{ id: string }> }) => maintenanceController.updatePlan(request, context);
