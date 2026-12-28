// app/components/hr/employees/EmployeeRecord.tsx

"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Icon } from "@iconify/react";

import type {
  Employee,
  EmployeeAddress,
  EmployeeContact,
  EmployeePayload,
} from "@/types/hr/employee";

import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import EmployeeDetailHeader from "./EmployeeDetailHeader";

import EmployeeGeneralTab from "./tabs/EmployeeGeneralTab";
import EmployeeContactTab from "./tabs/EmployeeContactsTab";
import EmployeePersonalTab from "./tabs/EmployeePersonalTab";
import EmployeeSalaryTab from "./tabs/EmployeeSalaryTab";
import EmployeeAccessTab, { type EmployeeAccessState } from "./tabs/EmployeeAccessTab";
import EmployeeLoginCard, { type LoginCan } from "./EmployeeLoginCard";
import EmployeeBenefitsPanel from "./profile/EmployeeBenefitsPanel";
import { NEW_EMPLOYEE_DEFAULTS, validateGeneral } from "./profile/EmployeeFormSections";
import { EmployeeFormLook, employeeFullName } from "./profile/profileUi";
import { GeneralConfirmModal } from "@/app/components/shared/modals/GeneralConfirmModal";
import NotesTab, { EMPLOYEE_NOTE_CATEGORIES } from "@/app/components/shared/NotesTab";
import AttachmentsTab from "@/app/components/shared/AttachmentsTab";
import { usePermissions } from "@/lib/hooks/usePermissions";
import { useUploadThing } from "@/lib/uploadthing";
import type { EmployeeBenefitInput } from "@/types/hr/employee-profile";
import type { RbacUser } from "@/types/rbac";

type Props = {
  /** Empty string ("") opens the record in create mode. */
  id: string;
  slug: string;
  isReadonly?: boolean;
  /** Open an existing record straight in edit mode (the /edit route). */
  initialMode?: "view" | "edit";
};

type EmployeeRecordResponse = {
  employee: Partial<Employee>;
  contacts?: EmployeeContact[];
  addresses?: EmployeeAddress[];
};

type AccessState = EmployeeAccessState;

const ALL_TABS = [
  { id: "general", label: "General", icon: "tabler:id-badge-2" },
  { id: "contact", label: "Contact", icon: "tabler:address-book" },
  { id: "personal", label: "Personal", icon: "tabler:user" },
  { id: "salary", label: "Salary, Holidays & Pensions", icon: "tabler:cash" },
  { id: "benefits", label: "Benefits", icon: "tabler:gift" },
  { id: "access", label: "Login", icon: "tabler:lock-access" },
  { id: "notes", label: "Notes", icon: "tabler:notes" },
  { id: "attachments", label: "Attachments", icon: "tabler:paperclip" },
] as const;

type TabId = (typeof ALL_TABS)[number]["id"];

/** Which tab a validation key belongs to. */
const ERROR_TAB: Record<string, TabId> = {
  first_name: "general",
  last_name: "general",
  email: "general",
  date_of_birth: "general",
  job_status: "general",
  hire_date: "general",
  termination_date: "general",
  job_title: "general",
  department_id: "general",
  basic_salary: "salary",
  photo: "general",
  access_email: "access",
  access_password: "access",
};

const NEW_EMPLOYEE: Partial<Employee> = NEW_EMPLOYEE_DEFAULTS;

export default function EmployeeRecord({
  id,
  slug,
  isReadonly: isReadonlyProp = false,
  initialMode = "view",
}: Props) {
  const router = useRouter();
  const isNew = !id;
  const { can, ready: permsReady } = usePermissions();

  const [activeTab, setActiveTab] = useState<TabId>("general");
  const [isEditing, setIsEditing] = useState(
    isNew || (initialMode === "edit" && !isReadonlyProp),
  );
  const effectiveReadonly = isReadonlyProp || !isEditing;
  /* Notes and attachments: anyone who may edit employees, whether or not the record is in edit mode */
  const notesReadonly = isReadonlyProp || (permsReady && !can("employees.edit"));

  const [employee, setEmployee] = useState<Partial<Employee>>(
    isNew ? { ...NEW_EMPLOYEE } : {},
  );
  const [contacts, setContacts] = useState<EmployeeContact[]>([]);
  const [addresses, setAddresses] = useState<EmployeeAddress[]>([]);
  const [access, setAccess] = useState<AccessState>({
    enable_login: false,
    email: "",
    password: "",
    role_ids: [],
  });

  // The employee's login (from the Login card), to offer blocking it too
  // when the employee is set to inactive.
  const [login, setLogin] = useState<{ user: RbacUser | null; can: LoginCan } | null>(null);
  const [loginRefresh, setLoginRefresh] = useState(0);
  const [askBlockLogin, setAskBlockLogin] = useState(false);
  const [blockingLogin, setBlockingLogin] = useState(false);

  // Saved snapshots for Cancel.
  const [initialEmployee, setInitialEmployee] = useState<Partial<Employee>>({});
  const [initialContacts, setInitialContacts] = useState<EmployeeContact[]>([]);
  const [initialAddresses, setInitialAddresses] = useState<EmployeeAddress[]>(
    [],
  );

  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);

  /* The Login tab is only for creating a new employee, by people who may create logins */
  const canCreateLogin = permsReady && can("hr_roles.create");
  /* Login is set up while adding; notes and attachments need a saved employee (as in Parties). */
  const tabs = ALL_TABS.filter((tab) => {
    if (tab.id === "access") return isNew && canCreateLogin;
    if (tab.id === "notes" || tab.id === "attachments") return !isNew;
    return true;
  });

  const blockLogin = async () => {
    if (!login?.user) return;
    try {
      setBlockingLogin(true);
      const res = await fetch(`/api/setup/users/${login.user.id}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "inactive" }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Could not block the login.");
      toast.success("Login blocked as well.");
      setLoginRefresh((n) => n + 1);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not block the login.");
    } finally {
      setBlockingLogin(false);
      setAskBlockLogin(false);
    }
  };

  /** Employee went inactive while their login can still sign in: ask. */
  const offerBlockLogin = (previous?: string, next?: string) => {
    if (previous === "active" && next && next !== "active" && login?.user?.status === "active" && login.can.edit) {
      setAskBlockLogin(true);
    }
  };

  /* Picked on the General / Benefits tabs, sent once the record is saved */
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [draftBenefits, setDraftBenefits] = useState<EmployeeBenefitInput[]>([]);

  const { startUpload: startPhotoUpload } = useUploadThing("employeePhoto");

  /* Free the photo preview when it changes or the page closes */
  useEffect(() => {
    return () => {
      if (photoPreview) URL.revokeObjectURL(photoPreview);
    };
  }, [photoPreview]);

  const pickPhoto = (file: File | null, problem?: string) => {
    setFormErrors((prev) => {
      const next = { ...prev };
      if (problem) next.photo = problem;
      else delete next.photo;
      return next;
    });
    if (problem) return;
    setPhotoFile(file);
    setPhotoPreview(file ? URL.createObjectURL(file) : null);
    if (!file) setEmployee((prev) => ({ ...prev, photo_url: "" }));
  };

  /** The photo goes up after the record is saved; a failed upload doesn't undo the save.
      (Files are added on the Attachments tab once the employee is saved.) */
  const uploadExtras = async (employeeId: string): Promise<{ problems: string[]; photoUrl?: string }> => {
    const problems: string[] = [];
    let photoUrl: string | undefined;

    if (photoFile) {
      try {
        const result = await startPhotoUpload([photoFile], { employeeId });
        photoUrl = result?.[0]?.serverData?.photoUrl;
        if (!photoUrl) throw new Error("No photo saved");
      } catch {
        problems.push("the photo");
      }
    }

    setPhotoFile(null);
    setPhotoPreview(null);
    return { problems, photoUrl };
  };

  const warnUploads = (problems: string[]) => {
    if (problems.length) {
      toast.warning(`Saved, but ${problems.join(" and ")} could not be uploaded. Please try again.`);
    }
  };

  useEffect(() => {
    if (!id) return;

    let cancelled = false;

    async function loadEmployee() {
      setLoading(true);

      try {
        const res = await fetch(`/api/hr/employees/${id}`);

        if (!res.ok) {
          throw new Error("Failed to load employee record.");
        }

        const data: EmployeeRecordResponse = await res.json();

        if (cancelled) return;

        const loadedEmployee = data.employee ?? {};
        const loadedContacts = data.contacts ?? [];
        const loadedAddresses = data.addresses ?? [];

        setEmployee(loadedEmployee);
        setContacts(loadedContacts);
        setAddresses(loadedAddresses);

        setInitialEmployee(loadedEmployee);
        setInitialContacts(loadedContacts);
        setInitialAddresses(loadedAddresses);
      } catch (error) {
        if (!cancelled) {
          toast.error(
            error instanceof Error ? error.message : "Failed to load employee.",
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    loadEmployee();

    return () => {
      cancelled = true;
    };
  }, [id]);

  const validate = (): boolean => {
    const errors: Record<string, string> = {};

    for (const [key, message] of Object.entries(validateGeneral(employee))) {
      if (message) errors[key] = message;
    }
    if (isNew && access.enable_login && canCreateLogin) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(access.email.trim())) {
        errors.access_email = "Enter a valid login email.";
      }
      if (access.password.length < 8) {
        errors.access_password = "Temporary password must be at least 8 characters.";
      }
    }

    setFormErrors(errors);

    const first = Object.keys(errors)[0];
    if (first) {
      setActiveTab(ERROR_TAB[first] ?? "general");
      return false;
    }
    return true;
  };

  const handleSave = async () => {
    if (effectiveReadonly || saving) return;
    if (!validate()) return;

    /* A missing or broken API answers with a page, not JSON */
    const readReply = async (res: Response): Promise<Record<string, unknown>> =>
      res.json().catch(() => ({
        error: res.status === 404 ? "The employee service isn't available yet." : "Something went wrong.",
      }));

    try {
      setSaving(true);

      /* ---------- Create ---------- */
      if (isNew) {
        const payload: EmployeePayload = {
          employee: employee as Employee,
          contacts,
          addresses,
          benefits: draftBenefits,
          access: access.enable_login && canCreateLogin ? access : undefined,
        };

        const res = await fetch("/api/hr/employees", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });

        const result = await readReply(res);

        if (!res.ok) {
          throw new Error(String(result.error || "Failed to create employee."));
        }

        const nested = (key: string) => {
          const value = result[key];
          return value && typeof value === "object" && "id" in value ? String(value.id) : "";
        };
        const newId = (typeof result.id === "string" ? result.id : "") || nested("employee") || nested("data");

        warnUploads(newId ? (await uploadExtras(newId)).problems : []);
        toast.success(`${employeeFullName(employee)} has been created.`);

        router.replace(
          newId ? `/${slug}/hr/employees/${newId}` : `/${slug}/hr/employees`,
        );
        return;
      }

      /* ---------- Update ---------- */
      const res = await fetch(`/api/hr/employees/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          employee,
          contacts,
          addresses,
        }),
      });

      const result = (await readReply(res)) as {
        error?: string;
        employee?: Partial<Employee>;
        contacts?: EmployeeContact[];
        addresses?: EmployeeAddress[];
      };

      if (!res.ok) {
        throw new Error(result.error || "Failed to save employee.");
      }

      const previousStatus = initialEmployee.status;
      const uploaded = await uploadExtras(id);
      warnUploads(uploaded.problems);

      // Prefer the canonical employee returned by the API.
      const savedEmployee = {
        ...(result.employee ?? employee),
        ...(uploaded.photoUrl ? { photo_url: uploaded.photoUrl } : {}),
      };
      const savedContacts = result.contacts ?? contacts;
      const savedAddresses = result.addresses ?? addresses;

      setEmployee(savedEmployee);
      setContacts(savedContacts);
      setAddresses(savedAddresses);

      setInitialEmployee(savedEmployee);
      setInitialContacts(savedContacts);
      setInitialAddresses(savedAddresses);

      setFormErrors({});
      setIsEditing(false);
      toast.success("Employee record saved successfully.");
      offerBlockLogin(previousStatus, savedEmployee.status);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to save employee record.";
      setFormErrors({ global: message });
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = () => {
    setFormErrors({});
    setPhotoFile(null);
    setPhotoPreview(null);

    if (isNew) {
      router.back();
      return;
    }

    setEmployee({ ...initialEmployee });
    setContacts([...initialContacts]);
    setAddresses([...initialAddresses]);
    setIsEditing(false);
  };

  if (loading) {
    return (
      <div className="animate-pulse space-y-4 p-6">
        <div className="h-8 w-1/4 rounded bg-slate-200 dark:bg-slate-800" />
        <div className="h-20 rounded-xl bg-slate-200 dark:bg-slate-800" />
        <div className="h-64 rounded-xl bg-slate-100 dark:bg-slate-900" />
      </div>
    );
  }

  if (!isNew && !employee.id) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center dark:border-slate-800 dark:bg-[#11161D]">
        <Icon icon="tabler:user-off" className="mx-auto mb-2 text-4xl text-slate-300" />
        <h2 className="font-semibold">Employee not found</h2>
        <p className="mt-1 text-sm text-slate-500">
          This employee record is unavailable.
        </p>
        <button
          type="button"
          onClick={() => router.push(`/${slug}/hr/employees`)}
          className="mt-4 inline-flex h-9 items-center gap-2 rounded-lg border border-slate-300 px-3 text-sm font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
        >
          <Icon icon="lucide:arrow-left" />
          Back to employees
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Breadcrumbs
        items={[
          { label: "Employees", href: `/${slug}/hr/employees` },
          {
            label: isNew
              ? "New Employee"
              : employee.employee_code || employee.id || "",
          },
        ]}
      />

      <EmployeeDetailHeader
        employee={employee}
        onEmployeeUpdated={(updatedEmployee) => {
          offerBlockLogin(employee.status, updatedEmployee.status);
          setEmployee((prev) => ({ ...prev, ...updatedEmployee }));
          setInitialEmployee((prev) => ({ ...prev, ...updatedEmployee }));
        }}
        canEdit={!isReadonlyProp}
        isEditing={!isReadonlyProp && isEditing}
        saving={saving}
        onEdit={() => setIsEditing(true)}
        onSave={() => void handleSave()}
        onCancelEdit={handleCancel}
        onClose={() => router.push(`/${slug}/hr/employees`)}
      />

      <EmployeeFormLook>
      {/* Tab area: same container and tab headings as the Items form; cards in the Prospects look */}
      <div className="rounded-2xl border border-slate-100 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        {Object.keys(formErrors).length > 0 && (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 p-4 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-400">
            <p className="font-semibold mb-1">
              Please fix the following before saving:
            </p>
            <ul className="list-disc pl-5 space-y-0.5 text-xs">
              {Object.entries(formErrors).map(([key, message]) => (
                <li key={key}>{message}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Tab headings: same design as the Items form tabs */}
        <div className="flex flex-wrap gap-1 border-b border-slate-200 pb-px dark:border-slate-800">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            const hasError = Object.keys(formErrors).some(
              (key) => ERROR_TAB[key] === tab.id,
            );
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`-mb-px flex items-center gap-1.5 border-b-2 px-4 py-2.5 text-xs font-medium transition-all ${
                  active
                    ? "border-emerald-600 font-semibold text-emerald-600"
                    : "border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                }`}
              >
                <Icon
                  icon={tab.icon}
                  className={`h-4 w-4 ${active ? "text-emerald-600" : "text-slate-400"}`}
                />
                {tab.label}
                {hasError && (
                  <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" />
                )}
              </button>
            );
          })}
        </div>

        <div className="min-h-[350px] py-2 pt-6">
          {activeTab === "general" && (
            <EmployeeGeneralTab
              employee={employee}
              setEmployee={setEmployee}
              isReadonly={effectiveReadonly}
              isNew={isNew}
              errors={formErrors}
              photoPreview={photoPreview}
              onPhotoPick={pickPhoto}
              login={
                isNew
                  ? {
                      enabled: access.enable_login,
                      onChange: canCreateLogin
                        ? (on) => {
                            setAccess((a) => ({
                              ...a,
                              enable_login: on,
                              email: a.email || employee.work_email || employee.email || "",
                            }));
                            if (on) toast.info("Set the sign-in email, password and roles on the Login tab.");
                          }
                        : undefined,
                    }
                  : undefined
              }
              loginSlot={
                !isNew && employee.id ? (
                  <EmployeeLoginCard
                    employeeId={String(employee.id)}
                    employeeName={employeeFullName(employee)}
                    employeeEmail={employee.work_email || employee.email || null}
                    slug={slug}
                    refreshKey={loginRefresh}
                    onLoaded={(user, loginCan) => setLogin({ user, can: loginCan })}
                  />
                ) : null
              }
            />
          )}

          {activeTab === "contact" && (
            <EmployeeContactTab
              employee={employee}
              setEmployee={setEmployee}
              isReadonly={effectiveReadonly}
            />
          )}

          {activeTab === "personal" && (
            <EmployeePersonalTab
              employee={employee}
              setEmployee={setEmployee}
              isReadonly={effectiveReadonly}
            />
          )}

          {activeTab === "salary" && (
            <EmployeeSalaryTab
              employee={employee}
              setEmployee={setEmployee}
              isReadonly={effectiveReadonly}
            />
          )}

          {activeTab === "benefits" && (
            <EmployeeBenefitsPanel
              employeeId={isNew ? "" : id}
              employeeName={employeeFullName(employee)}
              currency={employee.salary_currency || "GBP"}
              canEdit={!isReadonlyProp && can(isNew ? "employees.create" : "employees.edit")}
              draftBenefits={draftBenefits}
              onDraftChange={setDraftBenefits}
            />
          )}

          {activeTab === "access" && isNew && (
            <EmployeeAccessTab
              access={access}
              setAccess={setAccess}
              suggestedEmail={employee.work_email || employee.email || ""}
              isReadonly={effectiveReadonly}
            />
          )}

          {/* Shared with Parties (customers, suppliers, CRM) */}
          {activeTab === "notes" && !isNew && (
            /* Notes are saved on their own: add and change them without editing the record */
            <NotesTab
              module="employee"
              recordId={id}
              readonly={notesReadonly}
              errors={formErrors}
              categories={EMPLOYEE_NOTE_CATEGORIES}
            />
          )}

          {activeTab === "attachments" && !isNew && (
            /* Upload and file list side by side, like the Parties; uploads don't need edit mode */
            <AttachmentsTab
              module="employee"
              recordId={id}
              readonly={notesReadonly}
              sideBySide
            />
          )}
        </div>
      </div>
      </EmployeeFormLook>

      <GeneralConfirmModal
        isOpen={askBlockLogin}
        title="Block their login too?"
        message={`${
          employee.display_name || [employee.first_name, employee.last_name].filter(Boolean).join(" ") || "This employee"
        } can still sign in. Block the login as well? You can allow it again later.`}
        loading={blockingLogin}
        onCancel={() => setAskBlockLogin(false)}
        onConfirm={() => void blockLogin()}
      />
    </div>
  );
}

/* "use client";
import { useEffect, useState } from "react";

import {
  Employee,
  EmployeeAddress,
  EmployeeContact,
} from "@/types/hr/employee";

import EmployeeGeneralTab from "./tabs/EmployeeGeneralTab";
import EmployeeContactsTab from "./tabs/EmployeeContactsTab";
import EmployeeAddressesTab from "./tabs/EmployeeAddressesTab";
import EmployeeAccessTab from "./tabs/EmployeeAccessTab";
import { Button } from "@/components/ui/button";

type Props = {
  id: string;
  slug: string;
  isReadonly?: boolean;
};

type EmployeeRecordResponse = {
  employee: Partial<Employee>;
  contacts: EmployeeContact[];
  addresses: EmployeeAddress[];
};

export default function EmployeeRecord({
  id,
  slug,
  isReadonly: isReadonlyProp = false,
}: Props) {
  const [activeTab, setActiveTab] = useState("general");
  const [isEditing, setIsEditing] = useState(false);

  const effectiveReadonly = isReadonlyProp || !isEditing;

  const [access, setAccess] = useState({
    enable_login: false,
    email: "",
    password: "",
    role: "",
  });

  const [employee, setEmployee] = useState<Partial<Employee>>({});
  const [contacts, setContacts] = useState<EmployeeContact[]>([]);
  const [addresses, setAddresses] = useState<EmployeeAddress[]>([]);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        setErrorMessage(null);
        const res = await fetch(`/api/hr/employees/${id}`);
        if (!res.ok) throw new Error("Failed to fetch employee record data.");

        const json: EmployeeRecordResponse = await res.json();
        // Defensive Fix: fall back to empty object/array if api returns missing keys
        setEmployee(json.employee || {});
        setContacts(json.contacts || []);
        setAddresses(json.addresses || []);
      } catch (err) {
        const dbError = err as { code?: string; message?: string };
        console.error(dbError);
        setErrorMessage(
          dbError.message || "An error occurred while loading the record.",
        );
      } finally {
        setLoading(false);
      }
    };

    load();
  }, [id]);

  const handleSave = async () => {
    if (!employee) return;
    try {
      setSaving(true);
      setErrorMessage(null);
      setSuccessMessage(null);

      const res = await fetch(`/api/hr/employees/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ employee, contacts, addresses }),
      });

      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to update record.");

      setSuccessMessage("Employee file saved and synchronized successfully.");
      setTimeout(() => setSuccessMessage(null), 5000);
    } catch (err) {
      const dbError = err as { code?: string; message?: string };
      console.error(dbError);
      setErrorMessage(
        dbError.message ||
          "An unexpected error occurred during save operations.",
      );
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="w-full space-y-4 p-6 animate-pulse">
        <div className="h-8 bg-slate-200 rounded w-1/4"></div>
        <div className="h-12 bg-slate-200 rounded-lg w-full"></div>
        <div className="h-64 bg-slate-100 rounded-xl w-full"></div>
      </div>
    );
  }

  // Safe Check: Fixed the 'undefined' read runtime crash
  if (!employee || !employee.id) {
    return (
      <div className="p-8 max-w-lg mx-auto text-center border border-slate-200 bg-white shadow-sm rounded-xl my-12">
        <div className="text-red-500 text-4xl mb-3">⚠️</div>
        <h3 className="text-lg font-semibold text-slate-800">
          Record Not Available
        </h3>
        <p className="text-xs text-slate-500 mt-1">
          The specified employee could not be found or has been archived.
        </p>
      </div>
    );
  }

  const tabs = [
    { id: "general", label: "General Info" },
    { id: "access", label: "Access & Security" },
    { id: "contacts", label: "Emergency Contacts" },
    { id: "addresses", label: "Addresses" },
  ];

  return (
    <div className="space-y-6 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl shadow-sm p-6">

      {successMessage && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded-lg shadow-sm flex items-center gap-2">
          <span>✅</span> {successMessage}
        </div>
      )}
      {errorMessage && (
        <div className="p-4 bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-lg shadow-sm flex items-center gap-2">
          <span>⚠️</span> {errorMessage}
        </div>
      )}



      <div className="border-b border-slate-200 dark:border-slate-800 rounded-xl p-6 shadow-sm flex items-center justify-between">
        <div>
          <span className="text-xs capitalize tracking-wider font-semibold text-blue-600 bg-blue-50 px-2.5 py-1 rounded-md">
            HR Module
          </span>
          <h1 className="text-2xl font-bold mt-2">
            {employee.first_name} {employee.last_name}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            ID Reference: {employee.id}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {" "}

          <Button
            type="button"
            onClick={handleSave}
            disabled={saving}
            variant="save"
          >
            {saving ? "saving..." : "Save"}
          </Button>
        </div>
      </div>


      <div className="border-b border-slate-200 dark:border-slate-800 rounded-xl shadow-sm overflow-hidden">
        <div className="flex gap-1 border-b border-slate-200 dark:border-slate-800 pb-px flex-wrap">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`capitalize px-4 py-2.5 text-xs font-medium transition-all border-b-2 -mb-px flex items-center gap-2 ${
                activeTab === tab.id
                  ? "border-blue-600 text-blue-600 font-semibold"
                  : "border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>


        <div className="p-6  min-h-[350px]">
          {activeTab === "general" && (
            <EmployeeGeneralTab employee={employee} setEmployee={setEmployee} />
          )}
          {activeTab === "access" && (
            <EmployeeAccessTab access={access} setAccess={setAccess} />
          )}
          {activeTab === "contacts" && (
            <EmployeeContactsTab
              contacts={contacts}
              setContacts={setContacts}
            />
          )}
          {activeTab === "addresses" && (
            <EmployeeAddressesTab
              addresses={addresses}
              setAddresses={setAddresses}
            />
          )}
        </div>
      </div>
    </div>
  );
} */
