import { cn } from "@/lib/utils";

/** The page's one content column: every section shares these left and right edges. */
export const WRAP =
  "mx-auto w-[min(calc(100%_-_2.5rem),1144px)] sm:w-[min(calc(100%_-_4rem),1144px)] lg:w-[min(calc(100%_-_6rem),1144px)]";

/** A two-column split: text in the first five columns, the picture in the last seven. */
export const SPLIT = "grid grid-cols-1 gap-12 lg:grid-cols-12 lg:gap-x-6";
export const SPLIT_TEXT = "flex flex-col lg:col-span-5 lg:pr-8";
export const SPLIT_PICTURE = "min-w-0 lg:col-span-7";

/** Every section heading, the closing one included, shares one size. */
export const H2 =
  "font-display max-w-3xl text-[clamp(1.75rem,3.6vw,3rem)] leading-[1.04] font-semibold tracking-[-0.025em] text-balance";

interface SectionProps {
  id: string;
  /** Panel number shown in the readout row, e.g. "02". */
  index: string;
  /** Panel name shown next to the number. */
  name: string;
  /** Right side of the readout row: a short fact in mono. */
  readout?: string;
  title: React.ReactNode;
  lede?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}

/**
 * A marketing section: an engraved readout row on a hairline (like a labelled
 * instrument panel), the heading, one or two lines, then the section's picture.
 */
export const Section = ({
  id,
  index,
  name,
  readout,
  title,
  lede,
  className,
  children,
}: SectionProps) => (
  <section
    id={id}
    aria-labelledby={`${id}-title`}
    className={cn(
      "flex scroll-mt-14 flex-col justify-center py-16 md:py-20 lg:min-h-[calc(100svh_-_3.5rem)]",
      className,
    )}
  >
    <div className={WRAP}>
      <div className="flex items-center justify-between gap-6 border-t pt-4">
        <p className="label-micro">
          <span className="text-foreground tabular-nums">{index}</span>
          <span aria-hidden className="mx-2">
            /
          </span>
          {name}
        </p>
        {readout ? (
          <p className="label-micro hidden text-right md:block">{readout}</p>
        ) : null}
      </div>
      <h2 id={`${id}-title`} className={cn(H2, "mt-8 md:mt-10")}>
        {title}
      </h2>
      {lede ? (
        <p className="text-foreground/80 mt-5 max-w-2xl text-[15px] leading-relaxed text-pretty md:text-base">
          {lede}
        </p>
      ) : null}
      <div className="mt-10 md:mt-14">{children}</div>
    </div>
  </section>
);
