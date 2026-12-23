import { CheckIcon, CircleIcon, ListTodoIcon } from "lucide-react";

import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

import type { PlanStep } from "../types";
import { GutterRow } from "./turn-rows";

const STATUS_LABEL: Record<PlanStep["status"], string> = {
  pending: "To do",
  in_progress: "In progress",
  done: "Done",
};

const StepGlyph = ({
  status,
  running,
}: {
  status: PlanStep["status"];
  running: boolean;
}) => {
  if (status === "done") {
    return <CheckIcon className="text-muted-foreground stroke-2!" />;
  }
  if (status === "in_progress" && running) {
    return <Spinner className="text-foreground size-3.5!" />;
  }
  if (status === "in_progress") {
    return (
      <CircleIcon className="fill-foreground text-foreground size-2! stroke-0!" />
    );
  }
  return <CircleIcon className="size-3!" />;
};

/**
 * The agent's checklist for a reply: a borderless list on the turn's content
 * edge, its glyphs in the icon gutter. Done steps are checked and muted, the
 * current step is bright with a spinner, pending steps are faint.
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
    <section aria-label="Plan" className="flex min-w-0 flex-col">
      <GutterRow compact icon={<ListTodoIcon />}>
        <p className="text-muted-foreground flex h-7 items-center gap-1.5 text-[13px]">
          Plan
          <span className="text-faint-foreground tabular-nums">
            {done}/{plan.length}
          </span>
        </p>
      </GutterRow>
      <ol className="flex flex-col">
        {plan.map((step, index) => {
          const current = step.status === "in_progress";
          return (
            <li key={index}>
              <GutterRow
                compact
                icon={<StepGlyph status={step.status} running={running} />}
              >
                <p
                  className={cn(
                    "py-[5px] text-[13px] leading-[18px]",
                    step.status === "done" && "text-muted-foreground",
                    current && "text-foreground font-medium",
                    step.status === "pending" && "text-faint-foreground",
                  )}
                >
                  {step.title}
                  <span className="sr-only">
                    {" "}
                    ({STATUS_LABEL[step.status]})
                  </span>
                </p>
              </GutterRow>
            </li>
          );
        })}
      </ol>
    </section>
  );
};
