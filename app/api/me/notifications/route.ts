import { NextResponse } from "next/server";

import { withSelf } from "@/lib/auth/self";
import { NotificationService } from "@/lib/services/notifications/notification.service";
import { notificationListQuerySchema } from "@/lib/validations/notifications.schema";

import { notificationErrorResponse } from "./_shared";

export const GET = withSelf(async (req, _context: unknown, self) => {
  try {
    const url = new URL(req.url);
    const query = notificationListQuerySchema.parse({
      limit: url.searchParams.get("limit") ?? undefined,
      unread: url.searchParams.get("unread") ?? undefined,
    });

    return NextResponse.json({
      data: await NotificationService.listMine(self, {
        limit: query.limit,
        unreadOnly: query.unread,
      }),
    });
  } catch (err) {
    return notificationErrorResponse(err, "Could not load your notifications");
  }
});
