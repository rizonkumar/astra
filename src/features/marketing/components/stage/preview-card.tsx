import { RotateCwIcon } from "lucide-react";

import { cn } from "@/lib/utils";

/** The live preview tab, as a small browser card beside the agent window. */
export const PreviewCard = ({
  count,
  hasReset,
  className,
}: {
  count: number;
  hasReset: boolean;
  className?: string;
}) => (
  <div
    aria-hidden
    className={cn(
      "mk-window bg-background w-[248px] overflow-hidden rounded-lg text-[12px] select-none",
      className,
    )}
  >
    <div className="bg-sidebar flex h-8 items-center gap-2 border-b px-2.5">
      <RotateCwIcon className="text-muted-foreground size-3 stroke-[1.5]" />
      <span className="bg-background text-muted-foreground flex h-5 flex-1 items-center rounded-xs px-2 font-mono text-[10px]">
        localhost:5173
      </span>
    </div>
    <div className="flex flex-col items-center gap-4 px-5 pt-6 pb-5">
      <span className="label-micro">Counter</span>
      <span
        key={count}
        className="font-display mk-pop text-[44px] leading-none font-semibold tracking-[-0.04em] tabular-nums"
      >
        {count}
      </span>
      <div className="flex items-center gap-2">
        <span
          data-target="increment"
          className="bg-primary text-primary-foreground flex h-8 items-center rounded-sm px-3.5 text-[12px] font-medium"
        >
          +1
        </span>
        <span
          data-target="reset"
          className={cn(
            "flex h-8 items-center rounded-sm border px-3.5 text-[12px] font-medium transition-[opacity,transform] duration-(--duration-slow) ease-(--ease-out)",
            hasReset ? "scale-100 opacity-100" : "scale-90 opacity-0",
          )}
        >
          Reset
        </span>
      </div>
    </div>
  </div>
);
