// app/components/portal/profile/ProfileIdentityCard.tsx
// Who I am at a glance: photo (which I can change), job, status and the main work details.

"use client";

import { useRef } from "react";
import { Icon } from "@iconify/react";
import { toast } from "sonner";

import { photoProblem } from "@/app/components/hr/employees/profile/EmployeeFormSections";
import {
  EmployeeAvatar,
  StatusChip,
  contractTypeLabel,
  employmentTypeLabel,
  formatDate,
} from "@/app/components/hr/employees/profile/profileUi";
import { cardClass } from "@/app/components/hr/leaves/leaveUi";
import { useUploadThing } from "@/lib/uploadthing";
import type { MyDetails } from "@/types/profile";

export default function ProfileIdentityCard({
  name,
  details,
  onPhotoSaved,
}: {
  name: string;
  details: MyDetails;
  onPhotoSaved: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const { startUpload, isUploading } = useUploadThing("myPhoto", {
    onUploadError: () => {
      toast.error("The photo could not be uploaded. Try again.");
    },
  });

  const pick = async (file: File | undefined) => {
    if (!file) return;
    const problem = photoProblem(file);
    if (problem) {
      toast.error(problem);
      return;
    }
    if (await startUpload([file])) {
      toast.success("Photo saved");
      onPhotoSaved();
    }
  };

  const rows = [
    { icon: "tabler:id-badge-2", label: "Employee ID", value: details.employee_code },
    { icon: "tabler:building", label: "Department", value: details.department_name },
    {
      icon: "tabler:briefcase",
      label: "Employment Type",
      value: [employmentTypeLabel(details.job_status ?? ""), contractTypeLabel(details.contract_type ?? "")].filter(Boolean).join(", "),
    },
    { icon: "tabler:calendar", label: "Joining Date", value: details.hire_date && formatDate(details.hire_date) },
    { icon: "tabler:user-star", label: "Manager", value: details.manager_name },
  ];

  return (
    <section className={`${cardClass} min-w-0 p-5`}>
      <div className="flex flex-col items-center text-center">
        <div className="relative">
          <EmployeeAvatar name={name} photoUrl={details.photo_url} size={112} />
          <button
            type="button"
            aria-label="Change photo"
            title="Change photo (JPG or PNG, up to 2 MB)"
            disabled={isUploading}
            onClick={() => fileRef.current?.click()}
            className="absolute bottom-0 right-0 flex h-9 w-9 items-center justify-center rounded-full border-2 border-white bg-emerald-800 text-lg text-white shadow transition hover:bg-emerald-900 disabled:opacity-70 dark:border-[#11161D] dark:bg-emerald-600"
          >
            <Icon icon={isUploading ? "tabler:loader-2" : "tabler:camera"} className={isUploading ? "animate-spin" : ""} />
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png"
            className="hidden"
            onChange={(e) => {
              void pick(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </div>
        <h2 className="mt-3 max-w-full break-words text-xl font-bold text-slate-900 dark:text-slate-100">{name}</h2>
        {details.job_title && <p className="mb-2 text-sm text-slate-500">{details.job_title}</p>}
        <StatusChip status={details.status ?? "inactive"} />
      </div>

      <dl className="mt-5 divide-y divide-slate-100 border-t border-slate-100 dark:divide-slate-800 dark:border-slate-800">
        {rows.map((row) => (
          <div key={row.label} className="flex items-start gap-3 py-3">
            <Icon icon={row.icon} className="mt-0.5 shrink-0 text-xl text-emerald-700 dark:text-emerald-400" />
            <div className="min-w-0">
              <dt className="text-xs text-slate-500">{row.label}</dt>
              <dd className="break-words text-sm font-semibold text-slate-900 dark:text-slate-100">{row.value || "–"}</dd>
            </div>
          </div>
        ))}
      </dl>
    </section>
  );
}
