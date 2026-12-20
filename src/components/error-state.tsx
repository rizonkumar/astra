import { CircleAlertIcon, RotateCcwIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

interface ErrorStateProps {
  /** What failed, in a few words ("Couldn't load the history"). */
  title?: string;
  /** One line on why, or what to do next. */
  children?: ReactNode;
  /** Shows a Retry button that calls this. */
  onRetry?: () => void;
  /** Disables Retry and shows a spinner in it while a retry runs. */
  retrying?: boolean;
  /** Another action beside Retry (Open settings, Reload…). */
  action?: ReactNode;
  /** `pane` centres in a whole panel; `inline` sits left-aligned in a list. */
  size?: "pane" | "inline";
  className?: string;
}

const RetryButton = ({
  onRetry,
  retrying,
}: {
  onRetry: () => void;
  retrying?: boolean;
}) => (
  <Button variant="outline" size="sm" onClick={onRetry} disabled={retrying}>
    {retrying ? <Spinner className="size-3.5" /> : <RotateCcwIcon />}
    Retry
  </Button>
);

/**
 * Every "this failed" state that isn't a toast: a quiet alert icon, what
 * failed, one line on why, and Retry. Same shape as `EmptyState`, so a panel
 * that fails reads like one that is empty, not like a crash.
 */
export const ErrorState = ({
  title,
  children,
  onRetry,
  retrying,
  action,
  size = "pane",
  className,
}: ErrorStateProps) => {
  const actions =
    onRetry || action ? (
      <div className="flex flex-wrap items-center gap-2">
        {onRetry && <RetryButton onRetry={onRetry} retrying={retrying} />}
        {action}
      </div>
    ) : null;

  if (size === "inline") {
    return (
      <div
        role="alert"
        className={cn(
          "flex min-w-0 flex-col items-start gap-2 px-2 py-2 text-xs leading-5",
          className,
        )}
      >
        <div className="flex min-w-0 items-start gap-2">
          <CircleAlertIcon
            aria-hidden
            className="text-destructive mt-0.5 size-3.5 shrink-0 stroke-[1.5]"
          />
          <p className="min-w-0 break-words">
            {title && <span className="text-foreground block">{title}</span>}
            {children && (
              <span className="text-muted-foreground block">{children}</span>
            )}
          </p>
        </div>
        {actions}
      </div>
    );
  }

  return (
    <div
      role="alert"
      className={cn(
        "flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-6 py-10 text-center",
        className,
      )}
    >
      <CircleAlertIcon
        aria-hidden
        className="text-destructive size-5 shrink-0 stroke-[1.5]"
      />
      <div className="flex max-w-xs flex-col items-center gap-1">
        {title && (
          <p className="font-display text-foreground text-[15px] font-semibold tracking-[-0.01em]">
            {title}
          </p>
        )}
        {children && (
          <p className="text-muted-foreground text-[13px] leading-5 text-balance break-words">
            {children}
          </p>
        )}
      </div>
      {actions && <div className="mt-1">{actions}</div>}
    </div>
  );
};
