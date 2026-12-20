import { LogoMark } from "@/components/brand/logo";
import { cn } from "@/lib/utils";

/**
 * Shared pieces of the faux Flint UI on the marketing page. Everything here is
 * an illustration: hidden from screen readers (the frame carries one label),
 * not focusable, and styled only with the app's own tokens.
 */

export type Layout = "agent" | "editor";

/** A placeholder line standing in for text the story doesn't need. */
export const Bar = ({ className }: { className?: string }) => (
  <span
    aria-hidden
    className={cn("bg-foreground/8 block h-2 rounded-full", className)}
  />
);

/** The tide model chip: AI context, so it uses `--ai`. */
export const ModelChip = ({
  model,
  className,
}: {
  model: string;
  className?: string;
}) => (
  <span
    className={cn(
      "text-ai inline-flex items-center gap-1.5 font-mono text-[11px]",
      className,
    )}
  >
    <span aria-hidden className="bg-ai size-1.5 rounded-full" />
    {model}
  </span>
);

/** The Editor | Agent switch from the IDE header; the active side carries the keel. */
export const LayoutSwitch = ({ active }: { active: Layout }) => (
  <span className="bg-background/60 flex h-7 items-center rounded-sm border p-0.5 text-[11.5px] font-medium">
    {(["editor", "agent"] as const).map((layout) => (
      <span
        key={layout}
        className={cn(
          "flex h-full items-center rounded-xs px-2.5 capitalize",
          layout === active
            ? "bg-muted text-foreground"
            : "text-muted-foreground",
        )}
      >
        {layout}
      </span>
    ))}
  </span>
);

interface AppWindowProps {
  /** One sentence describing the pictured UI for screen readers. */
  label: string;
  layout: Layout;
  /** Right side of the title bar. */
  meta?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}

/** The Flint app frame: title bar with project, layout switch and meta, then the body. */
export const AppWindow = ({
  label,
  layout,
  meta,
  className,
  children,
}: AppWindowProps) => (
  <div
    role="img"
    aria-label={label}
    className={cn(
      "mk-window bg-background relative flex flex-col overflow-hidden rounded-lg text-[12.5px] select-none",
      className,
    )}
  >
    <div
      aria-hidden
      className="bg-sidebar relative flex h-11 shrink-0 items-center gap-3 border-b px-3.5"
    >
      <LogoMark className="size-4" />
      <span className="text-muted-foreground flex min-w-0 items-center gap-1.5 truncate font-mono text-[11px]">
        <span className="text-foreground/90">brave-teal-otter</span>
        <span className="hidden sm:inline">/ main</span>
      </span>
      <span className="absolute left-1/2 hidden -translate-x-1/2 sm:block">
        <LayoutSwitch active={layout} />
      </span>
      <span className="ml-auto flex shrink-0 items-center gap-3">{meta}</span>
    </div>
    <div aria-hidden className="relative flex min-h-0 flex-1">
      {children}
    </div>
  </div>
);

/** The faux pointer. Its position is driven by the demo through CSS variables. */
export const FauxCursor = ({
  x,
  y,
  visible,
  pressed,
}: {
  x: number;
  y: number;
  visible: boolean;
  pressed: boolean;
}) => (
  <span
    aria-hidden
    className="pointer-events-none absolute top-0 left-0 z-30 transition-[transform,opacity] duration-[720ms] ease-[cubic-bezier(0.65,0,0.25,1)]"
    style={{
      transform: `translate3d(${x}px, ${y}px, 0)`,
      opacity: visible ? 1 : 0,
    }}
  >
    <svg
      viewBox="0 0 20 22"
      className={cn(
        "size-[22px] -translate-x-[3px] -translate-y-[2px] drop-shadow-[0_2px_3px_oklch(0_0_0/0.5)] transition-transform duration-150",
        pressed && "scale-[0.86]",
      )}
    >
      <path
        d="M3 2.2 L3 17.6 L7.1 13.8 L9.9 20 L12.6 18.8 L9.9 12.7 L15.6 12.6 Z"
        fill="var(--foreground)"
        stroke="var(--background)"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  </span>
);
