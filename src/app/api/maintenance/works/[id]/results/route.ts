import type { NextRequest } from "next/server";
import { maintenanceWorkController } from "../../../../../../modules/maintenance/maintenance-work.controller";

export const POST = (request: NextRequest, context: { params: Promise<{ id: string }> }) => maintenanceWorkController.recordResult(request, context);
export const GET = (request: NextRequest, context: { params: Promise<{ id: string }> }) => maintenanceWorkController.workResults(request, context);
