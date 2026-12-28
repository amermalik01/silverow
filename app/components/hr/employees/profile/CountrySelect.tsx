// app/components/hr/employees/profile/CountrySelect.tsx
//
// Country list of the Parties module (Setup › Master › Countries, the same data and cache as
// MasterDropdown type="Country"), for an employee's Country and Nationality.
//
// The employee record keeps the country's NAME ("United Kingdom"), as it always has, so
// existing records still match. A saved value that is not in the list (e.g. an older
// nationality such as "British") is kept and shown, so opening a record never changes it.

"use client";

import { Icon } from "@iconify/react";

import { useMaster } from "@/lib/hooks/useMaster";

import { lookSelectClass } from "../employeeLook";

type Props = {
  id?: string;
  value: string | undefined | null;
  onChange: (value: string) => void;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
  "aria-label"?: string;
  invalid?: boolean;
};

export default function CountrySelect({
  id,
  value,
  onChange,
  disabled,
  placeholder = "Select country",
  className = lookSelectClass,
  invalid,
  ...rest
}: Props) {
  const countries = useMaster("Country");
  const current = String(value ?? "").trim();
  const known = !current || countries.some((c) => c.name.toLowerCase() === current.toLowerCase());

  return (
    <div className="relative min-w-0">
      <select
        id={id}
        aria-label={rest["aria-label"]}
        aria-invalid={invalid || undefined}
        value={known ? (countries.find((c) => c.name.toLowerCase() === current.toLowerCase())?.name ?? "") : current}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        className={`${className} appearance-none truncate ${invalid ? "border-rose-400" : ""}`}
      >
        <option value="">{countries.length ? placeholder : current && !known ? placeholder : "Loading countries…"}</option>
        {!known && <option value={current}>{current}</option>}
        {countries.map((country) => (
          <option key={country.id} value={country.name}>
            {country.name}
          </option>
        ))}
      </select>
      <Icon
        icon="tabler:chevron-down"
        className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500"
      />
    </div>
  );
}
