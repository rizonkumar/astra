import { LogoMark } from "@/components/brand/logo";
import { cn } from "@/lib/utils";

import { StartCta } from "./auth-cta";
import { WRAP } from "./section";
import { SparkField } from "./spark-field";

/** The close: the brand line set large over a struck horizon. */
export const ClosingSection = ({ authEnabled }: { authEnabled: boolean }) => (
  <section
    aria-labelledby="closing-title"
    className="relative isolate overflow-hidden pt-24 pb-36 md:pt-32 md:pb-44"
  >
    <div
      aria-hidden
      className="pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-[80%]"
    >
      <div className="mk-pool-up absolute inset-0" />
      <SparkField horizonOffset={2} />
    </div>
    <div aria-hidden className="mk-strike absolute inset-x-0 bottom-0 h-px" />
    <div className={cn(WRAP, "flex flex-col items-center text-center")}>
      <LogoMark className="size-12 md:size-14" />
      <h2
        id="closing-title"
        className="font-display mt-10 text-[clamp(3rem,7.2vw,6.5rem)] leading-[0.92] font-semibold tracking-[-0.05em] text-balance"
      >
        Strike once.
        <br />
        <span className="text-muted-foreground">Ship the rest.</span>
      </h2>
      <p className="text-muted-foreground mt-8 max-w-md text-[17px] leading-relaxed text-pretty">
        Open a project, say what you want, and review what comes back.
      </p>
      <StartCta
        authEnabled={authEnabled}
        className="mt-10 h-12 w-full px-7 text-[15px] sm:w-auto"
      />
    </div>
  </section>
);
