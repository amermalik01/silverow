// app/components/hr/employees/tabs/EmployeeGeneralTab.tsx
//
// General tab of the employee record: Basic Information, Employment Details, Job & Reporting,
// and Access & Other beside Login & Access. Pay is on the Salary tab and files on the Attachments
// tab. Read-only until the record is in edit mode.

"use client";

import { type Dispatch, type ReactNode, type SetStateAction } from "react";

import type { Employee } from "@/types/hr/employee";

import {
  AccessSection,
  BasicInfoSection,
  EmploymentSection,
  JobSection,
  type EmployeeErrors,
} from "../profile/EmployeeFormSections";
import { useEmployeeLookups } from "../profile/useEmployeeLookups";

type Props = {
  employee: Partial<Employee>;
  setEmployee: Dispatch<SetStateAction<Partial<Employee>>>;
  isReadonly?: boolean;
  isNew?: boolean;
  errors?: EmployeeErrors;
  /** Photo picked but not uploaded yet (uploaded when the record is saved). */
  photoPreview?: string | null;
  onPhotoPick?: (file: File | null, problem?: string) => void;
  /** While adding, System Access follows the Login tab. */
  login?: { enabled: boolean; onChange?: (next: boolean) => void };
  /** The employee's Login card (existing employees only). */
  loginSlot?: ReactNode;
};

export default function EmployeeGeneralTab({
  employee,
  setEmployee,
  isReadonly = false,
  isNew = false,
  errors = {},
  photoPreview,
  onPhotoPick,
  login,
  loginSlot,
}: Props) {
  const lookups = useEmployeeLookups();
  const change = (patch: Partial<Employee>) => setEmployee((prev) => ({ ...prev, ...patch }));
  const section = { employee, onChange: change, readonly: isReadonly, errors };

  return (
    <div className="space-y-4">
      <BasicInfoSection
        {...section}
        photoPreview={photoPreview}
        onPhotoPick={isReadonly ? undefined : onPhotoPick}
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <EmploymentSection {...section} isNew={isNew} />
        <JobSection {...section} lookups={lookups} />
      </div>

      {/* Access & Other beside Login & Access (Compensation is on the Salary tab, files on Attachments) */}
      <div className={`grid grid-cols-1 items-stretch gap-4 ${loginSlot ? "lg:grid-cols-2" : ""}`}>
        <AccessSection {...section} login={login} />
        {loginSlot}
      </div>
    </div>
  );
}
