import {
  CheckIcon,
  FileCodeIcon,
  GitCompareIcon,
  HistoryIcon,
  PlusIcon,
  SquarePenIcon,
} from "lucide-react";

import { cn } from "@/lib/utils";

import { AppWindow, ModelChip } from "./chrome";

/** One line of a diff: `+` added, `-` removed, ` ` context. */
export interface DiffLine {
  kind: "+" | "-" | " ";
  n: number;
  text: string;
}

/** Older threads under the scripted ones, so the list reads like a real project. */
const OLDER_THREADS = ["Add an about page", "Set up ESLint", "Tidy the README"];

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
const arrive = (on: boolean) =>
  cn(
    "transition-[opacity,transform] duration-(--duration-slow) ease-(--ease-out)",
    on
      ? "translate-y-0 opacity-100"
      : "pointer-events-none translate-y-1.5 opacity-0",
  );

const DIFF_ROW = {
  "+": "bg-ai/10 text-ai",
  "-": "bg-destructive/10 text-destructive/90",
  " ": "text-foreground/70",
} as const;

const Sidebar = ({
  script,
  scene,
}: {
  script: AgentScript;
  scene: AgentScene;
}) => {
  const running = scene.sent && scene.reply === 0;
  return (
    <div className="bg-sidebar hidden w-[220px] shrink-0 flex-col border-r lg:flex">
      <div className="flex h-11 items-center justify-between px-3.5">
        <span className="label-micro">Threads</span>
        <span
          data-target="new-thread"
          className="text-muted-foreground flex size-7 items-center justify-center rounded-sm border"
        >
          <SquarePenIcon className="size-3.5 stroke-[1.5]" />
        </span>
      </div>
      <ul className="flex flex-col gap-0.5 px-2">
        <li
          className={cn(
            "keel-left bg-muted/70 flex h-8 items-center gap-2 px-2.5",
            arrive(scene.sent),
          )}
        >
          <span className="flex size-3.5 shrink-0 items-center justify-center">
            <span
              className={cn(
                "size-1.5 rounded-full",
                running
                  ? "bg-ai motion-safe:animate-pulse"
                  : "bg-muted-foreground",
              )}
            />
          </span>
          <span className="truncate">{script.threadTitle}</span>
        </li>
        {[...script.pastThreads, ...OLDER_THREADS].map((title, index) => (
          <li
            key={title}
            className={cn(
              "flex h-8 items-center gap-2 px-2.5",
              index < script.pastThreads.length
                ? "text-muted-foreground"
                : "text-faint-foreground",
            )}
          >
            <span className="flex size-3.5 shrink-0 items-center justify-center">
              <span className="bg-faint-foreground/70 size-1.5 rounded-full" />
            </span>
            <span className="truncate">{title}</span>
          </li>
        ))}
      </ul>
    </div>
  );
};

const Thread = ({
  script,
  scene,
}: {
  script: AgentScript;
  scene: AgentScene;
}) => {
  const words = script.reply.split(" ");
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="relative min-h-0 flex-1 overflow-hidden px-5 pt-5 md:px-7">
        <div
          className={cn(
            "absolute inset-0 flex flex-col items-center justify-center gap-2 transition-opacity duration-(--duration-slow)",
            scene.sent ? "opacity-0" : "opacity-100",
          )}
        >
          <span className="font-display text-foreground/90 text-lg font-semibold tracking-[-0.02em]">
            What should we build?
          </span>
          <span className="text-muted-foreground text-[13px]">
            Describe a feature, a fix, or a question.
          </span>
        </div>

        <div className="relative flex flex-col gap-4">
          <p
            className={cn(
              "bg-muted ml-auto max-w-[85%] rounded-lg px-3.5 py-2.5 leading-relaxed",
              arrive(scene.sent),
            )}
          >
            {script.prompt}
          </p>

          <p
            className={cn(
              "text-shimmer h-0 font-mono text-[11px] transition-opacity duration-(--duration-normal)",
              scene.thinking ? "opacity-100" : "opacity-0",
            )}
          >
            Planning…
          </p>

          <div
            className={cn(
              "bg-card/60 rounded-lg border px-3.5 py-3",
              arrive(scene.plan >= 0),
            )}
          >
            <p className="label-micro mb-2.5">Plan</p>
            <ol className="flex flex-col gap-2">
              {script.plan.map((item, index) => {
                const done = index < scene.plan;
                return (
                  <li key={item} className="flex items-center gap-2.5">
                    <span
                      className={cn(
                        "flex size-4 shrink-0 items-center justify-center rounded-full border transition-colors duration-(--duration-normal)",
                        done && "border-ai bg-ai text-ai-foreground",
                      )}
                    >
                      <CheckIcon
                        className={cn(
                          "size-2.5 stroke-[3] transition-[opacity,transform] duration-(--duration-normal)",
                          done ? "scale-100 opacity-100" : "scale-50 opacity-0",
                        )}
                      />
                    </span>
                    <span
                      className={cn(
                        "transition-colors duration-(--duration-normal)",
                        done ? "text-muted-foreground" : "text-foreground",
                      )}
                    >
                      {item}
                    </span>
                  </li>
                );
              })}
            </ol>
          </div>

          <ul className="flex flex-col gap-1.5 font-mono text-[11.5px]">
            {script.log.map((step, index) => {
              const state = scene.log[index];
              return (
                <li
                  key={step.done}
                  className={cn(
                    "flex items-center gap-2",
                    arrive(state !== "hidden"),
                  )}
                >
                  <FileCodeIcon className="text-muted-foreground size-3.5 shrink-0 stroke-[1.5]" />
                  <span
                    className={cn(
                      state === "running"
                        ? "text-shimmer"
                        : "text-muted-foreground",
                    )}
                  >
                    {state === "done" ? step.done : step.running}
                  </span>
                  <span className="text-foreground/85">{step.target}</span>
                  {step.stat && state === "done" ? (
                    <span className="text-muted-foreground tabular-nums">
                      {step.stat}
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>

          <p className="text-foreground/90 min-h-[1.6em] leading-relaxed">
            {words.map((word, index) => (
              <span
                key={index}
                className={cn(
                  "transition-opacity duration-(--duration-normal)",
                  index < scene.reply ? "opacity-100" : "opacity-0",
                )}
              >
                {word}{" "}
              </span>
            ))}
          </p>

          <p
            className={cn(
              "text-muted-foreground -mt-1 flex items-center gap-2 border-t pt-3 text-[11.5px]",
              arrive(scene.reply >= words.length),
            )}
          >
            <HistoryIcon className="size-3.5 shrink-0 stroke-[1.5]" />
            Checkpoint saved before this run
            <span className="text-foreground/85 ml-auto font-medium">
              Restore
            </span>
          </p>
        </div>
      </div>

      <div className="px-4 pb-4 md:px-6">
        <div
          data-target="composer"
          className="bg-card flex flex-col gap-3 rounded-lg border px-3.5 pt-3 pb-2.5"
        >
          <p className="flex h-5 items-center">
            {scene.composer ? (
              <span className="truncate">{scene.composer}</span>
            ) : (
              <span className="text-muted-foreground">Ask Flint to build…</span>
            )}
            <span
              className={cn(
                "bg-foreground ml-px h-4 w-px",
                scene.composer ? "mk-caret" : "opacity-0",
              )}
            />
          </p>
          <div className="flex items-center gap-2">
            <span className="text-muted-foreground flex size-6 items-center justify-center rounded-sm border">
              <PlusIcon className="size-3.5 stroke-[1.5]" />
            </span>
            <span className="bg-muted rounded-sm px-2 py-1 text-[11px] font-medium">
              Agent
            </span>
            <ModelChip
              model={script.model}
              className="ml-1 hidden sm:inline-flex"
            />
            <span
              data-target="send"
              className="bg-primary text-primary-foreground ml-auto flex size-7 items-center justify-center rounded-sm"
            >
              <svg viewBox="0 0 16 16" className="size-3.5" aria-hidden>
                <path
                  d="M8 13V3M3.5 7.5 8 3l4.5 4.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};

const Changes = ({
  script,
  scene,
}: {
  script: AgentScript;
  scene: AgentScene;
}) => (
  <div className="bg-sidebar/60 hidden w-[340px] shrink-0 flex-col border-l md:flex xl:w-[400px]">
    <div className="flex h-11 items-center justify-between px-4">
      <span className="label-micro">Changes</span>
      <span className="text-muted-foreground font-mono text-[11px] tabular-nums">
        {scene.diff > 0 ? "1 file" : "0 files"}
      </span>
    </div>
    <div className="relative min-h-0 flex-1 px-3">
      <div
        className={cn(
          "absolute inset-x-3 top-0 flex flex-col items-center gap-2 pt-16 transition-opacity duration-(--duration-normal)",
          scene.diff > 0 ? "opacity-0" : "opacity-100",
        )}
      >
        <GitCompareIcon className="text-foreground/20 size-5 stroke-[1.5]" />
        <span className="text-faint-foreground text-xs">No changes yet</span>
      </div>
      <div
        className={cn(
          "bg-background overflow-hidden rounded-md border",
          arrive(scene.diff > 0),
        )}
      >
        <div className="flex h-9 items-center gap-2 border-b px-3">
          <FileCodeIcon className="text-muted-foreground size-3.5 stroke-[1.5]" />
          <span className="font-mono text-[11.5px]">{script.file}</span>
          <span className="text-muted-foreground ml-auto font-mono text-[11px] tabular-nums">
            {script.stat}
          </span>
        </div>
        <div className="py-1.5 font-mono text-[11px] leading-[20px]">
          {script.diff.map((line, index) => (
            <div
              key={index}
              className={cn(
                "flex whitespace-pre transition-opacity duration-(--duration-normal)",
                DIFF_ROW[line.kind],
                index < scene.diff ? "opacity-100" : "opacity-0",
              )}
            >
              <span className="text-muted-foreground/60 w-8 shrink-0 pr-2 text-right tabular-nums">
                {line.n}
              </span>
              <span className="w-4 shrink-0 opacity-70">{line.kind}</span>
              <span className="min-w-0 overflow-hidden text-ellipsis">
                {line.text}
              </span>
            </div>
          ))}
        </div>
      </div>
      <div
        className={cn(
          "mt-3 flex items-center justify-end gap-2",
          arrive(scene.diff >= script.diff.length && scene.reply > 0),
        )}
      >
        <span className="text-muted-foreground flex h-7 items-center rounded-sm border px-2.5 text-[11.5px] font-medium">
          Discard
        </span>
        <span className="bg-primary text-primary-foreground flex h-7 items-center rounded-sm px-2.5 text-[11.5px] font-medium">
          Keep all
        </span>
      </div>
    </div>
  </div>
);

/** Flint's Agent layout: threads, the run with its plan and work log, and the Changes review. */
export const AgentWindow = ({
  script,
  scene,
  className,
}: {
  script: AgentScript;
  scene: AgentScene;
  className?: string;
}) => (
  <AppWindow
    label={script.label}
    layout="agent"
    className={className}
    meta={
      <span className="text-muted-foreground hidden items-center gap-1.5 rounded-sm border px-2 py-1 text-[11px] font-medium md:flex">
        <GitCompareIcon className="size-3.5 stroke-[1.5]" />
        Changes
        <span className="text-foreground tabular-nums">
          {scene.diff > 0 ? 1 : 0}
        </span>
      </span>
    }
  >
    <Sidebar script={script} scene={scene} />
    <Thread script={script} scene={scene} />
    <Changes script={script} scene={scene} />
  </AppWindow>
);
