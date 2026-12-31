import { NextResponse } from "next/server";

import { withSelf } from "@/lib/auth/self";
import { NotificationService } from "@/lib/services/notifications/notification.service";

import { notificationErrorResponse } from "../_shared";

export const POST = withSelf(async (_req, _context: unknown, self) => {
  try {
    return NextResponse.json({
      data: { updated: await NotificationService.markAllRead(self) },
    });
  } catch (err) {
    return notificationErrorResponse(err, "Could not mark your notifications as read");
  }
});
