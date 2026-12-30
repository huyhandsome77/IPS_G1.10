import { repairController } from "../../../modules/repairs/repair.controller";

export const GET = repairController.list;
export const POST = repairController.create;
