// app/components/setup/system/roles/matrix/usePermissionSelection.ts
"use client";

import { useCallback, useMemo, useState } from "react";

import type { RbacCatalog, RbacPermission } from "@/types/rbac";

import { tickState } from "./tree";

export function usePermissionSelection(
  catalog: RbacCatalog,
  initial: string[],
) {
  const [selected, setSelected] = useState<Set<string>>(() => new Set(initial));

  const byId = useMemo(
    () => new Map(catalog.permissions.map((p) => [p.id, p])),
    [catalog],
  );

  const byModule = useMemo(() => {
    const map = new Map<string, RbacPermission[]>();
    catalog.permissions.forEach((p) =>
      map.set(p.module, [...(map.get(p.module) ?? []), p]),
    );
    return map;
  }, [catalog]);

  const dirty = useMemo(() => {
    if (selected.size !== initial.length) return true;
    return initial.some((id) => !selected.has(id));
  }, [selected, initial]);

  const apply = useCallback(
    (add: string[], remove: string[]) => {
      setSelected((prev) => {
        const next = new Set(prev);

        remove.forEach((id) => {
          next.delete(id);
          const perm = byId.get(id);
          if (perm?.action === "view") {
            byModule.get(perm.module)?.forEach((p) => next.delete(p.id));
          }
        });

        add.forEach((id) => {
          next.add(id);
          const perm = byId.get(id);
          if (perm && perm.action !== "view") {
            const view = byModule
              .get(perm.module)
              ?.find((p) => p.action === "view");
            if (view) next.add(view.id);
          }
        });

        return next;
      });
    },
    [byId, byModule],
  );

  const toggle = useCallback(
    (ids: string[]) => {
      if (tickState(ids, selected) === true) apply([], ids);
      else apply(ids, []);
    },
    [apply, selected],
  );

  const replace = useCallback((ids: string[]) => setSelected(new Set(ids)), []);

  const reset = useCallback(() => setSelected(new Set(initial)), [initial]);

  return { selected, dirty, toggle, replace, reset };
}
