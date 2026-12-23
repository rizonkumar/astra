import { CircleAlertIcon, WrenchIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";

/** Why a run gave nothing, with what it printed. */
export const RunProblemNotice = ({
  title,
  output,
  onFix,
  children,
}: {
  title: string;
  output: string;
  /** Absent while AI features are off or the person only views. */
  onFix?: () => void;
  /** Other ways on, next to "Fix with agent". */
  children?: ReactNode;
}) => (
  <div
    role="alert"
    className="bg-muted/50 mx-2 mb-2 flex flex-col items-start gap-2 rounded-sm p-2"
  >
    <p className="flex items-center gap-1.5 text-[13px]">
      <CircleAlertIcon
        aria-hidden
        className="text-destructive size-3.5 shrink-0 stroke-[1.5]"
      />
      {title}
    </p>
    <pre
      tabIndex={0}
      aria-label="Output"
      className="text-muted-foreground max-h-48 w-full overflow-y-auto font-mono text-[11px] leading-4 break-words whitespace-pre-wrap outline-none focus-visible:outline-2"
    >
      {output}
    </pre>
    {(onFix || children) && (
      <div className="flex flex-wrap items-center gap-1">
        {onFix && (
          <Button
            variant="outline"
            size="xs"
            className="pointer-coarse:h-10"
            onClick={onFix}
          >
            <WrenchIcon />
            Fix with agent
          </Button>
        )}
        {children}
      </div>
    )}
  </div>
);
