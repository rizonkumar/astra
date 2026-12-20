import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/** A raised group of settings rows (Linear-style): one surface, hairline dividers. */
export const SettingsGroup = ({
  title,
  description,
  children,
  className,
}: {
  title?: string;
  description?: ReactNode;
  children: ReactNode;
  className?: string;
}) => (
  <section className={cn("flex flex-col gap-2", className)}>
    {title ? (
      <div className="flex flex-col gap-0.5 px-1">
        <h3 className="label-micro">{title}</h3>
        {description ? (
          <p className="text-faint-foreground text-xs leading-relaxed">
            {description}
          </p>
        ) : null}
      </div>
    ) : null}
    <div className="bg-card edge-paper divide-border/70 flex flex-col divide-y rounded-lg">
      {children}
    </div>
  </section>
);

/** Label and description on the left, the control on the right; stacks on narrow screens. */
export const SettingsRow = ({
  label,
  description,
  htmlFor,
  children,
  inline = false,
  className,
}: {
  /** Keep the control beside the label on narrow screens (switches). */
  inline?: boolean;
  label: ReactNode;
  description?: ReactNode;
  htmlFor?: string;
  children?: ReactNode;
  className?: string;
}) => (
  <div
    className={cn(
      "flex min-h-14 flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6",
      inline && "flex-row items-center justify-between gap-4",
      className,
    )}
  >
    <div className="flex min-w-0 flex-col gap-0.5">
      {htmlFor ? (
        <label htmlFor={htmlFor} className="text-[13px] font-medium">
          {label}
        </label>
      ) : (
        <span className="text-[13px] font-medium">{label}</span>
      )}
      {description ? (
        <span className="text-muted-foreground text-xs leading-relaxed">
          {description}
        </span>
      ) : null}
    </div>
    {children ? (
      <div className="flex shrink-0 items-center gap-1.5">{children}</div>
    ) : null}
  </div>
);
