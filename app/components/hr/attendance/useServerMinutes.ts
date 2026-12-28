// app/components/hr/attendance/useServerMinutes.ts

"use client";

import { useEffect, useState } from "react";

import { timeToMinutes } from "@/lib/hr/leave-days";

/**
 * Minutes since midnight on the company clock, kept moving by the browser's clock.
 * `now` is the server's time when the data loaded: give the component `key={now}` so new data restarts it.
 */
export function useServerMinutes(now: string): number {
  const [loadedAt] = useState(() => Date.now());
  const [tick, setTick] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setTick(Date.now()), 10_000);
    return () => window.clearInterval(id);
  }, []);

  return timeToMinutes(now) + Math.floor((tick - loadedAt) / 60_000);
}
