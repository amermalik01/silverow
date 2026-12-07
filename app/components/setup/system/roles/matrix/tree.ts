// app/components/setup/system/roles/matrix/tree.ts

import {
  PERMISSION_ACTIONS,
  type PermissionAction,
  type RbacCatalog,
  type RbacPermission,
} from "@/types/rbac";

export type TreeNode = {
  name: string;
  label: string;
  own: Partial<Record<PermissionAction, RbacPermission>>;
  ownIds: string[];
  allIds: string[];
  actionIds: Record<PermissionAction, string[]>;
  children: TreeNode[];
};

export type TickState = boolean | "indeterminate";

type CatalogModule = RbacCatalog["modules"][number];

export function buildTree(catalog: RbacCatalog): TreeNode[] {
  const names = new Set(catalog.modules.map((m) => m.name));
  const permsByModule = new Map<string, RbacPermission[]>();
  const kids = new Map<string | null, CatalogModule[]>();

  catalog.permissions.forEach((p) => {
    permsByModule.set(p.module, [...(permsByModule.get(p.module) ?? []), p]);
  });

  catalog.modules.forEach((m) => {
    const parent =
      m.parent_module && names.has(m.parent_module) ? m.parent_module : null;
    kids.set(parent, [...(kids.get(parent) ?? []), m]);
  });

  const make = (m: CatalogModule, depth: number): TreeNode | null => {
    if (depth > 6) return null;

    const children = (kids.get(m.name) ?? [])
      .map((c) => make(c, depth + 1))
      .filter((c): c is TreeNode => c !== null);
    const ownPerms = permsByModule.get(m.name) ?? [];

    if (!ownPerms.length && !children.length) return null;

    const own: TreeNode["own"] = {};
    const actionIds = Object.fromEntries(
      PERMISSION_ACTIONS.map((a) => [a, [] as string[]]),
    ) as Record<PermissionAction, string[]>;

    ownPerms.forEach((p) => {
      own[p.action] = p;
      actionIds[p.action].push(p.id);
    });

    children.forEach((c) => {
      PERMISSION_ACTIONS.forEach((a) => actionIds[a].push(...c.actionIds[a]));
    });

    const ownIds = ownPerms.map((p) => p.id);

    return {
      name: m.name,
      label: m.display_name,
      own,
      ownIds,
      allIds: [...ownIds, ...children.flatMap((c) => c.allIds)],
      actionIds,
      children,
    };
  };

  return (kids.get(null) ?? [])
    .map((m) => make(m, 0))
    .filter((n): n is TreeNode => n !== null);
}

export function tickState(ids: string[], selected: Set<string>): TickState {
  if (!ids.length) return false;

  const count = ids.filter((id) => selected.has(id)).length;

  if (count === 0) return false;

  return count === ids.length ? true : "indeterminate";
}

export function countSelected(ids: string[], selected: Set<string>): number {
  return ids.filter((id) => selected.has(id)).length;
}

export function getSubGroups(root: TreeNode | undefined): TreeNode[] {
  if (!root || root.children.length < 2) return [];

  return root.children.every((c) => c.children.length) ? root.children : [];
}
