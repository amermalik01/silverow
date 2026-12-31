// lib/firebase/client.ts
// Browser-side Firebase, used only for Cloud Messaging.
//
// The existing /sw.js already owns the default "/" scope, so the messaging
// worker is registered under its own scope and handed to getToken(). Registering
// both at "/" would make the second one replace the first.

"use client";

import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import {
  getMessaging,
  getToken,
  isSupported,
  onMessage,
  type MessagePayload,
  type Messaging,
} from "firebase/messaging";

export const FCM_SW_URL = "/firebase-messaging-sw.js";
export const FCM_SW_SCOPE = "/firebase-cloud-messaging-push-scope";

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
  measurementId: process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID,
};

export function isFirebaseConfigured(): boolean {
  return Boolean(
    firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.messagingSenderId,
  );
}

function firebaseApp(): FirebaseApp {
  return getApps().length ? getApp() : initializeApp(firebaseConfig);
}

async function messagingIfSupported(): Promise<Messaging | null> {
  if (!isFirebaseConfigured()) return null;
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return null;
  if (!(await isSupported().catch(() => false))) return null;

  return getMessaging(firebaseApp());
}

async function messagingWorker(): Promise<ServiceWorkerRegistration | null> {
  try {
    const existing = await navigator.serviceWorker.getRegistration(FCM_SW_SCOPE);
    if (existing?.active) return existing;

    return await navigator.serviceWorker.register(FCM_SW_URL, { scope: FCM_SW_SCOPE });
  } catch (err) {
    console.warn("[notifications] messaging worker failed to register:", err);
    return null;
  }
}

/**
 * Ask for permission (if not already decided) and return this browser's FCM token.
 * Returns null whenever push is unavailable: unsupported browser, denied
 * permission, or missing configuration. Callers treat null as "no push".
 */
export async function requestFcmToken(): Promise<string | null> {
  const vapidKey = process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY;
  if (!vapidKey) return null;

  const messaging = await messagingIfSupported();
  if (!messaging) return null;

  if (typeof Notification === "undefined") return null;

  let permission = Notification.permission;
  if (permission === "default") permission = await Notification.requestPermission();
  if (permission !== "granted") return null;

  const registration = await messagingWorker();
  if (!registration) return null;

  try {
    return await getToken(messaging, { vapidKey, serviceWorkerRegistration: registration });
  } catch (err) {
    console.warn("[notifications] could not get an FCM token:", err);
    return null;
  }
}

/** Messages that arrive while the tab is focused; the SW handles the rest. */
export async function onForegroundMessage(
  handler: (payload: MessagePayload) => void,
): Promise<() => void> {
  const messaging = await messagingIfSupported();
  if (!messaging) return () => {};

  return onMessage(messaging, handler);
}

export type { MessagePayload };
