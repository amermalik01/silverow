// app/components/setup/system/roles/matrix/UnsavedBar.tsx
"use client";

import { Button } from "@/components/ui/button";

type Props = {
  roleName: string;
  saving: boolean;
  onUndo: () => void;
  onSave: () => void;
};

export default function UnsavedBar({
  roleName,
  saving,
  onUndo,
  onSave,
}: Props) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-amber-200 bg-amber-50 px-5 py-3 dark:border-amber-900 dark:bg-amber-950/30">
      <span className="flex items-center gap-2 text-sm text-amber-900 dark:text-amber-200">
        <span className="h-2 w-2 animate-pulse rounded-full bg-amber-500" />
        You changed <b className="font-semibold">{roleName}</b>. Press Save to
        keep the changes.
      </span>
      <span className="flex items-center gap-2">
        <Button variant="post" size="sm" disabled={saving} onClick={onUndo}>
          Undo changes
        </Button>
        <Button variant="save" size="sm" disabled={saving} onClick={onSave}>
          {saving ? "Saving..." : "Save"}
        </Button>
      </span>
    </div>
  );
}
