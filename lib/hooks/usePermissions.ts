// lib/hooks/usePermissions.ts
"use client";

import { useCallback, useMemo } from "react";
import useSWR from "swr";

import { canOpenPath, type ClientAccess } from "@/lib/rbac/route-access";
import type { PermissionCode } from "@/types/rbac";

type MyPermissions = {
  is_admin: boolean;
  permissions: string[];
  is_employee: boolean;
};

async function fetchPermissions(url: string): Promise<MyPermissions> {
  const res = await fetch(url, { cache: "no-store" });

  if (!res.ok) throw new Error("Could not load permissions");

  return res.json();
}

export function usePermissions() {
  const { data, isLoading } = useSWR<MyPermissions>(
    "/api/me/permissions",
    fetchPermissions,
    {
      refreshInterval: 60_000,
      revalidateOnFocus: true,
    },
  );

  const access = useMemo<ClientAccess>(
    () => ({
      isAdmin: data?.is_admin ?? false,
      permissions: new Set(data?.permissions ?? []),
    }),
    [data],
  );

  const can = useCallback(
    (permission: PermissionCode) =>
      access.isAdmin || access.permissions.has(permission),
    [access],
  );

  const canOpen = useCallback(
    (pathname: string, slug: string) => canOpenPath(pathname, slug, access),
    [access],
  );

  return {
    ready: !isLoading && data !== undefined,
    isAdmin: access.isAdmin,
    /** Their login is linked to an employee record. */
    isEmployee: data?.is_employee ?? false,
    can,
    canOpen,
  };
}
