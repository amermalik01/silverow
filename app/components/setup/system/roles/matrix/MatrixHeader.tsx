// app/components/setup/system/roles/matrix/MatrixHeader.tsx
"use client";

import { Icon } from "@iconify/react";

import { Button } from "@/components/ui/button";
import type { RbacRole } from "@/types/rbac";

type Props = {
  role: RbacRole;
  canCopy: boolean;
  canEdit: boolean;
  canDelete: boolean;
  dirty: boolean;
  saving: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onCopy: () => void;
  onSave: () => void;
};

export default function MatrixHeader({
  role,
  canCopy,
  canEdit,
  canDelete,
  dirty,
  saving,
  onEdit,
  onDelete,
  onCopy,
  onSave,
}: Props) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-4">
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <h2 className="truncate text-lg font-semibold text-slate-900 dark:text-white">
            {role.name}
          </h2>
          {canEdit && (
            <button
              type="button"
              onClick={onEdit}
              className="rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
              aria-label="Rename role"
            >
              <Icon icon="solar:pen-2-linear" width={16} />
            </button>
          )}
          {canDelete && !role.is_system && (
            <button
              type="button"
              onClick={onDelete}
              className="rounded-md p-1 text-slate-400 transition hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
              aria-label="Delete role"
            >
              <Icon icon="solar:trash-bin-minimalistic-linear" width={16} />
            </button>
          )}
        </div>
        <p className="mt-0.5 text-[13px] text-slate-500 dark:text-slate-400">
          {canEdit
            ? "Step 1: pick an area below. Step 2: tick what this role can do. Step 3: press Save."
            : "You can only look. Ask your administrator if you need to change roles."}
        </p>
      </div>

      {canEdit && (
        <div className="flex items-center gap-2">
          {canCopy && (
            <Button variant="post" size="sm" onClick={onCopy}>
              <Icon icon="solar:copy-linear" width={15} className="mr-1.5" />
              Copy from a role
            </Button>
          )}
          <Button
            variant="save"
            size="sm"
            disabled={!dirty || saving}
            onClick={onSave}
          >
            <Icon icon="solar:diskette-linear" width={15} className="mr-1.5" />
            {saving ? "Saving..." : "Save"}
          </Button>
        </div>
      )}
    </div>
  );
}
