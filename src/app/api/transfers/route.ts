import { movementController } from "../../../modules/asset-movement/movement.controller";
export const POST = movementController.createTransfer;
export const GET = movementController.listTransfers;
