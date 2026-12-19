import type { NextRequest } from "next/server";
import { notificationController } from "../../../../modules/notifications/notification.controller";

export const PATCH = (request: NextRequest) => notificationController.markAllRead(request);
