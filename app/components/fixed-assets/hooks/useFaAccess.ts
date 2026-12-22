// app/components/fixed-assets/hooks/useFaAccess.ts
// What the signed-in user may do in Fixed Assets (Setup › Roles › Fixed Assets).
// Buttons are hidden or disabled to match; the APIs check the same permissions.

"use client";

import { usePermissions } from "@/lib/hooks/usePermissions";

export function useFaAccess() {
  const { ready, isAdmin, can } = usePermissions();
  return {
    ready,
    isAdmin,
    canView: can("fixed_asset.view"),
    canCreate: can("fixed_asset.create"),
    canEdit: can("fixed_asset.edit"),
    canDelete: can("fixed_asset.delete"),
    canPost: can("fixed_asset.post"),
  };
}
