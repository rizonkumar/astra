import { LogoMark } from "@/components/brand/logo";
import { cn } from "@/lib/utils";

interface WindowFrameProps {
  /** Describes the pictured UI for screen readers; the mock itself is hidden from them. */
  label: string;
  /** Breadcrumb shown in the title bar, e.g. `brave-teal-otter / src/app.tsx`. */
  path: string;
  /** Right side of the title bar, e.g. a model chip. */
  meta?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}

/** Flint window chrome around a static product mock. */
export const WindowFrame = ({
  label,
  path,
  meta,
  className,
  children,
}: WindowFrameProps) => (
  <div
    role="img"
    aria-label={label}
    className={cn(
      "bg-background flex flex-col overflow-hidden rounded-lg border text-[12px] select-none",
      className,
    )}
  >
    <div className="bg-sidebar flex h-9 shrink-0 items-center gap-2 border-b px-3">
      <LogoMark className="size-3.5" />
      <span className="text-muted-foreground truncate font-mono text-[11px]">
        {path}
      </span>
      {meta ? <span className="ml-auto shrink-0">{meta}</span> : null}
    </div>
    {children}
  </div>
);

/** The tide model chip: AI-authored context, so it uses `--ai`. */
export const ModelChip = ({ model }: { model: string }) => (
  <span className="text-ai inline-flex items-center gap-1.5 font-mono text-[10.5px]">
    <span aria-hidden className="bg-ai size-1.5 rounded-full" />
    {model}
  </span>
);
