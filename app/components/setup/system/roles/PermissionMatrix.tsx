// app/components/setup/system/roles/PermissionMatrix.tsx
"use client";

import { useEffect, useMemo, useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "sonner";

import { TooltipProvider } from "@/components/ui/tooltip";
import { usePermissions } from "@/lib/hooks/usePermissions";
import { PERMISSION_ACTIONS, type RbacCatalog, type RbacRole } from "@/types/rbac";

import { isNodeVisible } from "./matrix/buildRows";
import {
  DATA_MIGRATION_ACTIONS,
  DATA_MIGRATION_META,
  DATA_MIGRATION_MODULE,
  MODULE_ICONS,
  REPORT_ACTIONS,
  REPORTS_MODULE,
} from "./matrix/constants";
import CopyRoleDialog from "./matrix/CopyRoleDialog";
import FullAccessBar from "./matrix/FullAccessBar";
import MatrixHeader from "./matrix/MatrixHeader";
import MatrixTable, { type MatrixSection } from "./matrix/MatrixTable";
import MatrixToolbar from "./matrix/MatrixToolbar";
import ModuleTabs from "./matrix/ModuleTabs";
import { buildTree, getSubGroups } from "./matrix/tree";
import UnsavedBar from "./matrix/UnsavedBar";
import { usePermissionSelection } from "./matrix/usePermissionSelection";

type Props = {
  role: RbacRole;
  roles: RbacRole[];
  catalog: RbacCatalog;
  selectedPermissions: string[];
  onSaved: (permissionIds: string[]) => void;
  onDirtyChange: (dirty: boolean) => void;
  onEdit: () => void;
  onDelete: () => void;
};

export default function PermissionMatrix({
  role,
  roles,
  catalog,
  selectedPermissions,
  onSaved,
  onDirtyChange,
  onEdit,
  onDelete,
}: Props) {
  const { can } = usePermissions();
  const canEdit = can("hr_roles.edit");
  const tree = useMemo(() => buildTree(catalog), [catalog]);
  const allIds = useMemo(() => catalog.permissions.map((p) => p.id), [catalog]);
  const { selected, dirty, toggle, replace, reset } = usePermissionSelection(
    catalog,
    selectedPermissions,
  );

  const [activeModule, setActiveModule] = useState(tree[0]?.name ?? "");
  const [activeSub, setActiveSub] = useState("");
  const [query, setQuery] = useState("");
  const [onlyTicked, setOnlyTicked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copyOpen, setCopyOpen] = useState(false);

  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);

  const save = async () => {
    try {
      setSaving(true);

      const ids = Array.from(selected);
      const res = await fetch(`/api/setup/roles/${role.id}/permissions`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ permission_ids: ids }),
      });
      const json: { error?: string } = await res.json();

      if (!res.ok) throw new Error(json.error ?? "Could not save");

      toast.success(`Saved. ${role.name} can now do what you ticked.`);
      onSaved(ids);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save");
    } finally {
      setSaving(false);
    }
  };

  const filter = { query: query.trim().toLowerCase(), onlyTicked };
  const searching = filter.query.length > 0;

  const activeRoot = tree.find((n) => n.name === activeModule) ?? tree[0];
  const subGroups = searching ? [] : getSubGroups(activeRoot);
  const activeSubNode = subGroups.find((g) => g.name === activeSub) ?? subGroups[0];
  const isReports = !searching && activeRoot?.name === REPORTS_MODULE;
  const isDataMigration = !searching && activeRoot?.name === DATA_MIGRATION_MODULE;
  const iconOf = (name: string) =>
    MODULE_ICONS[name] ?? MODULE_ICONS[activeRoot?.name ?? ""] ?? "solar:folder-linear";

  let sections: MatrixSection[] = [];
  let outer: MatrixSection | null = null;

  if (searching) {
    sections = tree
      .filter((n) => isNodeVisible(n, filter, selected, false))
      .map((n) => ({ node: n, title: n.label, icon: iconOf(n.name) }));
  } else if (activeRoot && activeSubNode) {
    outer = {
      node: activeRoot,
      title: `Everything in ${activeRoot.label} (all groups)`,
      icon: iconOf(activeRoot.name),
    };
    sections = [
      { node: activeSubNode, title: `Everything in ${activeSubNode.label}`, icon: "solar:folder-with-files-linear" },
    ];
  } else if (activeRoot) {
    sections = [
      { node: activeRoot, title: `Everything in ${activeRoot.label}`, icon: iconOf(activeRoot.name) },
    ];
  }

  const otherRoles = roles.filter((r) => r.id !== role.id);

  return (
    <TooltipProvider delayDuration={150}>
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <MatrixHeader
          role={role}
          canCopy={otherRoles.length > 0}
          canEdit={canEdit}
          canDelete={can("hr_roles.delete")}
          dirty={dirty}
          saving={saving}
          onEdit={onEdit}
          onDelete={onDelete}
          onCopy={() => setCopyOpen(true)}
          onSave={save}
        />

        <FullAccessBar allIds={allIds} selected={selected} onToggle={toggle} readOnly={!canEdit} />

        <ModuleTabs
          tree={tree}
          activeName={searching ? null : activeRoot?.name ?? null}
          subGroups={subGroups}
          activeSubName={activeSubNode?.name ?? null}
          selected={selected}
          onSelect={(name) => {
            setActiveModule(name);
            setActiveSub("");
            setQuery("");
          }}
          onSelectSub={setActiveSub}
        />

        <MatrixToolbar
          query={query}
          onlyTicked={onlyTicked}
          onQueryChange={setQuery}
          onOnlyTickedChange={setOnlyTicked}
        />

        <MatrixTable
          columns={isReports ? REPORT_ACTIONS : isDataMigration ? DATA_MIGRATION_ACTIONS : [...PERMISSION_ACTIONS]}
          meta={isDataMigration ? DATA_MIGRATION_META : undefined}
          firstColumnTitle={searching ? "Search results" : isReports ? "Report" : "Screen"}
          sections={sections}
          outer={outer}
          filter={filter}
          selected={selected}
          onToggle={toggle}
          readOnly={!canEdit}
        />

        <div className="flex items-center gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3 text-[13px] text-slate-600 dark:border-slate-800 dark:bg-slate-950/30 dark:text-slate-300">
          <Icon icon="solar:lightbulb-minimalistic-linear" width={18} className="shrink-0 text-emerald-600" />
          Ticking any box also ticks View, because people must open a screen before using it. Hover a
          column title to see what it means.
        </div>

        {dirty && (
          <UnsavedBar roleName={role.name} saving={saving} onUndo={reset} onSave={save} />
        )}
      </div>

      <CopyRoleDialog
        open={copyOpen}
        targetName={role.name}
        roles={otherRoles}
        onClose={() => setCopyOpen(false)}
        onCopied={(ids, source) => {
          replace(ids);
          setCopyOpen(false);
          toast.info(`Copied ticks from ${source.name}. Press Save to keep them.`);
        }}
      />
    </TooltipProvider>
  );
}
