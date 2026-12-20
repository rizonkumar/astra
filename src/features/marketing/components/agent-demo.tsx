"use client";

import { CheckIcon, FileCodeIcon, RotateCcwIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { CHAT_MODEL_ID } from "@/features/marketing/lib/content";
import { cn } from "@/lib/utils";

import { CodeLine } from "./code";
import { ModelChip, WindowFrame } from "./window-frame";

/**
 * Stages of one agent run. The server renders the finished run (DONE), so the
 * page reads complete without JavaScript and under reduced motion. When the
 * demo is about to scroll into view it rewinds to PROMPT and plays once.
 */
const STAGE = {
  PROMPT: 0,
  READING: 1,
  EDITING: 2,
  DIFF: 3,
  REPLY: 4,
  DONE: 5,
} as const;

type Stage = (typeof STAGE)[keyof typeof STAGE];

const TIMELINE: { stage: Stage; at: number }[] = [
  { stage: STAGE.READING, at: 500 },
  { stage: STAGE.EDITING, at: 1500 },
  { stage: STAGE.DIFF, at: 2400 },
  { stage: STAGE.REPLY, at: 3300 },
  { stage: STAGE.DONE, at: 4000 },
];

const PROMPT = "Start the counter at 10 and add a reset button.";

/** Line numbers before (`old`) and after (`next`) the edit; a side is absent when the line is added or removed. */
type DiffLine = { old?: number; next?: number; text: string };

const DIFF: DiffLine[] = [
  { old: 3, next: 3, text: "export default function App() {" },
  { old: 4, text: "  const [count, setCount] = useState(0);" },
  { next: 4, text: "  const [count, setCount] = useState(10);" },
  { old: 5, next: 5, text: "  return (" },
  { old: 6, next: 6, text: "    <main>" },
  {
    old: 7,
    next: 7,
    text: "      <button onClick={() => setCount(count + 1)}>",
  },
  { old: 8, next: 8, text: "        Count: {count}" },
  { old: 9, next: 9, text: "      </button>" },
  {
    next: 10,
    text: "      <button onClick={() => setCount(10)}>Reset</button>",
  },
  { old: 10, next: 11, text: "    </main>" },
];

const markerOf = (line: DiffLine) => {
  if (line.old === undefined) return "+";
  if (line.next === undefined) return "-";
  return " ";
};

const DIFF_CLASS = {
  "+": "bg-ai/10 text-ai animate-ghost-in",
  "-": "bg-destructive/10 text-destructive line-through decoration-destructive/40",
  " ": "",
} as const;

/** Fades and lifts a row in once its stage is reached. Transform and opacity only. */
const reveal = (visible: boolean) =>
  cn(
    "transition-[opacity,transform] duration-(--duration-slow) ease-(--ease-out)",
    visible ? "translate-y-0 opacity-100" : "translate-y-1 opacity-0",
  );

const ToolRow = ({
  running,
  done,
  label,
  detail,
}: {
  running: boolean;
  done: boolean;
  label: string;
  detail?: string;
}) => (
  <li className={cn("flex h-6 items-center gap-2", reveal(running || done))}>
    <span className="flex size-3.5 items-center justify-center">
      {done ? (
        <CheckIcon className="text-ai size-3.5" />
      ) : (
        <FileCodeIcon className="text-muted-foreground size-3.5 stroke-[1.5]" />
      )}
    </span>
    <span
      className={cn(
        "font-mono text-[11px]",
        running && !done && "text-shimmer",
      )}
    >
      {label}
    </span>
    {detail && done ? (
      <span className="text-muted-foreground ml-auto font-mono text-[10.5px] tabular-nums">
        {detail}
      </span>
    ) : null}
  </li>
);

export const AgentDemo = () => {
  const rootRef = useRef<HTMLDivElement>(null);
  const timers = useRef<number[]>([]);
  const [stage, setStage] = useState<Stage>(STAGE.DONE);

  const clearTimers = () => {
    timers.current.forEach((id) => window.clearTimeout(id));
    timers.current = [];
  };

  const play = useCallback(() => {
    clearTimers();
    setStage(STAGE.PROMPT);
    timers.current = TIMELINE.map(({ stage: next, at }) =>
      window.setTimeout(() => setStage(next), at),
    );
  }, []);

  useEffect(() => {
    const root = rootRef.current;
    if (
      !root ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }

    let armed = false;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry) return;
        if (!entry.isIntersecting) {
          // Rewind while out of view so the run starts fresh when it arrives.
          if (!armed) setStage(STAGE.PROMPT);
          armed = true;
          return;
        }
        if (entry.intersectionRatio >= 0.45) {
          observer.disconnect();
          play();
        }
      },
      { threshold: [0, 0.45] },
    );
    observer.observe(root);

    return () => {
      observer.disconnect();
      clearTimers();
    };
  }, [play]);

  const reached = (target: Stage) => stage >= target;

  return (
    <div ref={rootRef} className="flex flex-col gap-3">
      <WindowFrame
        label={`The Flint agent run: the prompt "${PROMPT}", the agent reading and editing src/app.tsx, the diff, and the updated preview`}
        path="flint / brave-teal-otter / src/app.tsx"
        meta={<ModelChip model={CHAT_MODEL_ID} />}
        className="lg:h-[520px]"
      >
        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)]">
          <div className="bg-sidebar flex flex-col border-b lg:border-r lg:border-b-0">
            <div className="flex h-8 items-center border-b px-3">
              <span className="label-micro text-ai">Agent</span>
            </div>
            <div className="flex flex-1 flex-col gap-3 p-3 text-[12.5px] leading-relaxed">
              <p className="bg-muted rounded-sm px-2.5 py-2">{PROMPT}</p>
              <ul className="flex flex-col">
                <ToolRow
                  running={reached(STAGE.READING)}
                  done={reached(STAGE.EDITING)}
                  label={
                    reached(STAGE.EDITING)
                      ? "Read src/app.tsx"
                      : "Reading src/app.tsx"
                  }
                />
                <ToolRow
                  running={reached(STAGE.EDITING)}
                  done={reached(STAGE.DIFF)}
                  label={
                    reached(STAGE.DIFF)
                      ? "Edited src/app.tsx"
                      : "Editing src/app.tsx"
                  }
                  detail="+2 −1"
                />
              </ul>
              <p className={cn("text-ai", reveal(reached(STAGE.REPLY)))}>
                The counter starts at 10 now, and Reset sets it back to 10.
              </p>
            </div>
          </div>

          <div className="flex min-w-0 flex-col">
            <div className="bg-sidebar flex h-8 items-stretch border-b">
              <span className="bg-background keel-top flex items-center border-r px-3">
                app.tsx
              </span>
              <span
                className={cn(
                  "text-ai ml-auto flex items-center px-3 font-mono text-[10.5px]",
                  reveal(reached(STAGE.DIFF)),
                )}
              >
                edited by agent
              </span>
            </div>
            <div className="flex-1 overflow-hidden py-2 font-mono text-[11.5px] leading-[1.75]">
              {reached(STAGE.DIFF)
                ? DIFF.map((line) => {
                    const marker = markerOf(line);
                    return (
                      <CodeLine
                        key={`${line.old}-${line.next}`}
                        n={line.next ?? line.old}
                        marker={marker}
                        className={cn("pr-3", DIFF_CLASS[marker])}
                      >
                        {line.text}
                      </CodeLine>
                    );
                  })
                : DIFF.filter((line) => line.old !== undefined).map((line) => (
                    <CodeLine
                      key={`${line.old}-${line.next}`}
                      n={line.old}
                      marker=" "
                      className="pr-3"
                    >
                      {line.text}
                    </CodeLine>
                  ))}
            </div>
            <div className="bg-sidebar flex items-center gap-4 border-t px-3 py-3">
              <span className="label-micro shrink-0">Preview</span>
              <span className="text-muted-foreground truncate font-mono text-[10.5px]">
                localhost:5173
              </span>
              <div className="ml-auto flex items-center gap-2">
                <span className="bg-background rounded-sm border px-2.5 py-1 font-medium tabular-nums">
                  Count: {reached(STAGE.DONE) ? 10 : 0}
                </span>
                <span
                  className={cn(
                    "bg-background rounded-sm border px-2.5 py-1 font-medium",
                    reveal(reached(STAGE.DONE)),
                  )}
                >
                  Reset
                </span>
              </div>
            </div>
          </div>
        </div>
      </WindowFrame>
      <div className="flex justify-end">
        <Button
          variant="ghost"
          size="sm"
          onClick={play}
          disabled={stage !== STAGE.DONE}
          className="pointer-coarse:h-10"
        >
          <RotateCcwIcon />
          Replay the run
        </Button>
      </div>
    </div>
  );
};
