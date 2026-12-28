// app/components/portal/profile/MyProfile.tsx
// Employee Portal → My Profile: my own record. I keep my personal, contact, address and emergency details
// up to date myself; my name, date of birth, NI number and employment details are kept by HR.

"use client";

import { useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "sonner";
import useSWR from "swr";

import { DateField, SelectField, TextField } from "@/app/components/hr/employees/profile/profileUi";
import {
  cardClass,
  fetchData,
  primaryButtonClass,
  secondaryButtonClass,
  sendJson,
} from "@/app/components/hr/leaves/leaveUi";
import { formatLeaveDays } from "@/lib/hr/leave-days";
import { MY_EDITABLE_FIELDS, type MyDetails, type MyDetailsUpdate } from "@/types/profile";

import PortalPage from "../PortalPage";
import { useMyEmployee } from "../useMyEmployee";
import AccountCard from "./AccountCard";
import ProfileCompletionCard from "./ProfileCompletionCard";
import ProfileIdentityCard from "./ProfileIdentityCard";
import { PROFILE_TABS, isMine, profileCompletion, type ProfileField, type ProfileTab } from "./profileFields";

/** The same choices, plus the saved value when it isn't one of them (records brought over from the old system). */
function optionsWith(field: ProfileField, value: string) {
  const options = field.options ?? [];
  return !value || options.some((o) => o.value === value) ? options : [...options, { value, label: value }];
}

export default function MyProfile() {
  const { profile, linked } = useMyEmployee();
  const { data, error, mutate } = useSWR<MyDetails, Error>(linked ? "/api/me/profile" : null, fetchData<MyDetails>);
  const [tab, setTab] = useState<ProfileTab>("personal");
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<MyDetailsUpdate>({});
  const [saving, setSaving] = useState(false);

  const active = PROFILE_TABS.find((t) => t.id === tab) ?? PROFILE_TABS[0];

  const stopEditing = () => {
    setEditing(false);
    setDraft({});
  };

  const undo = async (previous: MyDetailsUpdate) => {
    try {
      await mutate(await sendJson<MyDetails>("/api/me/profile", "PUT", previous), { revalidate: false });
      toast.success("Your previous details are back");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not undo the change");
    }
  };

  const save = async () => {
    if (!data) return;
    const changed = MY_EDITABLE_FIELDS.filter((f) => draft[f] !== undefined && (draft[f] ?? "").trim() !== (data[f] ?? ""));
    if (changed.length === 0) return stopEditing();

    const previous: MyDetailsUpdate = Object.fromEntries(changed.map((f) => [f, data[f]]));

    setSaving(true);
    try {
      const saved = await sendJson<MyDetails>(
        "/api/me/profile",
        "PUT",
        Object.fromEntries(changed.map((f) => [f, draft[f]])),
      );
      await mutate(saved, { revalidate: false });
      stopEditing();
      toast.success("Your details are saved", { duration: 8000, action: { label: "Undo", onClick: () => void undo(previous) } });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save your details");
    } finally {
      setSaving(false);
    }
  };

  const renderField = (field: ProfileField) => {
    const { key } = field;
    const mine = isMine(key);
    const value = (mine ? draft[key] : undefined) ?? (mine && draft[key] === null ? "" : data?.[key]) ?? "";
    const props = {
      id: `my-${key}`,
      label: field.label,
      value,
      onChange: (v: string) => {
        if (mine) setDraft((d) => ({ ...d, [key]: v || null }));
      },
      readonly: !editing || !mine || saving,
    };

    if (field.type === "date") return <DateField key={key} {...props} />;
    if (field.options) return <SelectField key={key} {...props} placeholder="–" options={optionsWith(field, value)} />;
    return <TextField key={key} {...props} type={field.type === "email" ? "email" : "text"} />;
  };

  const hrKeeps = active.fields.filter((f) => !isMine(f.key));

  return (
    <div className="space-y-4">
      <PortalPage
        title="My Profile"
        icon="tabler:user"
        description="View and manage your personal, employment and contact information."
        actions={
          editing ? (
            <>
              <button type="button" onClick={stopEditing} disabled={saving} className={secondaryButtonClass}>
                Cancel
              </button>
              <button type="button" onClick={() => void save()} disabled={saving} className={primaryButtonClass}>
                <Icon icon={saving ? "tabler:loader-2" : "tabler:device-floppy"} className={saving ? "animate-spin" : ""} />
                {saving ? "Saving…" : "Save Changes"}
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={!data}
              onClick={() => {
                // Nothing on the Employment tab is theirs to change.
                if (tab === "employment") setTab("personal");
                setEditing(true);
              }}
              className={primaryButtonClass}
            >
              <Icon icon="tabler:pencil" />
              Edit Profile
            </button>
          )
        }
      >
        {error ? (
          <div className={`${cardClass} p-6 text-center text-sm text-rose-600`}>{error.message}</div>
        ) : !data ? (
          <div className={`${cardClass} h-96 animate-pulse`} />
        ) : (
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
            <ProfileIdentityCard
              name={profile?.employee?.name ?? ""}
              details={data}
              onPhotoSaved={() => void mutate()}
            />

            <div className="min-w-0 space-y-4">
              <section className={`${cardClass} min-w-0`}>
                <div role="tablist" aria-label="Profile sections" className="flex overflow-x-auto overflow-y-hidden border-b border-slate-200 px-2 dark:border-slate-800">
                  {PROFILE_TABS.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      role="tab"
                      aria-selected={t.id === tab}
                      onClick={() => setTab(t.id)}
                      className={`whitespace-nowrap border-b-2 px-4 py-3 text-sm font-semibold transition ${
                        t.id === tab
                          ? "border-emerald-700 text-emerald-800 dark:border-emerald-500 dark:text-emerald-300"
                          : "border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                <div role="tabpanel" aria-label={active.label} className="p-5">
                  <h2 className="mb-4 flex items-center gap-2 text-base font-bold text-slate-900 dark:text-slate-100">
                    <Icon icon={active.icon} className="text-xl text-emerald-700 dark:text-emerald-400" />
                    {active.title}
                  </h2>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    {active.fields.map(renderField)}
                    {tab === "employment" && (
                      <TextField
                        id="my-holidays"
                        label="Holidays a Year"
                        value={data.entitled_holidays === null ? "" : formatLeaveDays(data.entitled_holidays)}
                        onChange={() => undefined}
                        readonly
                      />
                    )}
                  </div>
                  {hrKeeps.length > 0 && (editing || tab === "employment") && (
                    <p className="mt-4 flex items-start gap-1.5 text-xs text-slate-500">
                      <Icon icon="tabler:lock" className="mt-0.5 shrink-0" />
                      {hrKeeps.length === active.fields.length
                        ? "HR keeps these details. Ask them if something needs changing."
                        : `HR keeps ${hrKeeps.map((f) => f.label).join(", ")}. Ask them if something needs changing.`}
                    </p>
                  )}
                </div>
              </section>

              <ProfileCompletionCard
                completion={profileCompletion(data)}
                onOpen={(next, mine) => {
                  setTab(next);
                  if (mine) setEditing(true);
                }}
              />
            </div>
          </div>
        )}
      </PortalPage>

      {profile && <AccountCard profile={profile} />}
    </div>
  );
}
