// app/components/notifications/useNotifications.ts
// One hook for the bell, the portal page and anything else that shows notifications.

"use client";

import { useCallback } from "react";
import useSWR, { mutate as globalMutate } from "swr";
import { useSession } from "next-auth/react";

import type { NotificationListResponse } from "@/types/notifications";

const EMPTY: NotificationListResponse = { rows: [], unread: 0, total: 0 };

export const NOTIFICATIONS_COUNT_KEY = "/api/me/notifications/count";

async function fetchList(url: string): Promise<NotificationListResponse> {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) return EMPTY;
  const json: { data?: NotificationListResponse } = await res.json();
  return json.data ?? EMPTY;
}

async function fetchCount(url: string): Promise<number> {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) return 0;
  const json: { data?: { count?: number } } = await res.json();
  return json.data?.count ?? 0;
}

/** Revalidate every notification view at once, e.g. after a push arrives. */
export function refreshNotifications(): void {
  void globalMutate(
    (key) => typeof key === "string" && key.startsWith("/api/me/notifications"),
    undefined,
    { revalidate: true },
  );
}

export function useNotificationCount() {
  const { data: session } = useSession();

  const { data = 0 } = useSWR<number>(
    session?.user?.id ? NOTIFICATIONS_COUNT_KEY : null,
    fetchCount,
    { refreshInterval: 60000, revalidateOnFocus: true },
  );

  return data;
}

export function useNotifications(limit = 20, unreadOnly = false) {
  const { data: session } = useSession();

  const key = session?.user?.id
    ? `/api/me/notifications?limit=${limit}${unreadOnly ? "&unread=true" : ""}`
    : null;

  const { data = EMPTY, isLoading, mutate } = useSWR<NotificationListResponse>(key, fetchList, {
    refreshInterval: 60000,
    revalidateOnFocus: true,
  });

  const markRead = useCallback(
    async (id: string) => {
      // Paint it read immediately; the refresh below confirms it.
      void mutate(
        (current) =>
          current
            ? {
                ...current,
                rows: current.rows.map((row) =>
                  row.id === id ? { ...row, read_at: row.read_at ?? new Date().toISOString() } : row,
                ),
                unread: Math.max(0, current.unread - 1),
              }
            : current,
        { revalidate: false },
      );

      await fetch(`/api/me/notifications/${id}/read`, { method: "POST" });
      refreshNotifications();
    },
    [mutate],
  );

  const markAllRead = useCallback(async () => {
    void mutate(
      (current) =>
        current
          ? {
              ...current,
              rows: current.rows.map((row) => ({
                ...row,
                read_at: row.read_at ?? new Date().toISOString(),
              })),
              unread: 0,
            }
          : current,
      { revalidate: false },
    );

    await fetch("/api/me/notifications/read-all", { method: "POST" });
    refreshNotifications();
  }, [mutate]);

  return { ...data, isLoading, markRead, markAllRead, refresh: refreshNotifications };
}
