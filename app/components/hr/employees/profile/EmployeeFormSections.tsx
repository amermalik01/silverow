// app/components/hr/employees/profile/EmployeeFormSections.tsx
//
// The cards of the employee form (Basic Information, Employment Details, Job & Reporting,
// Compensation, Documents, Access & Other). The Add / Edit form shows them editable;
// the profile tabs show the same cards read-only.

"use client";

import { useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { format } from "date-fns";

import type { Employee } from "@/types/hr/employee";

import {
  CONTRACT_TYPE_OPTIONS,
  DIAL_CODES,
  DateField,
  EMPLOYMENT_STATUS_OPTIONS,
  EMPLOYMENT_TYPE_OPTIONS,
  EmployeeAvatar,
  FieldError,
  GENDER_OPTIONS,
  PAY_FREQUENCY_OPTIONS,
  PROBATION_OPTIONS,
  ProfileCard,
  SelectField,
  StatusChip,
  TextField,
  Toggle,
  employeeFullName,
  inputClass,
  joinPhone,
  labelClass,
  selectClass,
  splitPhone,
  type Option,
} from "./profileUi";
import CountrySelect from "./CountrySelect";

export type EmployeeErrors = Partial<Record<keyof Employee | "photo" | "documents", string>>;

export type EmployeeLookups = {
  departments: Option[];
  /** People this employee can report to. */
  managers: Option[];
  /** Places already used, offered as suggestions. */
  locations: string[];
};

type SectionProps = {
  employee: Partial<Employee>;
  onChange: (patch: Partial<Employee>) => void;
  readonly?: boolean;
  errors?: EmployeeErrors;
};

const PHOTO_TYPES = ["image/jpeg", "image/png"];
const PHOTO_MAX_BYTES = 2 * 1024 * 1024;

/** Why a picture can't be used as a profile photo, or null when it can. */
export function photoProblem(file: File): string | null {
  if (!PHOTO_TYPES.includes(file.type)) return "Use a JPG or PNG picture.";
  return file.size > PHOTO_MAX_BYTES ? "The picture must be 2 MB or smaller." : null;
}

/* ---------------- Basic Information ---------------- */

export function BasicInfoSection({
  employee,
  onChange,
  readonly,
  errors = {},
  photoPreview,
  onPhotoPick,
}: SectionProps & {
  /** Local preview of a photo picked but not uploaded yet. */
  photoPreview?: string | null;
  onPhotoPick?: (file: File | null, problem?: string) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const phone = splitPhone(employee.phone);
  const photo = photoPreview ?? employee.photo_url ?? null;

  const pickPhoto = (file: File | undefined) => {
    if (!file || !onPhotoPick) return;
    const problem = photoProblem(file);
    if (problem) onPhotoPick(null, problem);
    else onPhotoPick(file);
  };

  return (
    <ProfileCard title="Basic Information" icon="tabler:user">
      <div className="flex flex-col gap-5 md:flex-row">
        {/* Photo */}
        <div className="shrink-0">
          {readonly || !onPhotoPick ? (
            <div className="flex h-[136px] w-[136px] items-center justify-center rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900">
              <EmployeeAvatar name={employeeFullName(employee)} photoUrl={photo} size={96} />
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="group relative flex h-[136px] w-[136px] flex-col items-center justify-center gap-1 overflow-hidden rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 text-center transition hover:border-emerald-500 hover:bg-emerald-50/50 dark:border-slate-700 dark:bg-slate-900 dark:hover:border-emerald-600"
              >
                {photo ? (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element -- local preview / stored photo */}
                    <img src={photo} alt="Employee photo" className="absolute inset-0 h-full w-full object-cover" />
                    <span className="absolute inset-x-0 bottom-0 bg-black/55 py-1 text-xs font-semibold text-white opacity-0 transition group-hover:opacity-100">
                      Change photo
                    </span>
                  </>
                ) : (
                  <>
                    <Icon icon="tabler:user" className="text-4xl text-slate-400" />
                    <span className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">Upload Photo</span>
                    <span className="px-2 text-[11px] text-slate-500">JPG, PNG (Max 2 MB)</span>
                  </>
                )}
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/jpeg,image/png"
                className="hidden"
                onChange={(e) => {
                  pickPhoto(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              {photo && (
                <button
                  type="button"
                  onClick={() => onPhotoPick(null)}
                  className="mt-1.5 w-[136px] text-center text-xs font-medium text-slate-500 hover:text-rose-600"
                >
                  Remove photo
                </button>
              )}
              <div className="w-[136px]">
                <FieldError message={errors.photo} />
              </div>
            </>
          )}
        </div>

        {/* Fields */}
        <div className="grid min-w-0 flex-1 grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2 lg:grid-cols-6 lg:[&>*]:col-span-2">
          <TextField
            id="emp-first-name"
            label="First Name"
            required
            value={employee.first_name}
            onChange={(v) => onChange({ first_name: v })}
            readonly={readonly}
            error={errors.first_name}
          />
          <TextField
            id="emp-last-name"
            label="Last Name"
            required
            value={employee.last_name}
            onChange={(v) => onChange({ last_name: v })}
            readonly={readonly}
            error={errors.last_name}
          />
          <div className="min-w-0">
            <label htmlFor="emp-code" className={labelClass}>
              Employee No.<span className="ml-0.5 text-rose-500">*</span>
            </label>
            <input
              id="emp-code"
              value={employee.employee_code ?? ""}
              placeholder="Given when saved"
              disabled
              className={`${inputClass} !bg-slate-100 dark:!bg-slate-900`}
            />
          </div>

          <div className="min-w-0 sm:col-span-2 lg:!col-span-3">
            <TextField
              id="emp-email"
              label="Email"
              required
              type="email"
              value={employee.email}
              onChange={(v) => onChange({ email: v })}
              readonly={readonly}
              error={errors.email}
              placeholder="name@company.com"
            />
          </div>
          <div className="min-w-0 sm:col-span-2 lg:!col-span-3">
            <label htmlFor="emp-phone" className={labelClass}>
              Phone
            </label>
            <div className="flex gap-2">
              <div className="relative w-[104px] shrink-0">
                <select
                  aria-label="Country code"
                  value={phone.code}
                  disabled={readonly}
                  onChange={(e) => onChange({ phone: joinPhone(e.target.value, phone.number) })}
                  className={`${selectClass} appearance-none !pr-7`}
                >
                  {DIAL_CODES.map((d) => (
                    <option key={d.code} value={d.code} title={d.label}>
                      {d.flag} {d.code}
                    </option>
                  ))}
                </select>
                {/* <Icon
                  icon="tabler:chevron-down"
                  className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-slate-500"
                /> */}
              </div>
              <input
                id="emp-phone"
                type="tel"
                value={phone.number}
                disabled={readonly}
                onChange={(e) => onChange({ phone: joinPhone(phone.code, e.target.value) })}
                placeholder={readonly ? "" : "7700 900456"}
                className={inputClass}
              />
            </div>
          </div>

          <DateField
            id="emp-dob"
            label="Date of Birth"
            value={employee.date_of_birth}
            onChange={(v) => onChange({ date_of_birth: v || undefined })}
            readonly={readonly}
            error={errors.date_of_birth}
          />
          <SelectField
            id="emp-gender"
            label="Gender"
            value={employee.gender}
            onChange={(v) => onChange({ gender: (v || undefined) as Employee["gender"] })}
            options={GENDER_OPTIONS}
            readonly={readonly}
          />
          <div className="min-w-0">
            <label htmlFor="emp-nationality" className={labelClass}>
              Nationality
            </label>
            {/* Same country list as the Parties module */}
            <CountrySelect
              id="emp-nationality"
              value={employee.nationality}
              onChange={(v) => onChange({ nationality: v || undefined })}
              disabled={readonly}
              placeholder="Select country"
            />
          </div>
        </div>
      </div>
    </ProfileCard>
  );
}

/* ---------------- Employment Details ---------------- */

/**
 * Terminating someone fills in today as their last day (it can be changed). Making them active
 * again clears a last day that has passed, so they stop counting as a leaver.
 */
function statusChange(status: Employee["status"], endDate: string | undefined): Partial<Employee> {
  const today = format(new Date(), "yyyy-MM-dd");
  if (status === "terminated" && !endDate) return { status, termination_date: today };
  if (status === "active" && endDate && endDate <= today) return { status, termination_date: undefined };
  return { status };
}

export function EmploymentSection({
  employee,
  onChange,
  readonly,
  errors = {},
  isNew,
}: SectionProps & { isNew?: boolean }) {
  return (
    <ProfileCard title="Employment Details" icon="tabler:briefcase">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <SelectField
          id="emp-type"
          label="Employment Type"
          required
          value={employee.job_status}
          onChange={(v) => onChange({ job_status: v || undefined })}
          options={EMPLOYMENT_TYPE_OPTIONS}
          readonly={readonly}
          error={errors.job_status}
        />
        <SelectField
          id="emp-contract"
          label="Contract Type"
          value={employee.contract_type}
          onChange={(v) => onChange({ contract_type: v || undefined })}
          options={CONTRACT_TYPE_OPTIONS}
          readonly={readonly}
        />
      </div>
      <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <DateField
          id="emp-start"
          label="Joining Date"
          required
          value={employee.hire_date}
          onChange={(v) => onChange({ hire_date: v || undefined })}
          readonly={readonly}
          error={errors.hire_date}
        />
        <SelectField
          id="emp-probation"
          label="Probation Period"
          value={employee.probation_months === undefined ? "" : String(employee.probation_months)}
          onChange={(v) => onChange({ probation_months: v === "" ? undefined : Number(v) })}
          options={PROBATION_OPTIONS}
          readonly={readonly}
        />
        {isNew || readonly ? (
          <div className="min-w-0">
            <span className={labelClass}>
              Employment Status<span className="ml-0.5 text-rose-500">*</span>
            </span>
            <div className="flex h-10 items-center">
              <StatusChip status={employee.status ?? "active"} />
            </div>
          </div>
        ) : (
          <SelectField
            id="emp-status"
            label="Employment Status"
            required
            value={employee.status ?? "active"}
            onChange={(v) => onChange(statusChange((v || "active") as Employee["status"], employee.termination_date))}
            options={EMPLOYMENT_STATUS_OPTIONS}
          />
        )}
        {!isNew && (!readonly || employee.termination_date) && (
          <DateField
            id="emp-end"
            label="End Date (last day)"
            value={employee.termination_date}
            onChange={(v) => onChange({ termination_date: v || undefined })}
            readonly={readonly}
            error={errors.termination_date}
          />
        )}
      </div>
    </ProfileCard>
  );
}

/* ---------------- Job & Reporting ---------------- */

export function JobSection({
  employee,
  onChange,
  readonly,
  errors = {},
  lookups,
}: SectionProps & { lookups: EmployeeLookups }) {
  /* Keep the saved choice visible even if it isn't in the loaded list (e.g. outside the user's scope) */
  const withCurrent = (options: Option[], id: string | undefined, name: string | undefined) =>
    id && !options.some((o) => o.value === id) ? [{ value: id, label: name || "Current" }, ...options] : options;

  const managers = withCurrent(
    lookups.managers.filter((m) => m.value !== employee.id),
    employee.manager_id,
    employee.manager_name,
  );
  const departments = withCurrent(lookups.departments, employee.department_id, employee.department_name);

  return (
    <ProfileCard title="Job & Reporting" icon="tabler:sitemap">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <TextField
          id="emp-job-title"
          label="Job Title"
          required
          value={employee.job_title}
          onChange={(v) => onChange({ job_title: v })}
          readonly={readonly}
          error={errors.job_title}
          placeholder="e.g. Customer Support Executive"
        />
        <SelectField
          id="emp-department"
          label="Department"
          required
          value={employee.department_id}
          onChange={(v) =>
            onChange({
              department_id: v || undefined,
              department_name: departments.find((d) => d.value === v)?.label,
            })
          }
          options={departments}
          readonly={readonly}
          error={errors.department_id}
        />
        <SelectField
          id="emp-manager"
          label="Reports To"
          value={employee.manager_id}
          onChange={(v) =>
            onChange({ manager_id: v || undefined, manager_name: managers.find((m) => m.value === v)?.label })
          }
          options={managers}
          readonly={readonly}
          placeholder="No manager"
        />
        <div className="min-w-0">
          <label htmlFor="emp-location" className={labelClass}>
            Location
          </label>
          <div className="relative">
            <input
              id="emp-location"
              list="emp-location-options"
              value={employee.city ?? ""}
              onChange={(e) => onChange({ city: e.target.value })}
              disabled={readonly}
              placeholder={readonly ? "" : "e.g. Datchet (UK)"}
              className={`${inputClass} pr-9`}
            />
            {!readonly && (
              <Icon
                icon="tabler:chevron-down"
                className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-500"
              />
            )}
            <datalist id="emp-location-options">
              {lookups.locations.map((l) => (
                <option key={l} value={l} />
              ))}
            </datalist>
          </div>
        </div>
      </div>
    </ProfileCard>
  );
}

/* ---------------- Compensation ---------------- */

export function CompensationSection({ employee, onChange, readonly, errors = {} }: SectionProps) {
  const currency = employee.salary_currency || "GBP";
  const symbol = currency === "GBP" ? "£" : currency === "EUR" ? "€" : currency === "USD" ? "$" : undefined;

  return (
    <ProfileCard title="Compensation" icon="tabler:coins">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <TextField
          id="emp-salary"
          label={`Base Salary (${currency})`}
          required
          type="number"
          prefix={symbol}
          value={employee.basic_salary}
          onChange={(v) => onChange({ basic_salary: v === "" ? undefined : Number(v) })}
          readonly={readonly}
          error={errors.basic_salary}
          placeholder="28000.00"
        />
        <SelectField
          id="emp-pay-frequency"
          label="Pay Frequency"
          value={employee.salary_frequency}
          onChange={(v) => onChange({ salary_frequency: v || undefined })}
          options={PAY_FREQUENCY_OPTIONS}
          readonly={readonly}
        />
      </div>
    </ProfileCard>
  );
}

/* ---------------- Documents (files picked before saving) ---------------- */

const DOC_TYPES = ["application/pdf", "image/jpeg", "image/png"];
const DOC_MAX_BYTES = 8 * 1024 * 1024;
const DOC_MAX_FILES = 5;

function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function DocumentsSection({
  files,
  onFilesChange,
}: {
  files: File[];
  onFilesChange: (files: File[]) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [problem, setProblem] = useState("");

  const add = (picked: FileList | null) => {
    if (!picked) return;
    setProblem("");
    const next = [...files];
    for (const file of Array.from(picked)) {
      if (!DOC_TYPES.includes(file.type)) {
        setProblem(`${file.name} isn't a PDF, JPG or PNG.`);
        continue;
      }
      if (file.size > DOC_MAX_BYTES) {
        setProblem(`${file.name} is larger than 8 MB.`);
        continue;
      }
      if (next.some((f) => f.name === file.name && f.size === file.size)) continue;
      if (next.length >= DOC_MAX_FILES) {
        setProblem(`You can add up to ${DOC_MAX_FILES} files here; add more from the Documents tab later.`);
        break;
      }
      next.push(file);
    }
    onFilesChange(next);
  };

  return (
    <ProfileCard title="Documents" icon="tabler:paperclip">
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          add(e.dataTransfer.files);
        }}
        className={`flex w-full flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed px-4 py-5 text-center transition sm:flex-row sm:gap-3 ${
          dragging
            ? "border-emerald-500 bg-emerald-50 dark:bg-emerald-950/30"
            : "border-slate-300 bg-slate-50/60 hover:border-emerald-500 dark:border-slate-700 dark:bg-slate-900"
        }`}
      >
        <Icon icon="tabler:upload" className="text-3xl text-emerald-700 dark:text-emerald-400" />
        <span>
          <span className="block text-sm font-semibold text-slate-800 dark:text-slate-200">
            Drag &amp; drop files here or{" "}
            <span className="text-emerald-700 dark:text-emerald-400">click to upload</span>
          </span>
          <span className="block text-xs text-slate-500">PDF, JPG, PNG (Max 8 MB per file)</span>
        </span>
      </button>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept="application/pdf,image/jpeg,image/png"
        className="hidden"
        onChange={(e) => {
          add(e.target.files);
          e.target.value = "";
        }}
      />
      <FieldError message={problem} />

      {files.length > 0 && (
        <ul className="mt-3 space-y-1.5">
          {files.map((file, index) => (
            <li
              key={`${file.name}-${file.size}`}
              className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-800"
            >
              <Icon
                icon={file.type === "application/pdf" ? "tabler:file-type-pdf" : "tabler:photo"}
                className="shrink-0 text-lg text-emerald-700 dark:text-emerald-400"
              />
              <span className="min-w-0 flex-1 truncate font-medium text-slate-800 dark:text-slate-200">
                {file.name}
              </span>
              <span className="shrink-0 text-xs text-slate-500">{formatSize(file.size)}</span>
              <button
                type="button"
                aria-label={`Remove ${file.name}`}
                onClick={() => onFilesChange(files.filter((_, i) => i !== index))}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-rose-600 dark:hover:bg-slate-800"
              >
                <Icon icon="tabler:x" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </ProfileCard>
  );
}

/* ---------------- Access & Other ---------------- */

export function AccessSection({
  employee,
  onChange,
  readonly,
  login,
}: SectionProps & {
  /** System access is set on the Login tab while adding; afterwards it only shows. */
  login?: { enabled: boolean; onChange?: (next: boolean) => void };
}) {
  return (
    <ProfileCard title="Access & Other" icon="tabler:settings" className="h-full">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Toggle
          label="System Access (Silvin)"
          hint={
            login?.onChange
              ? "Lets this employee sign in to Silvin. Set their login on the Login tab."
              : "Whether this employee can sign in to Silvin."
          }
          checked={login ? login.enabled : Boolean(employee.allow_login)}
          onChange={(v) => login?.onChange?.(v)}
          readonly={readonly || !login?.onChange}
        />
        <Toggle
          label="Attendance Tracking"
          checked={employee.attendance_tracking ?? true}
          onChange={(v) => onChange({ attendance_tracking: v })}
          readonly={readonly}
        />
        <Toggle
          label="Leave Eligibility"
          checked={employee.leave_eligible ?? true}
          onChange={(v) => onChange({ leave_eligible: v })}
          readonly={readonly}
        />
        <Toggle
          label="Payroll Processing"
          checked={employee.payroll_enabled ?? false}
          onChange={(v) => onChange({ payroll_enabled: v })}
          readonly={readonly}
        />
      </div>
    </ProfileCard>
  );
}

/* ---------------- Checks ---------------- */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Required fields of the General tab, keyed by field so each one can be highlighted. */
export function validateGeneral(e: Partial<Employee>): EmployeeErrors {
  const errors: EmployeeErrors = {};
  if (!e.first_name?.trim()) errors.first_name = "First name is required.";
  if (!e.last_name?.trim()) errors.last_name = "Last name is required.";
  if (!e.email?.trim()) errors.email = "Email is required.";
  else if (!EMAIL_RE.test(e.email.trim())) errors.email = "Enter a valid email address.";
  if (!e.job_status) errors.job_status = "Employment type is required.";
  if (!e.hire_date) errors.hire_date = "Joining date is required.";
  if (e.date_of_birth && e.hire_date && e.date_of_birth >= e.hire_date) {
    errors.date_of_birth = "Date of birth must be before the joining date.";
  }
  if (e.termination_date && e.hire_date && e.termination_date < e.hire_date) {
    errors.termination_date = "End date can't be before the joining date.";
  }
  if (!e.job_title?.trim()) errors.job_title = "Job title is required.";
  if (!e.department_id) errors.department_id = "Department is required.";
  if (e.basic_salary === undefined || e.basic_salary === null || Number.isNaN(e.basic_salary)) {
    errors.basic_salary = "Base salary is required.";
  } else if (e.basic_salary < 0) {
    errors.basic_salary = "Base salary can't be negative.";
  }
  return errors;
}

/** Defaults for a new employee. */
export const NEW_EMPLOYEE_DEFAULTS: Partial<Employee> = {
  status: "active",
  job_status: "full_time",
  contract_type: "permanent",
  probation_months: 3,
  salary_currency: "GBP",
  salary_frequency: "Yearly",
  attendance_tracking: true,
  leave_eligible: true,
  payroll_enabled: false,
};
