import { CheckIcon, CircleDashedIcon, CircleDotIcon } from "lucide-react";

import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

import type { PlanStep } from "../types";

const STATUS_LABEL: Record<PlanStep["status"], string> = {
  pending: "To do",
  in_progress: "In progress",
  done: "Done",
};

/**
 * The agent's checklist for a reply, as an outlined card (the user's
 * message is a filled bubble, so the two never read alike). Done steps are
 * checked and muted, the current step is bright with a spinner, pending
 * steps are dim.
 */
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
      className="border-border flex flex-col gap-1 rounded-xl border px-3 pt-2.5 pb-2"
    >
      <header className="flex items-center justify-between gap-2">
        <span className="text-muted-foreground text-xs font-medium">Plan</span>
        <span className="text-faint-foreground text-xs tabular-nums">
          {done} of {plan.length} done
        </span>
      </header>
      <ol className="flex flex-col">
        {plan.map((step, index) => {
          const current = step.status === "in_progress";
          return (
            <li
              key={index}
              className={cn(
                "flex min-h-7 items-start gap-2 py-1 text-[13px] leading-snug",
                step.status === "done" && "text-muted-foreground",
                current && "text-foreground font-medium",
                step.status === "pending" && "text-faint-foreground",
              )}
            >
              <span
                aria-hidden
                className="flex size-4 shrink-0 items-center justify-center"
              >
                {step.status === "done" ? (
                  <CheckIcon className="size-3.5 stroke-2" />
                ) : current && running ? (
                  <Spinner className="size-3.5" />
                ) : current ? (
                  <CircleDotIcon className="size-3.5 stroke-[1.5]" />
                ) : (
                  <CircleDashedIcon className="size-3.5 stroke-[1.5]" />
                )}
              </span>
              <span className="min-w-0">{step.title}</span>
              <span className="sr-only">({STATUS_LABEL[step.status]})</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
};
