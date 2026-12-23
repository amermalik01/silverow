// app/components/migration/MigrationResult.tsx
// Outcome of an import run.

"use client";

import { Icon } from "@iconify/react";

import type { MigrationExecuteResponse } from "@/lib/migration/migration.types";

export default function MigrationResult({ result }: { result: MigrationExecuteResponse }) {
  const ok = result.success > 0;
  return (
    <div className={`rounded-md p-3 text-sm ${ok ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-700"}`}>
      <p className="flex items-center gap-2 font-semibold">
        <Icon icon={ok ? "tabler:circle-check" : "tabler:alert-circle"} className="text-lg" />
        {ok
          ? `${result.success} line${result.success === 1 ? "" : "s"} imported${result.failed ? `, ${result.failed} row${result.failed === 1 ? "" : "s"} left out` : ""}.`
          : "Nothing was imported. Correct the rows below and upload the file again."}
      </p>
      {result.rows
        ?.filter((r) => !r.success)
        .slice(0, 20)
        .map((r) => (
          <p key={r.row} className="mt-1 text-xs">
            Row {r.row}: {r.errors?.join(" ")}
          </p>
        ))}
    </div>
  );
}
