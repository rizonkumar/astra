import { cn } from "@/lib/utils";

/** One line of a diff: `+` added, `-` removed, ` ` context. */
export interface DiffLine {
  kind: "+" | "-" | " ";
  n: number;
  text: string;
}

export interface AgentScript {
  label: string;
  model: string;
  threadTitle: string;
  /** Earlier, finished threads in the sidebar. */
  pastThreads: string[];
  prompt: string;
  plan: string[];
  log: { running: string; done: string; target: string; stat?: string }[];
  reply: string;
  file: string;
  stat: string;
  diff: DiffLine[];
}

export type StepState = "hidden" | "running" | "done";

/** Everything the window shows at one instant of the run. */
export interface AgentScene {
  /** Composer text while the prompt is typed. */
  composer: string;
  sent: boolean;
  thinking: boolean;
  /** -1 hides the plan; otherwise how many items are ticked. */
  plan: number;
  log: StepState[];
  /** How many diff lines the Changes panel shows. */
  diff: number;
  /** How many words of the reply have streamed in. */
  reply: number;
}

export const finishedScene = (script: AgentScript): AgentScene => ({
  composer: "",
  sent: true,
  thinking: false,
  plan: script.plan.length,
  log: script.log.map(() => "done"),
  diff: script.diff.length,
  reply: script.reply.split(" ").length,
});

export const emptyScene = (script: AgentScript): AgentScene => ({
  composer: "",
  sent: false,
  thinking: false,
  plan: -1,
  log: script.log.map(() => "hidden"),
  diff: 0,
  reply: 0,
});

/** Lifts a block in when its beat arrives. Transform and opacity only. */
export const arrive = (on: boolean) =>
  cn(
    "transition-[opacity,transform] duration-(--duration-slow) ease-(--ease-out)",
    on
      ? "translate-y-0 opacity-100"
      : "pointer-events-none translate-y-1.5 opacity-0",
  );
