import { repairController } from "../../../../modules/repairs/repair.controller";

export const GET = repairController.detail;
export const PATCH = repairController.change("EDIT");
