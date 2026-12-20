import { CircleCheckIcon, CircleDotIcon, CircleIcon } from "lucide-react";

import { cn } from "@/lib/utils";

import type { PlanStep } from "../types";

const STATUS_LABEL: Record<PlanStep["status"], string> = {
  pending: "To do",
  in_progress: "In progress",
  done: "Done",
};

/** The agent's live checklist for a reply. */
export const PlanChecklist = ({
  plan,
  running,
}: {
  plan: PlanStep[];
  running: boolean;
}) => {
  if (plan.length === 0) return null;
  const done = plan.filter((step) => step.status === "done").length;

  return (
    <section
      aria-label="Plan"
      className="border-border bg-card/60 flex flex-col gap-1.5 rounded-sm border px-2.5 py-2"
    >
      <header className="flex items-center justify-between gap-2">
        <span className="label-micro text-muted-foreground">Plan</span>
        <span className="text-muted-foreground font-mono text-[11px] tabular-nums">
          {done}/{plan.length}
        </span>
      </header>
      <ol className="flex flex-col">
        {plan.map((step, index) => {
          const active = step.status === "in_progress";
          const Icon =
            step.status === "done"
              ? CircleCheckIcon
              : active
                ? CircleDotIcon
                : CircleIcon;
          return (
            <li
              key={index}
              className={cn(
                "flex min-h-6 items-start gap-2 py-0.5 text-[13px] leading-snug",
                step.status === "done" && "text-muted-foreground",
              )}
            >
              <Icon
                aria-hidden
                className={cn(
                  "mt-0.5 size-3.5 shrink-0 stroke-[1.5]",
                  active ? "text-ai" : "text-muted-foreground",
                )}
              />
              <span className={cn(active && running && "text-shimmer")}>
                {step.title}
              </span>
              <span className="sr-only">({STATUS_LABEL[step.status]})</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
};
