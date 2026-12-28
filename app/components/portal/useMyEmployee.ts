// app/components/portal/useMyEmployee.ts
// The signed-in person's own profile, and whether their login is linked to an employee record.

"use client";

import useSWR from "swr";

import { fetchData } from "@/app/components/hr/leaves/leaveUi";
import type { MyProfile } from "@/types/profile";

export function useMyEmployee() {
  const { data: profile, error } = useSWR<MyProfile, Error>("/api/me", fetchData<MyProfile>);

  return { profile, error, linked: Boolean(profile?.employee) };
}
