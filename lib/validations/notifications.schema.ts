// lib/validations/notifications.schema.ts

import { z } from "zod";

export const notificationListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  unread: z
    .union([z.literal("true"), z.literal("false"), z.boolean()])
    .optional()
    .transform((v) => v === true || v === "true"),
});

export type NotificationListQuery = z.infer<typeof notificationListQuerySchema>;

export const notificationDeviceSchema = z.object({
  token: z.string().min(20, "A valid device token is required").max(4096),
  platform: z.enum(["web", "android", "ios"]).default("web"),
  user_agent: z.string().max(500).optional().nullable(),
});

export type NotificationDeviceInput = z.infer<typeof notificationDeviceSchema>;

export const notificationDeviceRemoveSchema = z.object({
  token: z.string().min(20).max(4096),
});
