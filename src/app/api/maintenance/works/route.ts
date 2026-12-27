import type { NextRequest } from "next/server";
import { maintenanceWorkController } from "../../../../modules/maintenance/maintenance-work.controller";

export const GET = (request: NextRequest) => maintenanceWorkController.listWorks(request);
export const POST = (request: NextRequest) => maintenanceWorkController.createWork(request);
