import type { NextRequest } from "next/server";
import { notificationController } from "../../../../modules/notifications/notification.controller";

export const GET = (request: NextRequest) => notificationController.unreadCount(request);
