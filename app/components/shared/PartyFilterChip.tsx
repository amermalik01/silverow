// app/components/shared/PartyFilterChip.tsx
//
// Document lists (sales / purchase orders and invoices) can be opened from a
// party record with ?party=<id>&partyName=<name>. usePartyFilter() reads that,
// and <PartyFilterChip> shows it with a button to clear the filter.

"use client";

import { useCallback } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Icon } from "@iconify/react";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function usePartyFilter() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const raw = searchParams.get("party") || "";
  const partyId = UUID_PATTERN.test(raw) ? raw : null;
  const partyName = searchParams.get("partyName") || "";

  const clear = useCallback(() => {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("party");
    params.delete("partyName");
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, {
      scroll: false,
    });
  }, [pathname, router, searchParams]);

  return { partyId, partyName, clear };
}

export default function PartyFilterChip({
  partyName,
  label = "Party",
  onClear,
}: {
  partyName: string;
  label?: string;
  onClear: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 py-1 pl-3 pr-1 text-xs font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
        <Icon icon="tabler:filter" className="h-3.5 w-3.5" />
        <span>
          {label}:{" "}
          <strong className="font-semibold">
            {partyName || "Selected record"}
          </strong>
        </span>
        <button
          type="button"
          onClick={onClear}
          title="Clear filter"
          aria-label="Clear filter"
          className="rounded-full p-0.5 text-emerald-700 hover:bg-emerald-100 dark:text-emerald-300 dark:hover:bg-emerald-900/60"
        >
          <Icon icon="tabler:x" className="h-3.5 w-3.5" />
        </button>
      </span>
    </div>
  );
}
