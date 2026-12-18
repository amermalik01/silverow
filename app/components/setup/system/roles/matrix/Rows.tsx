// app/components/setup/system/roles/matrix/Rows.tsx
"use client";

import { Icon } from "@iconify/react";

import type { PermissionAction } from "@/types/rbac";

import { ACTION_META } from "./constants";
import Tick from "./Tick";
import { tickState, type TreeNode } from "./tree";

export type RowContext = {
  columns: PermissionAction[];
  selected: Set<string>;
  onToggle: (ids: string[]) => void;
  readOnly: boolean;
  /** Column names, for the tick labels read out by screen readers. */
  meta?: typeof ACTION_META;
};

type CellsProps = RowContext & {
  idsFor: (action: PermissionAction) => string[];
  everythingIds: string[];
  label: string;
};

function Cells({
  columns,
  selected,
  onToggle,
  readOnly,
  meta = ACTION_META,
  idsFor,
  everythingIds,
  label,
}: CellsProps) {
  return (
    <>
      <td className="px-1 py-2 text-center">
        <div className="flex justify-center">
          <Tick
            state={tickState(everythingIds, selected)}
            onChange={() => onToggle(everythingIds)}
            label={`Everything – ${label}`}
            disabled={readOnly}
          />
        </div>
      </td>
      {columns.map((action) => {
        const ids = idsFor(action);

        return (
          <td key={action} className="px-1 py-2 text-center">
            {ids.length ? (
              <div className="flex justify-center">
                <Tick
                  state={tickState(ids, selected)}
                  onChange={() => onToggle(ids)}
                  label={`${meta[action].label} – ${label}`}
                  disabled={readOnly}
                />
              </div>
            ) : (
              <span className="select-none text-slate-200 dark:text-slate-700">
                –
              </span>
            )}
          </td>
        );
      })}
    </>
  );
}

export function HeadingRow({
  ctx,
  node,
  title,
  icon,
}: {
  ctx: RowContext;
  node: TreeNode;
  title: string;
  icon: string;
}) {
  return (
    <tr className="border-b border-slate-100 dark:border-slate-800">
      <td className="py-2.5 pl-4 pr-2">
        <span className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600">
            <Icon icon={icon} width={15} />
          </span>
          {title}
        </span>
      </td>
      <Cells
        {...ctx}
        idsFor={(a) => node.actionIds[a]}
        everythingIds={node.allIds}
        label={node.label}
      />
    </tr>
  );
}

export function GroupRow({
  ctx,
  node,
  indent,
}: {
  ctx: RowContext;
  node: TreeNode;
  indent: number;
}) {
  return (
    <tr className="bg-slate-50/80 dark:bg-slate-800/40">
      <td className="py-2 pr-2" style={{ paddingLeft: 16 + indent * 20 }}>
        <span className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-wide text-slate-500">
          <Icon
            icon="solar:folder-with-files-linear"
            width={15}
            className="text-emerald-600"
          />
          {node.label}
        </span>
      </td>
      <Cells
        {...ctx}
        idsFor={(a) => node.actionIds[a]}
        everythingIds={node.allIds}
        label={node.label}
      />
    </tr>
  );
}

export function LeafRow({
  ctx,
  node,
  label,
  indent,
}: {
  ctx: RowContext;
  node: TreeNode;
  label: string;
  indent: number;
}) {
  return (
    <tr className="border-b border-slate-100 transition-colors last:border-0 hover:bg-emerald-50/40 dark:border-slate-800 dark:hover:bg-emerald-950/20">
      <td className="py-2 pr-2" style={{ paddingLeft: 16 + indent * 20 }}>
        <span
          className="block truncate text-[13px] text-slate-700 dark:text-slate-300"
          title={label}
        >
          {label}
        </span>
      </td>
      <Cells
        {...ctx}
        idsFor={(a) => (node.own[a] ? [node.own[a].id] : [])}
        everythingIds={node.ownIds}
        label={label}
      />
    </tr>
  );
}
