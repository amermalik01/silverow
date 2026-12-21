// app/components/setup/fixed-assets/FaSubCategorySetup.tsx
// Setup › Fixed Assets › Sub Categories, grouped under their category.

"use client";

import { useCallback, useEffect, useState } from "react";
import { Icon } from "@iconify/react";

import { ConfirmModal, FaSelect, btnPrimary, faFetch, inputClass } from "@/app/components/fixed-assets/faUi";
import type { FaCategory, FaSubCategory } from "@/types/fixed-asset";

export default function FaSubCategorySetup() {
  const [categories, setCategories] = useState<FaCategory[]>([]);
  const [rows, setRows] = useState<FaSubCategory[]>([]);
  const [categoryId, setCategoryId] = useState("");
  const [newName, setNewName] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState<FaSubCategory | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [cats, subs] = await Promise.all([
        faFetch<FaCategory[]>("/api/setup/fixed-assets/categories"),
        faFetch<FaSubCategory[]>("/api/setup/fixed-assets/sub-categories"),
      ]);
      setCategories(cats);
      setRows(subs);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load sub-categories.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try {
      await fn();
      await load();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const add = async () => {
    if (!categoryId) return setError("Choose the category first.");
    if (!newName.trim()) return setError("Please enter a name.");
    const ok = await run(() =>
      faFetch("/api/setup/fixed-assets/sub-categories", { method: "POST", body: JSON.stringify({ category_id: categoryId, name: newName }) }),
    );
    if (ok) setNewName("");
  };

  const rename = async (row: FaSubCategory) => {
    if (!editing?.name.trim()) return;
    const ok = await run(() =>
      faFetch(`/api/setup/fixed-assets/sub-categories/${row.id}`, {
        method: "PUT",
        body: JSON.stringify({ category_id: row.category_id, name: editing.name, is_active: row.is_active }),
      }),
    );
    if (ok) setEditing(null);
  };

  const visible = categoryId ? rows.filter((r) => r.category_id === categoryId) : rows;
  const groups = categories
    .map((c) => ({ category: c, items: visible.filter((r) => r.category_id === c.id) }))
    .filter((g) => g.items.length > 0 || g.category.id === categoryId);

  return (
    <div className="space-y-3">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
        className="grid grid-cols-1 items-end gap-2 rounded-xl border border-slate-200 bg-slate-50/60 p-3 sm:grid-cols-[240px_1fr_auto] dark:border-slate-800 dark:bg-slate-800/30"
      >
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-700">Category</label>
          <FaSelect value={categoryId} onChange={setCategoryId} placeholder="All categories" options={categories.map((c) => ({ value: c.id, label: c.name }))} />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-700">New Sub Category</label>
          <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. Cars, Laptops, Forklifts" className={inputClass} />
        </div>
        <button type="submit" disabled={busy || !categoryId} className={`${btnPrimary} h-8`} title={categoryId ? "" : "Choose a category first"}>
          <Icon icon="tabler:plus" />
          Add
        </button>
      </form>

      {error && <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}

      {loading ? (
        <p className="py-10 text-center text-sm text-slate-400">Loading...</p>
      ) : groups.length === 0 ? (
        <p className="py-10 text-center text-sm text-slate-400">No sub-categories yet.</p>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {groups.map(({ category, items }) => (
            <div key={category.id} className="rounded-xl border border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2 dark:border-slate-800">
                <span className="text-sm font-bold text-slate-900 dark:text-slate-100">{category.name}</span>
                <span className="rounded-full bg-slate-100 px-2 text-xs font-semibold text-slate-600">{items.length}</span>
              </div>
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {items.length === 0 && <li className="px-3 py-3 text-xs text-slate-400">None yet.</li>}
                {items.map((row) => (
                  <li key={row.id} className="flex items-center gap-2 px-3 py-1.5">
                    {editing?.id === row.id ? (
                      <>
                        <input
                          autoFocus
                          value={editing.name}
                          onChange={(e) => setEditing({ id: row.id, name: e.target.value })}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") void rename(row);
                            if (e.key === "Escape") setEditing(null);
                          }}
                          className={inputClass}
                        />
                        <button type="button" title="Save" onClick={() => void rename(row)} className="text-emerald-700">
                          <Icon icon="tabler:check" />
                        </button>
                        <button type="button" title="Cancel" onClick={() => setEditing(null)} className="text-slate-400">
                          <Icon icon="tabler:x" />
                        </button>
                      </>
                    ) : (
                      <>
                        <span className="flex-1 truncate text-sm text-slate-800 dark:text-slate-200">{row.name}</span>
                        <button type="button" title="Rename" onClick={() => setEditing({ id: row.id, name: row.name })} className="text-emerald-700 hover:text-emerald-900">
                          <Icon icon="tabler:pencil" />
                        </button>
                        <button type="button" title="Delete" onClick={() => setDeleting(row)} className="text-rose-600 hover:text-rose-800">
                          <Icon icon="tabler:trash" />
                        </button>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleting)}
        title="Delete sub-category?"
        message={
          <>
            <span className="font-semibold">{deleting?.name}</span> will be removed. Assets using it keep their category.
          </>
        }
        confirmLabel="Delete"
        busy={busy}
        onConfirm={() =>
          void run(() => faFetch(`/api/setup/fixed-assets/sub-categories/${deleting?.id}`, { method: "DELETE" })).then(() => setDeleting(null))
        }
        onClose={() => setDeleting(null)}
      />
    </div>
  );
}
