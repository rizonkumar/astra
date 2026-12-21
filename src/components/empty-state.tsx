import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/** The centred pane layout `EmptyState` and `ErrorState` share. */
export const PANE_STATE_CLASS =
  "flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-6 py-10 text-center";

interface EmptyStateProps {
  /** One lucide glyph, drawn at a calm size in the faint text tier. */
  icon?: LucideIcon;
  /** Instead of `icon`: a ready element (e.g. a spinner) in the same slot. */
  media?: ReactNode;
  /** Optional display-font heading, for whole panes (no file open, no projects). */
  title?: string;
  /** One short line of plain copy. */
  children: ReactNode;
  /** The single most useful next step: one Button or link. */
  action?: ReactNode;
  /**
   * `pane` centres in a whole pane or panel; `inline` sits in a list (a
   * sidebar section, a board lane, a menu) left-aligned with its rows.
   */
  size?: "pane" | "inline";
  className?: string;
}

/**
 * Every empty, initial and zero state in the app: an icon, one line, one
 * action. No illustrations, no boxes; the surface it sits on stays quiet.
 */
export const EmptyState = ({
  icon: Icon,
  media,
  title,
  children,
  action,
  size = "pane",
  className,
}: EmptyStateProps) => {
  if (size === "inline") {
    let lead: ReactNode = null;
    if (Icon) {
      lead = <Icon aria-hidden className="size-3.5 shrink-0 stroke-[1.5]" />;
    } else if (media) {
      lead = (
        <span
          aria-hidden
          className="flex size-3.5 shrink-0 items-center justify-center [&_svg]:size-3.5 [&_svg]:stroke-[1.5]"
        >
          {media}
        </span>
      );
    }
    return (
      <div
        className={cn(
          "text-faint-foreground flex min-w-0 flex-col items-start gap-2 px-2 py-2 text-xs leading-5",
          className,
        )}
      >
        <p className="flex min-w-0 items-center gap-2">
          {lead}
          <span className="min-w-0">
            {title && <span className="text-foreground block">{title}</span>}
            {children}
          </span>
        </p>
        {action}
      </div>
    );
  }
  let lead: ReactNode = null;
  if (Icon) {
    lead = (
      <Icon
        aria-hidden
        className="text-faint-foreground size-5 shrink-0 stroke-[1.5]"
      />
    );
  } else if (media) {
    lead = (
      <span
        aria-hidden
        className="text-faint-foreground flex size-5 items-center justify-center [&_svg]:size-5 [&_svg]:stroke-[1.5]"
      >
        {media}
      </span>
    );
  }
  return (
    <div className={cn(PANE_STATE_CLASS, className)}>
      {lead}
      <div className="flex max-w-xs flex-col items-center gap-1">
        {title && (
          <p className="font-display text-foreground text-[15px] font-semibold tracking-[-0.01em]">
            {title}
          </p>
        )}
        <p className="text-muted-foreground text-[13px] leading-5 text-balance">
          {children}
        </p>
      </div>
      {action && <div className="mt-1 flex items-center gap-2">{action}</div>}
    </div>
  );
};
