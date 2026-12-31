// app/components/layout/sidebar/useAllowedMenu.ts
"use client";

import { useMemo } from "react";

import { usePermissions } from "@/lib/hooks/usePermissions";

import { getCompanySidebarItems, type MenuItem } from "./company_sidebaritems";
import { filterMenu } from "./filterMenu";

export function useAllowedMenu(slug: string | null | undefined): MenuItem[] {
  const { canOpen, isEmployee } = usePermissions();

  return useMemo(
    () =>
      slug
        ? filterMenu(getCompanySidebarItems(slug), { allowed: (url) => canOpen(url, slug), isEmployee })
        : [],
    [slug, canOpen, isEmployee],
  );
}
