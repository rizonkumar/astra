import { PinIcon } from "lucide-react";

import { cn } from "@/lib/utils";

/** A quiet pin beside the name of a project someone keeps at the top. */
export const PinnedMark = ({ className }: { className?: string }) => (
  <span role="img" aria-label="Pinned" title="Pinned" className="shrink-0">
    <PinIcon
      aria-hidden
      className={cn("text-faint-foreground size-3 stroke-[1.5]", className)}
    />
  </span>
);
