// app/components/setup/system/roles/matrix/buildRows.tsx

import type { ReactNode } from "react";

import { GroupRow, LeafRow, type RowContext } from "./Rows";
import type { TreeNode } from "./tree";
import { OWN_ROW_LABELS } from "./constants";

export type RowFilter = {
  query: string;
  onlyTicked: boolean;
};

export function isNodeVisible(
  node: TreeNode,
  filter: RowFilter,
  selected: Set<string>,
  parentMatched: boolean,
): boolean {
  if (filter.onlyTicked && !node.allIds.some((id) => selected.has(id)))
    return false;
  if (!filter.query || parentMatched) return true;
  if (node.label.toLowerCase().includes(filter.query)) return true;
  return node.children.some((c) => isNodeVisible(c, filter, selected, false));
}

export function buildRows(
  node: TreeNode,
  ctx: RowContext,
  filter: RowFilter,
  indent = 0,
  parentMatched = false,
): ReactNode[] {
  const searching = filter.query.length > 0;
  const matched =
    parentMatched ||
    (searching && node.label.toLowerCase().includes(filter.query));
  const rows: ReactNode[] = [];

  if (
    node.ownIds.length &&
    (!filter.onlyTicked || node.ownIds.some((id) => ctx.selected.has(id))) &&
    (!searching || matched)
  ) {
    rows.push(
      <LeafRow
        key={`${node.name}-own`}
        ctx={ctx}
        node={node}
        label={node.children.length ? (OWN_ROW_LABELS[node.name] ?? `${node.label} (main area)`) : node.label}
        indent={indent}
      />,
    );
  }

  node.children.forEach((child) => {
    if (!isNodeVisible(child, filter, ctx.selected, matched)) return;

    if (!child.children.length) {
      rows.push(
        <LeafRow
          key={`${child.name}-leaf`}
          ctx={ctx}
          node={child}
          label={child.label}
          indent={indent}
        />,
      );
      return;
    }

    rows.push(
      <GroupRow
        key={`${child.name}-group`}
        ctx={ctx}
        node={child}
        indent={indent}
      />,
    );
    rows.push(...buildRows(child, ctx, filter, indent + 1, matched));
  });

  return rows;
}
