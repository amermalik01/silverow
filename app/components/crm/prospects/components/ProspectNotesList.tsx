// app/components/crm/prospects/components/ProspectNotesList.tsx

"use client";

import { useCallback, useEffect, useState } from "react";
import { Icon } from "@iconify/react";
import ProspectNoteModal, { type ProspectNote } from "./ProspectNoteModal";
import ProspectAccordionItem, {
  ProspectAccordionToolbar,
} from "./ProspectAccordionItem";
import {
  NOTE_BODY_CLASS,
  noteToPlainText,
  toSafeNoteHtml,
} from "@/app/components/shared/noteHtml";

interface Props {
  prospectId: string;
  readonly?: boolean;
}

export default function ProspectNotesList({
  prospectId,
  readonly = false,
}: Props) {
  const [notes, setNotes] = useState<ProspectNote[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const [modalOpen, setModalOpen] = useState(false);
  const [editingNote, setEditingNote] = useState<ProspectNote | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<ProspectNote | null>(null);

  const [deleting, setDeleting] = useState(false);

  /* Accordion: which notes are expanded. */
  const [openIds, setOpenIds] = useState<Set<string>>(new Set());

  const toggleNote = (id: string) =>
    setOpenIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const allOpen = notes.length > 0 && notes.every((n) => openIds.has(n.id));

  const toggleAll = () =>
    setOpenIds(allOpen ? new Set() : new Set(notes.map((n) => n.id)));

  const loadNotes = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError("");

      const response = await fetch(
        `/api/sales/crm/prospects/${prospectId}/notes`,
        {
          cache: "no-store",
        },
      );

      const result: {
        data?: ProspectNote[];
        error?: string;
      } = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Failed to load prospect notes.");
      }

      setNotes(result.data ?? []);
    } catch (error) {
      setLoadError(
        error instanceof Error
          ? error.message
          : "Failed to load prospect notes.",
      );
    } finally {
      setLoading(false);
    }
  }, [prospectId]);

  useEffect(() => {
    void loadNotes();
  }, [loadNotes]);

  const handleAdd = () => {
    setEditingNote(null);
    setModalOpen(true);
  };

  const handleEdit = (note: ProspectNote) => {
    setEditingNote(note);
    setModalOpen(true);
  };

  const handleSaved = (savedNote: ProspectNote) => {
    setNotes((previous) => {
      const exists = previous.some((item) => item.id === savedNote.id);

      if (exists) {
        return previous.map((item) =>
          item.id === savedNote.id ? savedNote : item,
        );
      }

      return [savedNote, ...previous];
    });

    setOpenIds((current) => new Set(current).add(savedNote.id));
    setModalOpen(false);
    setEditingNote(null);
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;

    try {
      setDeleting(true);

      const response = await fetch(
        `/api/sales/crm/prospects/${prospectId}/notes/${deleteTarget.id}`,
        {
          method: "DELETE",
        },
      );

      const result: { error?: string } = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Failed to delete note.");
      }

      setNotes((previous) =>
        previous.filter((item) => item.id !== deleteTarget.id),
      );

      setDeleteTarget(null);
    } catch (error) {
      window.alert(
        error instanceof Error ? error.message : "Failed to delete note.",
      );
    } finally {
      setDeleting(false);
    }
  };

  const formatDate = (value?: string) => {
    if (!value) return "Not available";

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
      return "Not available";
    }

    return date.toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    });
  };

  return (
    <>
      <section>
        <ProspectAccordionToolbar
          loading={loading}
          onRefresh={() => void loadNotes()}
          count={notes.length}
          allOpen={allOpen}
          onToggleAll={toggleAll}
          addLabel="Add Note"
          onAdd={handleAdd}
        />

        {/* Error */}
        {!loading && loadError && (
          <div className="mb-3 flex items-center justify-between gap-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 dark:border-red-900/60 dark:bg-red-950/30">
            <p className="text-xs text-red-700 dark:text-red-400">
              {loadError}
            </p>
            <button
              type="button"
              onClick={() => void loadNotes()}
              className="text-xs font-semibold text-red-700 underline dark:text-red-400"
            >
              Retry
            </button>
          </div>
        )}

        {loading && notes.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500 dark:text-slate-400">
            <Icon icon="lucide:loader-2" className="animate-spin" />
            Loading notes...
          </div>
        ) : !loadError && notes.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 py-12 text-center dark:border-slate-800">
            <Icon
              icon="lucide:notebook-pen"
              className="mx-auto mb-2 h-8 w-8 text-emerald-300"
            />
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
              No notes yet
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Keep important prospect information here.
            </p>
          </div>
        ) : notes.length > 0 ? (
          <div className="h-90 space-y-2 overflow-auto pr-1">
            {notes.map((note) => (
              <ProspectAccordionItem
                key={note.id}
                icon="lucide:sticky-note"
                iconClassName="bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400"
                title={note.title || "General Note Entry"}
                date={formatDate(note.created_at)}
                author={note.author || "Unknown"}
                open={openIds.has(note.id)}
                onToggle={() => toggleNote(note.id)}
                actions={
                  !readonly ? (
                    <>
                      <button
                        type="button"
                        onClick={() => handleEdit(note)}
                        title="Edit note"
                        className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-emerald-700 dark:hover:bg-slate-800 dark:hover:text-emerald-400"
                      >
                        <Icon icon="tabler:edit" className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(note)}
                        title="Delete note"
                        className="rounded p-1 text-slate-500 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                      >
                        <Icon icon="tabler:trash" className="h-3.5 w-3.5" />
                      </button>
                    </>
                  ) : undefined
                }
              >
                {noteToPlainText(note.content) ? (
                  <div
                    className={`${NOTE_BODY_CLASS} text-sm leading-6`}
                    dangerouslySetInnerHTML={{
                      __html: toSafeNoteHtml(note.content),
                    }}
                  />
                ) : (
                  <p className="text-sm italic text-slate-400">
                    This note has no message.
                  </p>
                )}
              </ProspectAccordionItem>
            ))}
          </div>
        ) : null}
      </section>

      {/* Add / Edit Modal */}
      {modalOpen && (
        <ProspectNoteModal
          prospectId={prospectId}
          note={editingNote}
          onClose={() => {
            setModalOpen(false);
            setEditingNote(null);
          }}
          onSaved={handleSaved}
        />
      )}

      {/* Delete Confirmation */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 px-4 backdrop-blur-xs"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !deleting) {
              setDeleteTarget(null);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#11161D]"
          >
            <div className="p-5">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-100 text-red-600 dark:bg-red-950/50 dark:text-red-400">
                  <Icon icon="tabler:trash" className="h-5 w-5" />
                </div>

                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Delete this note?
                  </h3>

                  <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">
                    This note will be permanently deleted. This action cannot be
                    undone.
                  </p>

                  <p className="mt-3 break-words rounded-lg bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 dark:bg-slate-900 dark:text-slate-300">
                    {deleteTarget.title || "General Note Entry"}
                  </p>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50/70 px-5 py-3 dark:border-slate-800 dark:bg-slate-950/40">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={() => void handleDelete()}
                disabled={deleting}
                className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {deleting && (
                  <Icon
                    icon="tabler:loader-2"
                    className="h-4 w-4 animate-spin"
                  />
                )}
                {deleting ? "Deleting..." : "Delete Note"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
