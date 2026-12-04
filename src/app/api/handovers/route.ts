import { allocationController } from "../../../modules/asset-allocation/allocation.controller";
import type { NextRequest } from "next/server";
export const GET = (request: NextRequest) => allocationController.handoverList(request);
export const POST = (request: NextRequest) => allocationController.handoverCreate(request);
