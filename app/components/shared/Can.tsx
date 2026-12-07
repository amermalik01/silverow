// app/components/shared/Can.tsx
"use client";

import type { ReactNode } from "react";

import { usePermissions } from "@/lib/hooks/usePermissions";
import type { PermissionCode } from "@/types/rbac";

type Props = {
  permission: PermissionCode;
  children: ReactNode;
  fallback?: ReactNode;
};

export default function Can({ permission, children, fallback = null }: Props) {
  const { ready, can } = usePermissions();

  if (!ready || !can(permission)) return <>{fallback}</>;

  return <>{children}</>;
}
