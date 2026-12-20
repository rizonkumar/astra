import { cn } from "@/lib/utils";

/** Path data for the sail mark on a 32×32 grid. Shared with the OG image. */
export const SAIL_PATHS = [
  "M8.5 3.5V19l8.46-3.55L8.5 3.5Z",
  "M8.5 22.25l10.24-4.3 6.76 9.55H8.5v-5.25Z",
] as const;

interface LogoMarkProps {
  className?: string;
  /** Accessible name. Omit when the mark sits next to visible "vela" text. */
  title?: string;
}

/** The Vela sail: a right triangle split by a thin seam. Ember by default. */
export const LogoMark = ({ className, title }: LogoMarkProps) => (
  <svg
    viewBox="0 0 32 32"
    className={cn("text-primary size-5 shrink-0", className)}
    fill="currentColor"
    stroke="currentColor"
    strokeWidth={0.6}
    strokeLinejoin="round"
    role={title ? "img" : undefined}
    aria-hidden={title ? undefined : true}
  >
    {title ? <title>{title}</title> : null}
    {SAIL_PATHS.map((d) => (
      <path key={d} d={d} />
    ))}
  </svg>
);

interface WordmarkProps {
  className?: string;
  markClassName?: string;
}

/** Sail mark plus the lowercase "vela" wordmark in the display face. */
export const Wordmark = ({ className, markClassName }: WordmarkProps) => (
  <span
    className={cn(
      "font-display inline-flex items-center gap-1.5 text-lg leading-none font-bold tracking-[-0.03em]",
      className,
    )}
  >
    <LogoMark className={cn("size-[1.15em]", markClassName)} />
    <span>vela</span>
  </span>
);
