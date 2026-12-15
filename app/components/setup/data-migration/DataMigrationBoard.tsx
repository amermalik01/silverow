// app/components/setup/data-migration/DataMigrationBoard.tsx
// Settings → Data Migration: every import, in tabs by what it is about.
// Each import stands on its own – pick any tab, any tile, in any order.
// Each tile opens the shared Excel import dialog with its own template.

"use client";

import { useState, type ReactNode } from "react";
import { Icon } from "@iconify/react";

import ExcelImportDialog from "@/app/components/shared/import/ExcelImportDialog";
import { MIGRATION_CATEGORIES, MIGRATION_GROUPS } from "@/lib/data-migration/catalog";
import { usePermissions } from "@/lib/hooks/usePermissions";
import { cn } from "@/lib/utils";
import type { ImportLists, ImportRunner, ImportStreamMessage, MigrationCategory, MigrationGroup, MigrationTarget } from "@/types/import";

type Open = { group: MigrationGroup; target: MigrationTarget };
type VisibleCategory = MigrationCategory & { visibleGroups: MigrationGroup[]; count: number };

/** A titled group of tiles, or a run of one-import groups shown side by side. */
type Block =
  | { kind: "group"; group: MigrationGroup }
  | { kind: "singles"; groups: MigrationGroup[] };

/**
 * Sends the whole file to the group's import API, which saves it in one transaction,
 * and follows the progress it streams back. Cancelling drops the connection, which rolls it all back.
 */
function apiRunner(url: string, target: string): ImportRunner {
  return async (rows, { progress, saving, signal }) => {
    // Only filled-in cells are sent, to keep big files small.
    const compact = rows.map((r) => ({
      sheet: r.sheet,
      rowNumber: r.rowNumber,
      values: Object.fromEntries(Object.entries(r.values).filter(([, v]) => v !== "")),
    }));

    let finishing = false;
    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target, rows: compact }),
        signal,
      });
    } catch {
      if (signal.aborted) return { status: "cancelled" };
      throw new Error("We couldn't reach the server, so nothing was saved. Check your connection and try again.");
    }

    if (!res.ok || !res.body) {
      const body: unknown = await res.json().catch(() => null);
      if (res.status === 401) throw new Error("You've been signed out, so nothing was saved. Sign in again and import the file.");
      if (res.status === 403) throw new Error("You don't have permission to import these, so nothing was saved. Ask your administrator.");
      throw new Error(isError(body) ? body.error : "Something went wrong, so nothing was saved. Please try again.");
    }

    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "";
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += value;
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          const message = JSON.parse(line) as ImportStreamMessage;
          if (message.type === "progress") progress(message.done);
          else if (message.type === "saving") {
            finishing = true;
            saving();
          } else if (message.type === "result") return message.result;
          else throw new ServerSaid(message.message);
        }
      }
    } catch (error) {
      if (error instanceof ServerSaid) throw error;
      if (signal.aborted && !finishing) return { status: "cancelled" };
      // Anything else means the connection broke part way: explained below.
    }

    if (finishing) {
      throw new Error(
        "The connection dropped just as the import was finishing, so we can't tell whether it was saved. Check the list before importing again – importing the same file again won't create duplicates.",
      );
    }
    throw new Error("The connection dropped, so nothing was saved. Check your connection and import the file again.");
  };
}

/** A message the server sent about why the import stopped. */
class ServerSaid extends Error {}

/** Setup values for a template's dropdowns, from the group's import API (GET). Empty when it offers none. */
async function fetchLists(url: string): Promise<ImportLists> {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) return {};
  const body: unknown = await res.json().catch(() => null);
  return body && typeof body === "object" && "lists" in body && body.lists && typeof body.lists === "object" ? (body.lists as ImportLists) : {};
}

const notReady =
  (title: string): ImportRunner =>
  async () => {
    throw new Error(`Importing ${title} isn't switched on yet, so nothing was saved. Your file is fine – keep it for when it is.`);
  };

function isError(value: unknown): value is { error: string } {
  return !!value && typeof value === "object" && "error" in value && typeof value.error === "string";
}

const GROUPS = new Map(MIGRATION_GROUPS.map((g) => [g.key, g]));

const targetsOf = (group: MigrationGroup) => group.sections.flatMap((s) => s.targets);

function toBlocks(groups: MigrationGroup[]): Block[] {
  const blocks: Block[] = [];
  groups.forEach((group) => {
    const last = blocks[blocks.length - 1];
    if (targetsOf(group).length > 1) blocks.push({ kind: "group", group });
    else if (last?.kind === "singles") last.groups.push(group);
    else blocks.push({ kind: "singles", groups: [group] });
  });
  return blocks;
}

export default function DataMigrationBoard() {
  const { ready, can } = usePermissions();
  const [tabKey, setTabKey] = useState(MIGRATION_CATEGORIES[0].key);
  const [open, setOpen] = useState<Open | null>(null);

  const categories: VisibleCategory[] = MIGRATION_CATEGORIES.map((category) => {
    const visibleGroups = category.groups
      .map((k) => GROUPS.get(k))
      .filter((g): g is MigrationGroup => !!g && can(`${g.permissionModule}.view`));
    const count = visibleGroups.reduce((n, g) => n + targetsOf(g).length, 0);
    return { ...category, visibleGroups, count };
  }).filter((c) => c.visibleGroups.length > 0);

  const category = categories.find((c) => c.key === tabKey) ?? categories[0];

  if (!ready) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white py-20 text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
        <Icon icon="svg-spinners:ring-resize" className="text-xl text-emerald-600" />
        Loading…
      </div>
    );
  }

  if (!category) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white py-20 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
        <Icon icon="solar:lock-keyhole-minimalistic-linear" className="mx-auto mb-2 text-4xl text-slate-300" />
        You don&apos;t have access to any imports yet. Ask your administrator.
      </div>
    );
  }

  const tile = (group: MigrationGroup, target: MigrationTarget, showGroupIcon: boolean) => (
    <ImportTile
      key={target.key}
      target={target}
      icon={showGroupIcon ? group.icon : undefined}
      canImport={can(`${group.permissionModule}.create`)}
      ready={!!group.importUrl && !target.comingSoon}
      onOpen={() => setOpen({ group, target })}
    />
  );

  return (
    <div className="space-y-4">
      <HowItWorks />

      <CategoryTabs categories={categories} activeKey={category.key} onSelect={setTabKey} />

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-4 border-b border-slate-100 bg-linear-to-r from-emerald-50/80 via-white to-white px-6 py-5 dark:border-slate-800 dark:from-emerald-950/30 dark:via-slate-900 dark:to-slate-900">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-md shadow-emerald-600/20">
            <Icon icon={category.icon} className="text-2xl" />
          </span>
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">{category.title}</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">{category.description}</p>
          </div>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {toBlocks(category.visibleGroups).map((block) =>
            block.kind === "group" ? (
              <div key={block.group.key} className="px-6 py-5">
                <GroupHeading group={block.group} />
                <TileGrid>{targetsOf(block.group).map((t) => tile(block.group, t, false))}</TileGrid>
              </div>
            ) : (
              <div key={block.groups.map((g) => g.key).join("-")} className="px-6 py-5">
                <TileGrid>{block.groups.flatMap((g) => targetsOf(g).map((t) => tile(g, t, true)))}</TileGrid>
              </div>
            ),
          )}
        </div>
      </section>

      {open && (
        <ExcelImportDialog
          open
          onClose={() => setOpen(null)}
          title={`Import ${open.group.title} – ${open.target.label}`}
          subtitle={open.target.description}
          template={open.target.template}
          canImport={can(`${open.group.permissionModule}.create`)}
          loadLists={open.group.importUrl ? () => fetchLists(open.group.importUrl as string) : undefined}
          onImport={open.group.importUrl && !open.target.comingSoon ? apiRunner(open.group.importUrl, open.target.key) : notReady(open.group.title)}
        />
      )}
    </div>
  );
}

/* ----------------------------------------------------------------------- pieces */

function HowItWorks() {
  const steps = [
    { icon: "solar:download-minimalistic-bold", title: "Download the template", text: "Click Import, then Download Template in the window." },
    { icon: "solar:pen-new-square-bold", title: "Fill it in", text: "One row per record. Sheet 2 explains every column." },
    { icon: "solar:upload-minimalistic-bold", title: "Import it", text: "Drop the file in. Every row is checked first." },
  ];
  return (
    <div className="grid grid-cols-1 gap-px overflow-hidden rounded-2xl border border-emerald-100 bg-emerald-100 sm:grid-cols-3 dark:border-emerald-900/40 dark:bg-emerald-900/40">
      {steps.map((s, i) => (
        <div key={s.title} className="flex items-center gap-3 bg-linear-to-br from-emerald-50 to-white px-4 py-3.5 dark:from-emerald-950/40 dark:to-slate-900">
          <span className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-emerald-600 shadow-sm ring-1 ring-emerald-100 dark:bg-slate-900 dark:text-emerald-400 dark:ring-emerald-900/50">
            <Icon icon={s.icon} className="text-xl" />
            <span style={{ top: -6, right: -6 }} className="absolute flex h-5 w-5 items-center justify-center rounded-full bg-emerald-600 text-[10px] font-bold text-white">
              {i + 1}
            </span>
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">{s.title}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">{s.text}</p>
          </div>
        </div>
      ))}
    </div>
  );
}

function CategoryTabs({
  categories,
  activeKey,
  onSelect,
}: {
  categories: VisibleCategory[];
  activeKey: string;
  onSelect: (key: string) => void;
}) {
  return (
    <nav aria-label="What to import" className="overflow-x-auto rounded-2xl border border-slate-200 bg-white p-2 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div role="tablist" className="flex min-w-max gap-1.5 lg:min-w-0">
        {categories.map((c) => {
          const active = c.key === activeKey;
          return (
            <button
              key={c.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onSelect(c.key)}
              className={cn(
                "flex flex-1 items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors",
                active
                  ? "border-emerald-200 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/40"
                  : "border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/60",
              )}
            >
              <span
                className={cn(
                  "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
                  active ? "bg-emerald-600 text-white" : "bg-slate-100 text-slate-500 dark:bg-slate-800",
                )}
              >
                <Icon icon={c.icon} className="text-lg" />
              </span>
              <span className="min-w-0">
                <span className={cn("block truncate text-sm font-semibold", active ? "text-emerald-800 dark:text-emerald-300" : "text-slate-700 dark:text-slate-200")}>
                  {c.title}
                </span>
                <span className="block text-[11px] text-slate-400">
                  {c.count} {c.count === 1 ? "import" : "imports"}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

function GroupHeading({ group }: { group: MigrationGroup }) {
  return (
    <div className="mb-4 flex items-start gap-3">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400">
        <Icon icon={group.icon} className="text-lg" />
      </span>
      <div>
        <h3 className="text-[15px] font-bold text-slate-900 dark:text-white">{group.title}</h3>
        {group.tip && (
          <p className="mt-0.5 inline-flex items-center gap-1 text-xs text-slate-500">
            <Icon icon="solar:info-circle-linear" className="shrink-0 text-sm text-emerald-600" />
            {group.tip}
          </p>
        )}
      </div>
    </div>
  );
}

function TileGrid({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">{children}</div>;
}

function ImportTile({
  target,
  icon,
  canImport,
  ready,
  onOpen,
}: {
  target: MigrationTarget;
  /** Shown when the tile stands alone without a group heading. */
  icon?: string;
  canImport: boolean;
  /** False while saving for this import isn't built yet. */
  ready: boolean;
  onOpen: () => void;
}) {
  return (
    <div className="group flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 transition-all hover:-translate-y-0.5 hover:border-emerald-300 hover:shadow-lg hover:shadow-emerald-900/5 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-emerald-800">
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 text-left">
        {icon && (
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400">
            <Icon icon={icon} className="text-lg" />
          </span>
        )}
        <span className="min-w-0">
          <span className="flex items-center gap-2 text-sm font-semibold text-slate-800 group-hover:text-emerald-700 dark:text-slate-100 dark:group-hover:text-emerald-400">
            {target.label}
            {!ready && (
              <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700 ring-1 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-400 dark:ring-amber-900">
                Coming soon
              </span>
            )}
          </span>
          <span className="mt-0.5 block text-xs leading-relaxed text-slate-500">{target.description}</span>
        </span>
      </button>

      {canImport && (
        <button
          type="button"
          onClick={onOpen}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm shadow-emerald-600/20 hover:bg-emerald-700"
        >
          <Icon icon="solar:upload-minimalistic-linear" className="text-sm" />
          Import
        </button>
      )}
    </div>
  );
}
