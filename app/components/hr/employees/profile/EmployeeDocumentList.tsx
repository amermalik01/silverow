// app/components/hr/employees/profile/EmployeeDocumentList.tsx
// The files on an employee's record. HR sets what each one is, when it runs out, and whether the employee
// sees it in Employee Portal → My Documents. Changes are saved straight away.

"use client";

import { useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "sonner";
import useSWR from "swr";

import { sendJson } from "@/app/components/hr/leaves/leaveUi";
import { attachmentsKey, fileIcon, formatSize, loadAttachments } from "@/app/components/shared/AttachmentLinks";
import { usePermissions } from "@/lib/hooks/usePermissions";
import type { AttachmentRecord } from "@/types/attachment";
import { DOCUMENT_CATEGORIES, type EmployeeDocumentUpdate } from "@/types/hr/employee-document";

import { DateField, SelectField, Toggle, formatDate } from "./profileUi";

const CATEGORY_OPTIONS = DOCUMENT_CATEGORIES.map((c) => ({ value: c, label: c }));

export default function EmployeeDocumentList({ employeeId, emptyText }: { employeeId: string; emptyText: string }) {
  const { can } = usePermissions();
  const canEdit = can("employees.edit");
  const [savingId, setSavingId] = useState<string | null>(null);
  const { data, error, mutate } = useSWR<AttachmentRecord[], Error>(attachmentsKey("employee", employeeId), loadAttachments);

  const save = async (file: AttachmentRecord, change: EmployeeDocumentUpdate, done: string) => {
    setSavingId(file.id);
    try {
      await sendJson(`/api/hr/employees/${employeeId}/documents/${file.id}`, "PUT", change);
      await mutate();
      toast.success(done);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save the document");
    } finally {
      setSavingId(null);
    }
  };

  if (error) return <p className="text-sm text-rose-600">{error.message}</p>;
  if (!data) return <div className="h-16 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />;
  if (data.length === 0) return <p className="text-sm text-slate-500">{emptyText}</p>;

  return (
    <ul className="max-h-[440px] space-y-3 overflow-y-auto pr-1">
      {data.map((file) => (
        <li key={file.id} className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
          <a
            href={file.file_path ?? "#"}
            target="_blank"
            rel="noopener noreferrer"
            className="group flex items-center gap-2 text-sm"
          >
            <Icon icon={fileIcon(file.mime_type)} className="shrink-0 text-xl text-emerald-700" />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium text-slate-800 group-hover:underline dark:text-slate-200">
                {file.file_name ?? "File"}
              </span>
              <span className="block truncate text-xs text-slate-500">
                {[formatSize(file.file_size), file.created_by_name, formatDate(file.created_at)].filter(Boolean).join(" · ")}
              </span>
            </span>
            <Icon icon="tabler:external-link" className="shrink-0 text-slate-400" />
          </a>

          {canEdit ? (
            <div className="mt-3 space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <SelectField
                  id={`category-${file.id}`}
                  label="Category"
                  value={file.folder}
                  options={CATEGORY_OPTIONS}
                  readonly={savingId !== null}
                  onChange={(v) => {
                    const category = DOCUMENT_CATEGORIES.find((c) => c === v);
                    if (category) void save(file, { category }, "Category saved");
                  }}
                />
                <DateField
                  id={`expiry-${file.id}`}
                  label="Expiry date"
                  value={file.expiry_date ?? undefined}
                  readonly={savingId !== null}
                  onChange={(v) => void save(file, { expiry_date: v || null }, "Expiry date saved")}
                />
              </div>
              <Toggle
                label="Employee can see this file"
                hint="Shows it in Employee Portal → My Documents"
                checked={file.visible_to_employee}
                readonly={savingId !== null}
                onChange={(on) =>
                  void save(file, { visible_to_employee: on }, on ? "The employee can see it now" : "Only HR can see it now")
                }
              />
            </div>
          ) : (
            <p className="mt-2 text-xs text-slate-500">
              {[file.folder, file.expiry_date && `Expires ${formatDate(file.expiry_date)}`, file.visible_to_employee && "Employee can see it"]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}
