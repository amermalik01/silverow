// app/components/crm/prospects/components/ProspectActivityTimeline.tsx

"use client";

import { useEffect, useState } from "react";
import type { ProspectActivity } from "@/types/prospect";
import { Icon } from "@iconify/react";
import ProspectAccordionItem, {
  ProspectAccordionToolbar,
} from "./ProspectAccordionItem";

type Props = {
  prospectId: string;
  initialActivities: ProspectActivity[];
  onAddActivity: () => void;
  onRefresh: () => Promise<void>;
  readOnly?: boolean;
};

const activityStyles: Record<
  string,
  { icon: string; tone: string; badge: string }
> = {
  Email: {
    icon: "lucide:mail",
    tone: "bg-sky-100 text-sky-700 dark:bg-sky-950/60 dark:text-sky-400",
    badge: "bg-sky-50 text-sky-700 ring-sky-600/20 dark:bg-sky-950/50 dark:text-sky-300",
  },
  Call: {
    icon: "lucide:phone",
    tone: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400",
    badge: "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-950/50 dark:text-emerald-300",
  },
  Meeting: {
    icon: "lucide:calendar-clock",
    tone: "bg-violet-100 text-violet-700 dark:bg-violet-950/60 dark:text-violet-400",
    badge: "bg-violet-50 text-violet-700 ring-violet-600/20 dark:bg-violet-950/50 dark:text-violet-300",
  },
  Task: {
    icon: "lucide:list-checks",
    tone: "bg-orange-100 text-orange-700 dark:bg-orange-950/60 dark:text-orange-400",
    badge: "bg-orange-50 text-orange-700 ring-orange-600/20 dark:bg-orange-950/50 dark:text-orange-300",
  },
  Note: {
    icon: "lucide:sticky-note",
    tone: "bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400",
    badge: "bg-amber-50 text-amber-700 ring-amber-600/20 dark:bg-amber-950/50 dark:text-amber-300",
  },
};

const defaultActivityStyle = {
  icon: "lucide:activity",
  tone: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300",
  badge: "bg-slate-100 text-slate-600 ring-slate-500/20 dark:bg-slate-800 dark:text-slate-300",
};


function formatActivityDate(value: string): string {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return value;

  return date.toLocaleString(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function ProspectActivityTimeline({
  prospectId,
  initialActivities,
  onAddActivity,
  onRefresh,
  readOnly = false,
}: Props) {
  const [activities, setActivities] = useState(initialActivities);

  const [loading, setLoading] = useState(false);

  /* Accordion: which activities are expanded. */
  const [openIds, setOpenIds] = useState<Set<string>>(new Set());

  const toggleActivity = (id: string) =>
    setOpenIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const allOpen =
    activities.length > 0 && activities.every((a) => openIds.has(a.id));

  const toggleAll = () =>
    setOpenIds(allOpen ? new Set() : new Set(activities.map((a) => a.id)));

  useEffect(() => {
    setActivities(initialActivities);
  }, [initialActivities]);

  const refreshActivities = async () => {
    setLoading(true);

    try {
      const response = await fetch(
        `/api/sales/crm/prospects/${prospectId}/activities`,
        {
          cache: "no-store",
        },
      );

      if (!response.ok) {
        throw new Error("Unable to load activities.");
      }

      const result: unknown = await response.json();

      if (Array.isArray(result)) {
        setActivities(result as ProspectActivity[]);
      } else if (
        typeof result === "object" &&
        result !== null &&
        "data" in result &&
        Array.isArray(result.data)
      ) {
        setActivities(result.data as ProspectActivity[]);
      }

      await onRefresh();
    } catch (error) {
      console.error("Refresh activities error:", error);
    } finally {
      setLoading(false);
    }
  };

  return (
    <section>
      <ProspectAccordionToolbar
        loading={loading}
        onRefresh={() => void refreshActivities()}
        count={activities.length}
        allOpen={allOpen}
        onToggleAll={toggleAll}
        addLabel={!readOnly ? "Log Activity" : undefined}
        onAdd={!readOnly ? onAddActivity : undefined}
      />

      {activities.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 py-12 text-center dark:border-slate-800">
          <Icon
            icon="lucide:activity"
            className="mx-auto mb-2 h-8 w-8 text-emerald-300"
          />
          <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
            No activities yet
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Log a call, email or meeting to start the timeline.
          </p>
        </div>
      ) : (
        <div className="h-90 space-y-2 overflow-auto pr-1">
          {activities.map((activity) => {
            const style =
              activityStyles[activity.activity_type] ?? defaultActivityStyle;

            return (
              <ProspectAccordionItem
                key={activity.id}
                icon={style.icon}
                iconClassName={style.tone}
                title={activity.subject || "Untitled activity"}
                badge={
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${style.badge}`}
                  >
                    {activity.activity_type}
                  </span>
                }
                date={formatActivityDate(activity.activity_at)}
                author={activity.created_by_name}
                open={openIds.has(activity.id)}
                onToggle={() => toggleActivity(activity.id)}
              >
                {activity.description ? (
                  <p className="whitespace-pre-wrap break-words text-sm leading-6 text-slate-700 dark:text-slate-300">
                    {activity.description}
                  </p>
                ) : (
                  <p className="text-sm italic text-slate-400">
                    No description added.
                  </p>
                )}

                {activity.outcome && (
                  <div className="mt-2 flex items-start gap-1.5 rounded-lg bg-white px-3 py-2 text-xs text-slate-600 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700">
                    <Icon
                      icon="lucide:target"
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600"
                    />
                    <span>
                      <span className="font-semibold">Outcome:</span>{" "}
                      {activity.outcome}
                    </span>
                  </div>
                )}
              </ProspectAccordionItem>
            );
          })}
        </div>
      )}
    </section>
  );
}
