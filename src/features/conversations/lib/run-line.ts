/** What the line above the composer says about a run, from its reply. */
import type { Message, PlanStep } from "../types";

export type RunStep =
  | {
      kind: "plan";
      /** From 1; the step being worked on, or the next one. */
      step: number;
      total: number;
      title: string;
      /** Steps after this one that aren't done. */
      left: number;
    }
  | { kind: "planDone"; total: number }
  | { kind: "activity"; text: string };

const planStepOf = (plan: PlanStep[]): RunStep => {
  const open = plan.findIndex((step) => step.status === "in_progress");
  const at =
    open === -1 ? plan.findIndex((step) => step.status !== "done") : open;
  if (at === -1) return { kind: "planDone", total: plan.length };
  return {
    kind: "plan",
    step: at + 1,
    total: plan.length,
    title: plan[at].title,
    left: plan.filter((step, index) => index !== at && step.status !== "done")
      .length,
  };
};

/** Where a run is: in its plan, or else the last thing it did. */
export const runStepOf = ({
  plan,
  toolActivity,
}: Pick<Message, "plan" | "toolActivity">): RunStep | null => {
  if (plan && plan.length > 0) return planStepOf(plan);
  const last = toolActivity?.at(-1);
  return last ? { kind: "activity", text: last.summary } : null;
};

/** Whether the run stands still until someone answers it. */
export const isWaiting = ({ questions }: Pick<Message, "questions">) =>
  Boolean(questions && !questions.answers);

/** "Working", or who has to answer for the run to go on. */
export const runLabel = (
  message: Pick<Message, "questions">,
  author: string | null,
) => {
  if (!isWaiting(message)) return "Working";
  const what = message.questions?.approval ? "approval" : "answer";
  return author
    ? `Waiting for ${what} from ${author}`
    : `Waiting for your ${what}`;
};
