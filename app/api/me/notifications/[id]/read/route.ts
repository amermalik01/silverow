import { NextResponse } from "next/server";
import { z } from "zod";

import { withSelf } from "@/lib/auth/self";
import { NotificationService } from "@/lib/services/notifications/notification.service";

import { notificationErrorResponse } from "../../_shared";

type Context = { params: Promise<{ id: string }> };

export const POST = withSelf(async (_req, context: Context, self) => {
  try {
    const id = z.guid("Unknown notification").parse((await context.params).id);
    await NotificationService.markRead(self, id);
    return NextResponse.json({ data: { ok: true } });
  } catch (err) {
    return notificationErrorResponse(err, "Could not mark the notification as read");
  }
});
