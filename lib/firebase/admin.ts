// lib/firebase/admin.ts
// Server-side Firebase Admin, used only to deliver FCM pushes.
// Push is optional: when the service-account env vars are absent the app still
// records in-app notifications, it just skips the push leg.

import { cert, getApp, getApps, initializeApp, type App } from "firebase-admin/app";
import { getMessaging, type Messaging } from "firebase-admin/messaging";

const APP_NAME = "silvin-admin";

/** Private keys are stored with literal \n in .env, so unescape them here. */
function readPrivateKey(): string | null {
  const raw = process.env.FIREBASE_PRIVATE_KEY;
  if (!raw) return null;
  const key = raw.replace(/\\n/g, "\n").replace(/^"|"$/g, "").trim();
  return key.includes("BEGIN PRIVATE KEY") ? key : null;
}

export function isPushConfigured(): boolean {
  return Boolean(
    process.env.FIREBASE_PROJECT_ID && process.env.FIREBASE_CLIENT_EMAIL && readPrivateKey(),
  );
}

let warned = false;

function adminApp(): App | null {
  if (!isPushConfigured()) {
    if (!warned) {
      warned = true;
      console.warn(
        "[notifications] FCM push disabled: set FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY to enable it.",
      );
    }
    return null;
  }

  const existing = getApps().find((app) => app.name === APP_NAME);
  if (existing) return getApp(APP_NAME);

  return initializeApp(
    {
      credential: cert({
        projectId: process.env.FIREBASE_PROJECT_ID,
        clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
        privateKey: readPrivateKey() as string,
      }),
    },
    APP_NAME,
  );
}

export function messaging(): Messaging | null {
  const app = adminApp();
  return app ? getMessaging(app) : null;
}
