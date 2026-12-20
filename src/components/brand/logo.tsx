import { cn } from "@/lib/utils";

/** Path data for the flint mark on a 32×32 grid: two facets of a knapped shard and a spark. Shared with the OG image. */
export const MARK_PATHS = [
  "M20.70 4.00 L25.22 13.03 L10.42 19.37 L11.70 12.00Z",
  "M26.07 14.73 L26.20 15.00 L18.70 28.00 L9.70 23.50 L10.03 21.61Z",
  "M8.20 3.50 L9.10 6.10 L11.70 7.00 L9.10 7.90 L8.20 10.50 L7.30 7.90 L4.70 7.00 L7.30 6.10Z",
] as const;

interface LogoMarkProps {
  className?: string;
  /** Accessible name. Omit when the mark sits next to visible "flint" text. */
  title?: string;
}

/** The Flint mark: a faceted shard split by a seam, with a spark. Uses the foreground colour by default. */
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
    {MARK_PATHS.map((d) => (
      <path key={d} d={d} />
    ))}
  </svg>
);

interface WordmarkProps {
  className?: string;
  markClassName?: string;
}

/** Flint mark plus the lowercase "flint" wordmark in the display face. */
export const Wordmark = ({ className, markClassName }: WordmarkProps) => (
  <span
    className={cn(
      "font-display inline-flex items-center gap-1.5 text-lg leading-none font-bold tracking-[-0.03em]",
      className,
    )}
  >
    <LogoMark className={cn("size-[1.15em]", markClassName)} />
    <span>flint</span>
  </span>
);
