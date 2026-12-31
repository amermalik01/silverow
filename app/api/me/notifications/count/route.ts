import { NextResponse } from "next/server";

import { withSelf } from "@/lib/auth/self";
import { NotificationService } from "@/lib/services/notifications/notification.service";

import { notificationErrorResponse } from "../_shared";

export const GET = withSelf(async (_req, _context: unknown, self) => {
  try {
    return NextResponse.json({
      data: { count: await NotificationService.unreadCount(self) },
    });
  } catch (err) {
    return notificationErrorResponse(err, "Could not load your notification count");
  }
});
