"use client";

import { createContext, useContext, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { matchesSettingsQuery } from "../lib/settings-search";

/** The settings search query; rows that match it are marked. */
export const SettingsQueryContext = createContext("");

const textOf = (node: ReactNode) =>
  typeof node === "string" || typeof node === "number" ? String(node) : "";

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
      <div className="flex flex-col gap-1.5 px-1">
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
  wide = false,
  keywords,
  className,
}: {
  /** Keep the control beside the label on narrow screens (switches). */
  inline?: boolean;
  /** The control is a wide field: it goes under the label until the section has room for both. */
  wide?: boolean;
  label: ReactNode;
  description?: ReactNode;
  htmlFor?: string;
  children?: ReactNode;
  /** Extra words settings search should find this row by. */
  keywords?: string;
  className?: string;
}) => {
  const query = useContext(SettingsQueryContext);
  const isMatch = matchesSettingsQuery(
    `${textOf(label)} ${textOf(description)} ${keywords ?? ""}`,
    query,
  );
  return (
    <div
      data-search-match={isMatch || undefined}
      className={cn(
        "flex min-h-14 flex-col gap-2.5 px-4 py-3 transition-colors duration-(--duration-fast) first:rounded-t-lg last:rounded-b-lg",
        wide
          ? "@md:flex-row @md:items-center @md:justify-between @md:gap-6"
          : "sm:flex-row sm:items-center sm:justify-between sm:gap-6",
        inline && "flex-row items-center justify-between gap-4",
        isMatch && "bg-muted",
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
};
