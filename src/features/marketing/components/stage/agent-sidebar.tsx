import { SquarePenIcon } from "lucide-react";

import { cn } from "@/lib/utils";

import { arrive, type AgentScene, type AgentScript } from "./agent-scene";

/** Older threads under the scripted ones, so the list reads like a real project. */
const OLDER_THREADS = ["Add an about page", "Set up ESLint", "Tidy the README"];

export const Sidebar = ({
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
            "bg-muted flex h-8 items-center gap-2 rounded-md px-2.5",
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
