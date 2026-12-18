// app/components/setup/system/roles/matrix/MatrixTable.tsx
"use client";

import { Fragment } from "react";
import { Icon } from "@iconify/react";

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { PermissionAction } from "@/types/rbac";

import { buildRows, type RowFilter } from "./buildRows";
import { ACTION_META } from "./constants";
import { HeadingRow, type RowContext } from "./Rows";
import type { TreeNode } from "./tree";

export type MatrixSection = {
  node: TreeNode;
  title: string;
  icon: string;
};

type Props = {
  columns: PermissionAction[];
  firstColumnTitle: string;
  sections: MatrixSection[];
  outer: MatrixSection | null;
  filter: RowFilter;
  selected: Set<string>;
  onToggle: (ids: string[]) => void;
  readOnly: boolean;
  /** Column titles; defaults to the usual View / Add / Edit… */
  meta?: typeof ACTION_META;
};

export default function MatrixTable({
  columns,
  firstColumnTitle,
  sections,
  outer,
  filter,
  selected,
  onToggle,
  readOnly,
  meta = ACTION_META,
}: Props) {
  const ctx: RowContext = { columns, selected, onToggle, readOnly, meta };
  const built = sections.map((s) => ({
    section: s,
    rows: buildRows(s.node, ctx, filter),
  }));
  const hasRows = built.some((b) => b.rows.length > 0);

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] table-fixed border-collapse text-left">
        <colgroup>
          <col />
          <col className="w-[84px]" />
          {columns.map((a) => (
            <col
              key={a}
              className={columns.length > 2 ? "w-[64px]" : "w-[96px]"}
            />
          ))}
        </colgroup>
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50/60 dark:border-slate-800 dark:bg-slate-950/30">
            <th className="py-3 pl-4 text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
              {firstColumnTitle}
            </th>
            <th className="px-1 py-3 text-center text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
              Everything
            </th>
            {columns.map((action) => (
              <th key={action} className="px-1 py-2.5 text-center">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="inline-flex cursor-help flex-col items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-slate-600 hover:text-emerald-700 dark:text-slate-300 dark:hover:text-emerald-400">
                      <Icon icon={meta[action].icon} width={18} />
                      {meta[action].label}
                    </span>
                  </TooltipTrigger>
                  <TooltipContent>{meta[action].hint}</TooltipContent>
                </Tooltip>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {outer && hasRows && (
            <HeadingRow
              ctx={ctx}
              node={outer.node}
              title={outer.title}
              icon={outer.icon}
            />
          )}
          {built.map(({ section, rows }) =>
            rows.length ? (
              <Fragment key={section.node.name}>
                <HeadingRow
                  ctx={ctx}
                  node={section.node}
                  title={section.title}
                  icon={section.icon}
                />
                {rows}
              </Fragment>
            ) : null,
          )}
        </tbody>
      </table>

      {!hasRows && (
        <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
          <Icon
            icon="solar:magnifer-zoom-out-linear"
            width={32}
            className="text-slate-300"
          />
          <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
            {filter.onlyTicked && !filter.query
              ? "Nothing ticked here yet"
              : "Nothing matches"}
          </p>
          <p className="text-xs text-slate-400">
            {filter.onlyTicked
              ? 'Untick "Show only ticked" to see everything.'
              : "Try another word."}
          </p>
        </div>
      )}
    </div>
  );
}
