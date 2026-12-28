// app/components/hr/employees/tabs/EmployeeContactsTab.tsx
//
// Contact tab: address (country from the Parties country list), direct telephones and
// communication channels. Phone, email and social fields follow the Prospects email field:
// label beside the field, an emerald icon inside it.

"use client";

import { type Dispatch, type SetStateAction } from "react";

import type { Employee } from "@/types/hr/employee";

import CountrySelect from "../profile/CountrySelect";
import { lookSelectClass } from "../employeeLook";
import { FormField, Section, fieldRowClass, inputClass, labelClass } from "./employeeFormKit";

type Props = {
  employee: Partial<Employee>;
  setEmployee: Dispatch<SetStateAction<Partial<Employee>>>;
  isReadonly?: boolean;
};

export default function EmployeeContactTab({ employee, setEmployee, isReadonly = false }: Props) {
  const updateText = (key: keyof Employee, value: string) => {
    setEmployee((previous) => ({ ...previous, [key]: value }));
  };

  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
      {/* Left: address and telephones */}
      <div className="space-y-4">
        <Section title="Address Details" description="Primary residential or mailing address.">
          <FormField
            label="Address Line 1"
            value={employee.address_line_1}
            onChange={(value) => updateText("address_line_1", value)}
            disabled={isReadonly}
            placeholder="Street address, P.O. box"
          />
          <FormField
            label="Address Line 2"
            value={employee.address_line_2}
            onChange={(value) => updateText("address_line_2", value)}
            disabled={isReadonly}
            placeholder="Apartment, suite, unit, building"
          />
          <div className={fieldRowClass}>
            <label className={labelClass}>City &amp; County</label>
            <div className="grid min-w-0 grid-cols-2 gap-2 sm:col-span-2">
              <input
                type="text"
                value={employee.city ?? ""}
                onChange={(e) => updateText("city", e.target.value)}
                disabled={isReadonly}
                placeholder={isReadonly ? "" : "City"}
                className={inputClass}
              />
              <input
                type="text"
                value={employee.county ?? ""}
                onChange={(e) => updateText("county", e.target.value)}
                disabled={isReadonly}
                placeholder={isReadonly ? "" : "County"}
                className={inputClass}
              />
            </div>
          </div>
          <div className={fieldRowClass}>
            <label className={labelClass}>Postcode &amp; Country</label>
            <div className="grid min-w-0 grid-cols-2 gap-2 sm:col-span-2">
              <input
                type="text"
                value={employee.postcode ?? ""}
                onChange={(e) => updateText("postcode", e.target.value)}
                disabled={isReadonly}
                placeholder={isReadonly ? "" : "Postcode"}
                className={inputClass}
              />
              <CountrySelect
                aria-label="Country"
                value={employee.country}
                onChange={(value) => updateText("country", value)}
                disabled={isReadonly}
                placeholder="Country"
                className={lookSelectClass}
              />
            </div>
          </div>
        </Section>

        <Section title="Direct Telephones" description="Landlines and direct lines.">
          <FormField
            label="Work Telephone"
            type="tel"
            icon="lucide:phone"
            value={employee.work_telephone}
            onChange={(value) => updateText("work_telephone", value)}
            disabled={isReadonly}
            placeholder="Work extension or direct line"
          />
          <FormField
            label="Home Telephone"
            type="tel"
            icon="lucide:phone"
            value={employee.home_telephone}
            onChange={(value) => updateText("home_telephone", value)}
            disabled={isReadonly}
            placeholder="Home landline number"
          />
        </Section>
      </div>

      {/* Right: mobile, emails and social media */}
      <div className="space-y-4">
        <Section title="Communication Channels" description="Direct mobile, emails, and professional networks.">
          <FormField
            label="Mobile"
            type="tel"
            icon="lucide:smartphone"
            value={employee.mobile}
            onChange={(value) => updateText("mobile", value)}
            disabled={isReadonly}
            placeholder="Mobile phone number"
          />
          <FormField
            label="Personal Email"
            type="email"
            icon="lucide:mail"
            value={employee.personal_email}
            onChange={(value) => updateText("personal_email", value)}
            disabled={isReadonly}
            placeholder="personal@example.com"
          />
          <FormField
            label="Work Email"
            type="email"
            icon="lucide:mail"
            value={employee.work_email}
            onChange={(value) => updateText("work_email", value)}
            disabled={isReadonly}
            placeholder="employee@company.com"
          />
          <FormField
            label="LinkedIn"
            icon="lucide:linkedin"
            value={employee.linkedin}
            onChange={(value) => updateText("linkedin", value)}
            disabled={isReadonly}
            placeholder="linkedin.com/in/profile"
          />
        </Section>
      </div>
    </div>
  );
}
