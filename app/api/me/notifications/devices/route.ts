import { NextResponse } from "next/server";

import { withSelf } from "@/lib/auth/self";
import { NotificationService } from "@/lib/services/notifications/notification.service";
import {
  notificationDeviceRemoveSchema,
  notificationDeviceSchema,
} from "@/lib/validations/notifications.schema";

import { notificationErrorResponse } from "../_shared";

/** Save the browser's FCM token so this person can be pushed to. */
export const POST = withSelf(async (req, _context: unknown, self) => {
  try {
    const input = notificationDeviceSchema.parse(await req.json());
    await NotificationService.registerDevice(self, input);
    return NextResponse.json({ data: { ok: true, push: NotificationService.pushEnabled() } });
  } catch (err) {
    return notificationErrorResponse(err, "Could not register this device for notifications");
  }
});

/** Forget a token, e.g. when the person turns notifications off. */
export const DELETE = withSelf(async (req, _context: unknown, self) => {
  try {
    const { token } = notificationDeviceRemoveSchema.parse(await req.json());
    await NotificationService.removeDevice(self, token);
    return NextResponse.json({ data: { ok: true } });
  } catch (err) {
    return notificationErrorResponse(err, "Could not remove this device");
  }
});
