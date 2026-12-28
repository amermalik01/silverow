// app/components/hr/employees/tabs/EmployeeGeneralTab.tsx
//
// General tab of the employee record: Basic Information, Employment Details, Job & Reporting,
// Compensation, Documents and Access & Other. Read-only until the record is in edit mode.

"use client";

import { type Dispatch, type ReactNode, type SetStateAction } from "react";

import type { Employee } from "@/types/hr/employee";

import {
  AccessSection,
  BasicInfoSection,
  CompensationSection,
  DocumentsSection,
  EmploymentSection,
  JobSection,
  type EmployeeErrors,
} from "../profile/EmployeeFormSections";
import EmployeeDocumentList from "../profile/EmployeeDocumentList";
import { ProfileCard } from "../profile/profileUi";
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
  /** Documents picked but not uploaded yet (uploaded when the record is saved). */
  documents?: File[];
  onDocumentsChange?: (files: File[]) => void;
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
  documents = [],
  onDocumentsChange,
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

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <CompensationSection {...section} />

        {!isReadonly && onDocumentsChange ? (
          <div className="space-y-3">
            <DocumentsSection files={documents} onFilesChange={onDocumentsChange} />
            {employee.id && (
              <ProfileCard title="Already on file" icon="tabler:paperclip">
                <EmployeeDocumentList employeeId={employee.id} emptyText="None yet." />
              </ProfileCard>
            )}
          </div>
        ) : (
          <ProfileCard title="Documents" icon="tabler:paperclip">
            {employee.id ? (
              <EmployeeDocumentList employeeId={employee.id} emptyText="No documents yet." />
            ) : (
              <p className="text-sm text-slate-500">No documents yet.</p>
            )}
          </ProfileCard>
        )}
      </div>

      <AccessSection {...section} login={login} />

      {loginSlot}
    </div>
  );
}
