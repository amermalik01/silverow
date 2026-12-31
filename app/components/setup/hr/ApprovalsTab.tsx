"use client";

import { useMemo, useState } from "react";
import { Icon } from "@iconify/react";
import { format, parseISO } from "date-fns";
import { toast } from "sonner";
import useSWR from "swr";

import { fetchData, sendJson } from "@/app/components/hr/leaves/leaveUi";
import Can from "@/app/components/shared/Can";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import {
  APPROVAL_CATEGORIES,
  APPROVAL_CATEGORY_LABELS,
  APPROVAL_DOCUMENTS,
  type ApprovalCategory,
  type ApprovalDocumentType,
  type ApprovalSetupPayload,
} from "@/types/approvals";

import ApproverPicker from "./ApproverPicker";

type DraftRule = {
  document_type: ApprovalDocumentType;
  approval_required: boolean;
  criteria_value: string;
  approver_employee_ids: string[];
};

function toDraft(payload: ApprovalSetupPayload): Record<ApprovalDocumentType, DraftRule> {
  return Object.fromEntries(
    payload.rules.map((r) => [
      r.document_type,
      {
        document_type: r.document_type,
        approval_required: r.approval_required,
        criteria_value: r.criteria_value === null ? "" : String(r.criteria_value),
        approver_employee_ids: r.approvers.map((a) => a.employee_id),
      },
    ]),
  ) as Record<ApprovalDocumentType, DraftRule>;
}

function serializeDraft(draft: Record<ApprovalDocumentType, DraftRule>): string {
  return JSON.stringify(
    APPROVAL_DOCUMENTS.map((doc) => {
      const r = draft[doc.type];
      return {
        t: doc.type,
        req: r?.approval_required ?? false,
        c: (r?.criteria_value ?? "").trim(),
        a: [...(r?.approver_employee_ids ?? [])].sort(),
      };
    }),
  );
}

const CATEGORY_ICON: Record<ApprovalCategory, string> = {
  hr: "tabler:users",
  sales: "tabler:chart-line",
  purchases: "tabler:shopping-bag",
};

export default function ApprovalsTab() {
  const { data, error, isLoading, mutate } = useSWR<ApprovalSetupPayload, Error>(
    "/api/setup/approvals",
    fetchData<ApprovalSetupPayload>,
  );

  const [editedDraft, setEditedDraft] = useState<Record<ApprovalDocumentType, DraftRule> | null>(null);
  const [category, setCategory] = useState<ApprovalCategory | "all">("all");
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);

  const savedDraft = useMemo(() => (data ? toDraft(data) : null), [data]);
  const draft = editedDraft ?? savedDraft;

  const savedSnapshot = useMemo(() => (savedDraft ? serializeDraft(savedDraft) : ""), [savedDraft]);
  const draftSnapshot = useMemo(() => (draft ? serializeDraft(draft) : ""), [draft]);
  const dirty = Boolean(draft && savedDraft && savedSnapshot !== draftSnapshot);

  const stats = useMemo(() => {
    if (!draft) return { active: 0, approvers: 0, missing: 0 };
    let active = 0;
    let missing = 0;
    const uniqueApprovers = new Set<string>();

    for (const doc of APPROVAL_DOCUMENTS) {
      const r = draft[doc.type];
      if (!r) continue;
      if (r.approval_required) {
        active += 1;
        if (r.approver_employee_ids.length === 0) missing += 1;
      }
      r.approver_employee_ids.forEach((id) => uniqueApprovers.add(id));
    }

    return { active, approvers: uniqueApprovers.size, missing };
  }, [draft]);

  const visibleDocs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return APPROVAL_DOCUMENTS.filter((doc) => {
      if (category !== "all" && doc.category !== category) return false;
      if (!q) return true;
      return (
        doc.label.toLowerCase().includes(q) ||
        doc.description.toLowerCase().includes(q) ||
        APPROVAL_CATEGORY_LABELS[doc.category].toLowerCase().includes(q)
      );
    });
  }, [category, search]);

  const groupedDocs = useMemo(() => {
    return APPROVAL_CATEGORIES.map((cat) => ({
      category: cat,
      label: APPROVAL_CATEGORY_LABELS[cat],
      docs: visibleDocs.filter((d) => d.category === cat),
    })).filter((g) => g.docs.length > 0);
  }, [visibleDocs]);

  const updateRule = (type: ApprovalDocumentType, patch: Partial<DraftRule>) => {
    setEditedDraft((prev) => {
      const base = prev ?? savedDraft;
      if (!base) return prev;
      return { ...base, [type]: { ...base[type], ...patch } };
    });
  };

  const reset = () => {
    setEditedDraft(null);
  };

  const save = async () => {
    if (!draft) return;

    const missing = APPROVAL_DOCUMENTS.find(
      (d) => draft[d.type]?.approval_required && draft[d.type].approver_employee_ids.length === 0,
    );
    if (missing) {
      toast.error(`Select at least one approver for "${missing.label}".`);
      return;
    }

    setSaving(true);
    try {
      const payload = {
        rules: APPROVAL_DOCUMENTS.map((doc) => {
          const r = draft[doc.type];
          const rawCriteria = r.criteria_value.trim();
          const parsedCriteria =
            doc.criteriaKind === "none" || rawCriteria === "" ? null : Number(rawCriteria);
          return {
            document_type: doc.type,
            approval_required: r.approval_required,
            criteria_value: Number.isFinite(parsedCriteria) ? parsedCriteria : null,
            approver_employee_ids: r.approver_employee_ids,
          };
        }),
      };

      const saved = await sendJson<ApprovalSetupPayload>("/api/setup/approvals", "PUT", payload);
      await mutate(saved, { revalidate: false });
      setEditedDraft(null);
      toast.success("Approval rules saved successfully");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save approval rules");
    } finally {
      setSaving(false);
    }
  };

  if (error) {
    return (
      <div className="flex items-center justify-center rounded-xl border border-rose-200 bg-rose-50/60 p-8 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-300">
        <Icon icon="tabler:alert-circle" className="mr-2 text-lg" />
        {error.message}
      </div>
    );
  }

  if (isLoading || !data || !draft) {
    return (
      <div className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {[0, 1, 2].map((k) => (
            <div key={k} className="h-20 animate-pulse rounded-xl border border-slate-200 bg-slate-100 dark:border-slate-800 dark:bg-slate-800/50" />
          ))}
        </div>
        <div className="h-72 animate-pulse rounded-xl border border-slate-200 bg-slate-100 dark:border-slate-800 dark:bg-slate-800/50" />
      </div>
    );
  }

  const ruleMap = new Map(data.rules.map((r) => [r.document_type, r]));

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="flex items-center gap-3.5 rounded-xl border border-slate-200/90 bg-gradient-to-br from-emerald-50/70 to-white p-4 dark:border-slate-800 dark:from-emerald-950/30 dark:to-slate-900">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-800 text-white shadow-sm dark:bg-emerald-600">
            <Icon icon="tabler:shield-check" className="text-xl" />
          </span>
          <div>
            <div className="text-2xl font-bold leading-none text-slate-900 dark:text-white">
              {stats.active}
              <span className="ml-1 text-xs font-medium text-slate-400">
                / {APPROVAL_DOCUMENTS.length}
              </span>
            </div>
            <div className="mt-1 text-xs font-medium text-slate-500 dark:text-slate-400">
              Active Approval Workflows
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3.5 rounded-xl border border-slate-200/90 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-700 ring-1 ring-sky-200/70 dark:bg-sky-950/40 dark:text-sky-300 dark:ring-sky-900">
            <Icon icon="tabler:user-check" className="text-xl" />
          </span>
          <div>
            <div className="text-2xl font-bold leading-none text-slate-900 dark:text-white">
              {stats.approvers}
            </div>
            <div className="mt-1 text-xs font-medium text-slate-500 dark:text-slate-400">
              Assigned Approvers
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3.5 rounded-xl border border-slate-200/90 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <span
            className={cn(
              "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ring-1",
              stats.missing > 0
                ? "bg-amber-50 text-amber-700 ring-amber-200/80 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900"
                : "bg-emerald-50 text-emerald-700 ring-emerald-200/70 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900",
            )}
          >
            <Icon icon={stats.missing > 0 ? "tabler:alert-triangle" : "tabler:circle-check"} className="text-xl" />
          </span>
          <div>
            <div className="text-2xl font-bold leading-none text-slate-900 dark:text-white">
              {stats.missing > 0 ? stats.missing : "Ready"}
            </div>
            <div className="mt-1 text-xs font-medium text-slate-500 dark:text-slate-400">
              {stats.missing > 0 ? "Rules Missing Approvers" : "Routing Configuration"}
            </div>
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-3 rounded-xl border border-slate-200/90 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/40 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {(["all", ...APPROVAL_CATEGORIES] as const).map((cat) => {
            const active = category === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-all",
                  active
                    ? "border-emerald-200 bg-white text-emerald-800 shadow-sm dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-300"
                    : "border-transparent text-slate-500 hover:bg-white hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-900 dark:hover:text-slate-200",
                )}
              >
                {cat !== "all" && <Icon icon={CATEGORY_ICON[cat]} className="text-sm" />}
                {cat === "all" ? "All Workflows" : APPROVAL_CATEGORY_LABELS[cat]}
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-64">
          <Icon
            icon="tabler:search"
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-slate-400"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter document types…"
            className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-3 text-xs text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
        </div>
      </div>

      <div className="space-y-4">
        {groupedDocs.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 p-10 text-center text-sm text-slate-500 dark:border-slate-700">
            No approval document types match your filter.
          </div>
        ) : (
          groupedDocs.map((group) => (
            <section
              key={group.category}
              className="overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/60 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-950/50">
                <div className="flex items-center gap-2">
                  <span className="flex h-6 w-6 items-center justify-center rounded-md bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
                    <Icon icon={CATEGORY_ICON[group.category]} className="text-sm" />
                  </span>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                    {group.label}
                  </h4>
                </div>
                <span className="text-[11px] font-medium text-slate-400">
                  {group.docs.length} {group.docs.length === 1 ? "rule" : "rules"}
                </span>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {group.docs.map((doc) => {
                  const rule = draft[doc.type];
                  const saved = ruleMap.get(doc.type);
                  const needsApprover = rule.approval_required && rule.approver_employee_ids.length === 0;

                  return (
                    <div
                      key={doc.type}
                      className={cn(
                        "grid grid-cols-1 gap-4 px-4 py-4 transition-colors lg:grid-cols-[minmax(250px,1.15fr)_120px_minmax(260px,1.5fr)_170px] lg:items-center",
                        rule.approval_required
                          ? "bg-white dark:bg-slate-900"
                          : "bg-slate-50/30 dark:bg-slate-900/40",
                      )}
                    >
                      <div className="flex items-start gap-3">
                        <span
                          className={cn(
                            "mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-colors",
                            rule.approval_required
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                              : "border-slate-200 bg-slate-50 text-slate-400 dark:border-slate-800 dark:bg-slate-950",
                          )}
                        >
                          <Icon icon={doc.icon} className="text-lg" />
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-semibold text-slate-900 dark:text-white">
                              {doc.label}
                            </span>
                            {doc.live ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-200/80 dark:bg-emerald-950/50 dark:text-emerald-300 dark:ring-emerald-900">
                                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                                Live
                              </span>
                            ) : (
                              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                                Policy ready
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            {doc.description}
                          </p>
                          {saved?.updated_at && (
                            <p className="mt-1 text-[10px] text-slate-400">
                              Updated {format(parseISO(saved.updated_at), "d MMM yyyy, HH:mm")}
                              {saved.updated_by_name ? ` · ${saved.updated_by_name}` : ""}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5 lg:justify-center">
                        <Switch
                          checked={rule.approval_required}
                          onCheckedChange={(checked) => updateRule(doc.type, { approval_required: checked })}
                          className="data-[state=checked]:bg-emerald-700"
                          aria-label={`Require approval for ${doc.label}`}
                        />
                        <span
                          className={cn(
                            "text-xs font-semibold",
                            rule.approval_required ? "text-emerald-700 dark:text-emerald-400" : "text-slate-400",
                          )}
                        >
                          {rule.approval_required ? "Required" : "Off"}
                        </span>
                      </div>

                      <div>
                        <ApproverPicker
                          employees={data.employees}
                          selectedIds={rule.approver_employee_ids}
                          disabled={!rule.approval_required}
                          onChange={(ids) => updateRule(doc.type, { approver_employee_ids: ids })}
                        />
                        {needsApprover && (
                          <p className="mt-1 flex items-center gap-1 text-[11px] font-medium text-amber-600 dark:text-amber-400">
                            <Icon icon="tabler:alert-triangle" className="text-xs" />
                            Assign at least one approver
                          </p>
                        )}
                      </div>

                      <div>
                        {doc.criteriaKind === "none" ? (
                          <div className="flex h-10 items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/50 text-[11px] font-medium text-slate-400 dark:border-slate-800 dark:bg-slate-950/30">
                            All requests
                          </div>
                        ) : (
                          <div className="relative">
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              disabled={!rule.approval_required}
                              value={rule.criteria_value}
                              onChange={(e) => updateRule(doc.type, { criteria_value: e.target.value })}
                              placeholder={doc.criteriaPlaceholder}
                              className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-3 pr-12 text-xs font-semibold text-slate-900 outline-none transition-colors placeholder:font-normal placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/20 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                            />
                            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                              {doc.criteriaKind === "percent" ? "%" : data.currency_code}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))
        )}
      </div>

      <Can permission="hr_approvals.edit">
        <div
          className={cn(
            "sticky bottom-3 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 shadow-lg backdrop-blur-sm transition-all",
            dirty
              ? "border-emerald-300 bg-white/95 dark:border-emerald-800 dark:bg-slate-900/95"
              : "border-slate-200 bg-white/90 dark:border-slate-800 dark:bg-slate-900/90",
          )}
        >
          <div className="flex items-center gap-2 text-xs">
            <span
              className={cn(
                "h-2 w-2 rounded-full",
                dirty ? "animate-pulse bg-amber-500" : "bg-emerald-500",
              )}
            />
            <span className="font-medium text-slate-600 dark:text-slate-300">
              {dirty ? "You have unsaved approval changes." : "All approval rules are up to date."}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!dirty || saving}
              onClick={reset}
              className="inline-flex h-9 items-center justify-center rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!dirty || saving}
              onClick={() => void save()}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-emerald-800 px-4 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-emerald-900 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-emerald-600 dark:hover:bg-emerald-500"
            >
              <Icon icon={saving ? "tabler:loader-2" : "tabler:device-floppy"} className={saving ? "animate-spin" : ""} />
              {saving ? "Saving…" : "Save Approval Rules"}
            </button>
          </div>
        </div>
      </Can>
    </div>
  );
}
