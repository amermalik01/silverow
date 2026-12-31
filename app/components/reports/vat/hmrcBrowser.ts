// app/components/reports/vat/hmrcBrowser.ts
// The browser details HMRC's fraud prevention headers need (WEB_APP_VIA_SERVER): a device id
// kept on this device, screen and window size, time zone and user agent.

import type { HmrcClientInfo } from "@/types/finance/vat-return";

const DEVICE_KEY = "silverow.hmrc.device-id";

function deviceId(): string {
  try {
    const existing = window.localStorage.getItem(DEVICE_KEY);
    if (existing && /^[0-9a-f-]{36}$/i.test(existing)) return existing;
    const id = crypto.randomUUID();
    window.localStorage.setItem(DEVICE_KEY, id);
    return id;
  } catch {
    return crypto.randomUUID();
  }
}

/** UTC±hh:mm, e.g. UTC+05:00. */
function timezone(): string {
  const offset = -new Date().getTimezoneOffset();
  const sign = offset >= 0 ? "+" : "-";
  const abs = Math.abs(offset);
  return `UTC${sign}${String(Math.floor(abs / 60)).padStart(2, "0")}:${String(abs % 60).padStart(2, "0")}`;
}

export function hmrcClientInfo(): HmrcClientInfo {
  return {
    device_id: deviceId(),
    user_agent: navigator.userAgent,
    timezone: timezone(),
    screens: {
      width: Math.round(window.screen.width) || 1,
      height: Math.round(window.screen.height) || 1,
      scaling_factor: Math.round((window.devicePixelRatio || 1) * 100) / 100,
      colour_depth: window.screen.colorDepth || 24,
    },
    window: { width: Math.max(1, Math.round(window.innerWidth)), height: Math.max(1, Math.round(window.innerHeight)) },
    collected_at: new Date().toISOString(),
  };
}
