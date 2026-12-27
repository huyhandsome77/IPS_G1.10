import type { NextRequest } from "next/server";
import { maintenanceWorkController } from "../../../../../../modules/maintenance/maintenance-work.controller";

export const PATCH = (request: NextRequest, context: { params: Promise<{ id: string }> }) => maintenanceWorkController.assignment(request, context);
