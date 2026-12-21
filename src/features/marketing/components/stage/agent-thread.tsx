import { CheckIcon, FileCodeIcon, HistoryIcon, PlusIcon } from "lucide-react";

import { cn } from "@/lib/utils";

import { arrive, type AgentScene, type AgentScript } from "./agent-scene";
import { ModelChip } from "./chrome";

export const Thread = ({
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
