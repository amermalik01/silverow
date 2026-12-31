// types/notifications.ts
// Shared shapes for the notifications module. Keep this file framework-free:
// it is imported by server services, API routes and client components alike.

export const NOTIFICATION_CATEGORIES = [
  "general",
  "approval",
  "hr",
  "sales",
  "purchase",
  "inventory",
  "finance",
  "support",
  "system",
] as const;

export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

/**
 * Every event the system can raise. Adding a notification elsewhere is two steps:
 * add the event here, then describe it in NOTIFICATION_EVENTS below.
 */
export const NOTIFICATION_EVENTS = [
  "approval.requested",
  "approval.approved",
  "approval.rejected",
  "approval.cancelled",
  "approval.reopened",
  "system.announcement",
] as const;

export type NotificationEvent = (typeof NOTIFICATION_EVENTS)[number];

export interface NotificationEventDefinition {
  event: NotificationEvent;
  category: NotificationCategory;
  /** Iconify name, used by the bell and the notifications page. */
  icon: string;
  /** Tailwind classes for the icon chip, so a type is recognisable at a glance. */
  tone: string;
}

export const NOTIFICATION_EVENT_DEFINITIONS: Record<NotificationEvent, NotificationEventDefinition> = {
  "approval.requested": {
    event: "approval.requested",
    category: "approval",
    icon: "tabler:shield-check",
    tone: "bg-amber-50 text-amber-700",
  },
  "approval.approved": {
    event: "approval.approved",
    category: "approval",
    icon: "tabler:circle-check",
    tone: "bg-emerald-50 text-emerald-700",
  },
  "approval.rejected": {
    event: "approval.rejected",
    category: "approval",
    icon: "tabler:circle-x",
    tone: "bg-rose-50 text-rose-700",
  },
  "approval.cancelled": {
    event: "approval.cancelled",
    category: "approval",
    icon: "tabler:ban",
    tone: "bg-slate-100 text-slate-600",
  },
  "approval.reopened": {
    event: "approval.reopened",
    category: "approval",
    icon: "tabler:rotate",
    tone: "bg-sky-50 text-sky-700",
  },
  "system.announcement": {
    event: "system.announcement",
    category: "system",
    icon: "tabler:speakerphone",
    tone: "bg-indigo-50 text-indigo-700",
  },
};

export function notificationLook(event: string): NotificationEventDefinition {
  return (
    NOTIFICATION_EVENT_DEFINITIONS[event as NotificationEvent] ?? {
      event: "system.announcement",
      category: "general",
      icon: "tabler:bell",
      tone: "bg-slate-100 text-slate-600",
    }
  );
}

export interface NotificationRecord {
  id: string;
  event_type: string;
  category: NotificationCategory;
  title: string;
  body: string | null;
  url: string | null;
  entity_type: string | null;
  entity_id: string | null;
  actor_name: string | null;
  data: Record<string, unknown>;
  read_at: string | null;
  created_at: string;
}

export interface NotificationListResponse {
  rows: NotificationRecord[];
  unread: number;
  total: number;
}

export interface NotificationDeviceInput {
  token: string;
  platform?: "web" | "android" | "ios";
  user_agent?: string | null;
}
