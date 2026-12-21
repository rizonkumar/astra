import { FileCodeIcon, GitCompareIcon } from "lucide-react";

import { cn } from "@/lib/utils";

import { arrive, type AgentScene, type AgentScript } from "./agent-scene";

const DIFF_ROW = {
  "+": "bg-ai/10 text-ai",
  "-": "bg-destructive/10 text-destructive/90",
  " ": "text-foreground/70",
} as const;

export const Changes = ({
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
