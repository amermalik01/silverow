// app/components/notifications/NotificationsProvider.tsx
// Registers this browser for FCM once someone is signed in, and turns a
// foreground push into a toast plus a refresh of the bell. Renders nothing.

"use client";

import { useEffect, useRef } from "react";
import { useSession } from "next-auth/react";
import { toast } from "sonner";

import { isFirebaseConfigured, onForegroundMessage, requestFcmToken } from "@/lib/firebase/client";

import { refreshNotifications } from "./useNotifications";

export default function NotificationsProvider() {
  const { data: session, status } = useSession();
  const userId = session?.user?.id;
  const registeredFor = useRef<string | null>(null);

  // Register (or refresh) the device token for the signed-in person.
  useEffect(() => {
    if (status !== "authenticated" || !userId) return;
    if (!isFirebaseConfigured()) return;
    if (registeredFor.current === userId) return;

    let cancelled = false;
    registeredFor.current = userId;

    (async () => {
      const token = await requestFcmToken();
      if (!token || cancelled) return;

      try {
        await fetch("/api/me/notifications/devices", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            token,
            platform: "web",
            user_agent: navigator.userAgent.slice(0, 500),
          }),
        });
      } catch (err) {
        console.warn("[notifications] could not register this device:", err);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [status, userId]);

  // Show pushes that land while the tab is focused.
  useEffect(() => {
    if (status !== "authenticated") return;
    if (!isFirebaseConfigured()) return;

    let unsubscribe: (() => void) | undefined;
    let cancelled = false;

    (async () => {
      const off = await onForegroundMessage((payload) => {
        const title = payload.notification?.title ?? "New notification";
        const body = payload.notification?.body;

        toast(title, { description: body, duration: 6000 });
        refreshNotifications();
      });

      if (cancelled) off();
      else unsubscribe = off;
    })();

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [status]);

  return null;
}
