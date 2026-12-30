// app/components/auth/PasswordExpiryReminder.tsx
// Once a day, when the password expires within the company's reminder period (Password
// Settings), a reminder with a link to change it on My Profile.

"use client";

import { useEffect } from "react";
import { useSession } from "next-auth/react";
import { toast } from "sonner";

const DAY = 86_400_000;

export default function PasswordExpiryReminder() {
  const { data: session } = useSession();
  const expiresAt = session?.user?.password_expires_at;
  const reminderDays = session?.user?.password_reminder_days ?? 0;
  const slug = session?.user?.company_slug;
  const userId = session?.user?.id;

  useEffect(() => {
    if (!expiresAt || !slug || !userId || session?.user?.must_change_password) return;
    const left = Math.ceil((Date.parse(expiresAt) - Date.now()) / DAY);
    if (Number.isNaN(left) || left > reminderDays) return;
    const key = `pwd-reminder:${userId}`;
    const today = new Date().toISOString().slice(0, 10);
    try {
      if (window.localStorage.getItem(key) === today) return;
      window.localStorage.setItem(key, today);
    } catch {
      // storage unavailable: remind anyway
    }
    toast.warning(left <= 0 ? "Your password has expired" : `Your password expires in ${left} day${left === 1 ? "" : "s"}`, {
      description: "Change it now on My Profile.",
      duration: 10_000,
      action: { label: "Change", onClick: () => window.location.assign(`/${slug}/profile?change-password=1`) },
    });
  }, [expiresAt, reminderDays, slug, userId, session?.user?.must_change_password]);

  return null;
}
