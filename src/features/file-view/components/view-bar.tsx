import type { ReactNode } from "react";

/** The thin row above a picture or table: what it is and what to do with it. */
export const ViewBar = ({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) => (
  <div
    role="group"
    aria-label={label}
    className="flex h-8 shrink-0 items-center gap-0.5 border-b px-1.5 pointer-coarse:h-11"
  >
    {children}
  </div>
);

/** Quiet facts in the row; cut short when there is no room. */
export const ViewFacts = ({ children }: { children: ReactNode }) => (
  <span className="text-muted-foreground min-w-0 truncate px-1.5 text-[11.5px] tabular-nums">
    {children}
  </span>
);
