import { cn } from "@/lib/utils";

/** The page's text column: every chapter shares these left and right edges. */
export const WRAP =
  "mx-auto w-[min(calc(100%_-_2.5rem),1280px)] sm:w-[min(calc(100%_-_4rem),1280px)] lg:w-[min(calc(100%_-_6rem),1280px)] xl:w-[min(calc(100%_-_10rem),1280px)]";

/** Product shots share the text column's edges, as on every page they sit on. */
export const STAGE_WRAP = WRAP;

/** Every chapter heading shares one size. */
export const H2 =
  "font-display text-[clamp(2.5rem,5vw,4.5rem)] leading-[0.98] font-semibold tracking-[-0.04em] text-balance";

interface ChapterProps {
  id: string;
  /** Mono label on the keel rule, e.g. "Agent & Editor". */
  label: string;
  title: React.ReactNode;
  /** At most two sentences. */
  lede: React.ReactNode;
  /** Sits opposite the heading on wide screens: a toggle or a link. */
  aside?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}

/**
 * One chapter, one idea: a keel rule with its label, a large heading, a line
 * or two, then one large picture.
 */
export const Chapter = ({
  id,
  label,
  title,
  lede,
  aside,
  className,
  children,
}: ChapterProps) => (
  <section
    id={id}
    aria-labelledby={`${id}-title`}
    className={cn("scroll-mt-14 py-20 md:py-28 lg:py-32", className)}
  >
    <div className={WRAP}>
      <div className="relative border-t pt-5">
        <span
          aria-hidden
          className="bg-primary absolute -top-px left-0 h-0.5 w-8"
        />
        <p className="label-micro">{label}</p>
      </div>
      <div className="mt-8 grid gap-6 md:mt-10 lg:grid-cols-12 lg:gap-x-6">
        <h2 id={`${id}-title`} className={cn(H2, "lg:col-span-7")}>
          {title}
        </h2>
        <div className="flex flex-col gap-7 lg:col-span-4 lg:col-start-9 lg:pt-3">
          <p className="text-muted-foreground max-w-md text-[17px] leading-relaxed text-pretty">
            {lede}
          </p>
          {aside}
        </div>
      </div>
    </div>
    <div className="mt-12 md:mt-16">{children}</div>
  </section>
);
