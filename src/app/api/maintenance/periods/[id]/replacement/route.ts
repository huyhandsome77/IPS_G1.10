import type { NextRequest } from "next/server";
import { maintenanceWorkController } from "../../../../../../modules/maintenance/maintenance-work.controller";

export const POST = (request: NextRequest, context: { params: Promise<{ id: string }> }) => maintenanceWorkController.replacement(request, context);
