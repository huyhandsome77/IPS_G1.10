import { allocationController } from "../../../modules/asset-allocation/allocation.controller";
import type { NextRequest } from "next/server";
export const GET = (request: NextRequest) => allocationController.list(request);
export const POST = (request: NextRequest) => allocationController.create(request);
