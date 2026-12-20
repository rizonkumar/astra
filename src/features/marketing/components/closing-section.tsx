import { cn } from "@/lib/utils";

import { StartCta } from "./auth-cta";
import { H2, SPLIT, SPLIT_PICTURE, SPLIT_TEXT, WRAP } from "./section";

/** The dashboard's "Generate from a prompt" dialog, as a still. */
const GenerateShot = () => (
  <div
    role="img"
    aria-label="The Generate from a prompt dialog with a description of a habit tracker typed in"
    className="bg-popover keel-top flex flex-col gap-4 rounded-lg border p-5 text-[13px] select-none sm:p-6"
  >
    <p className="font-display text-lg font-semibold">Generate from a prompt</p>
    <div className="flex flex-col gap-2">
      <span className="font-medium">What should it build?</span>
      <span className="bg-muted min-h-24 rounded-sm border px-3 py-2.5 leading-relaxed">
        A habit tracker with a weekly grid, streak counts and a dark theme.
        <span
          aria-hidden
          className="bg-primary ml-px inline-block h-[1.1em] w-px align-middle"
        />
      </span>
    </div>
    <div className="flex items-center gap-2 font-medium">
      <span className="text-muted-foreground font-mono text-[11px]">⌘ ⇧ J</span>
      <span className="ml-auto flex h-8 items-center rounded-sm border px-3">
        Cancel
      </span>
      <span className="bg-primary text-primary-foreground flex h-8 items-center rounded-sm px-3">
        Generate
      </span>
    </div>
  </div>
);

export const ClosingSection = ({ authEnabled }: { authEnabled: boolean }) => (
  <section
    aria-labelledby="close-title"
    className="flex flex-col justify-center border-t py-20 md:py-28 lg:min-h-[calc(100svh_-_3.5rem)]"
  >
    <div className={cn(WRAP, SPLIT)}>
      <div className={SPLIT_TEXT}>
        <h2 id="close-title" className={H2}>
          Open a project and give the agent its first task
        </h2>
        <p className="text-foreground/80 mt-5 text-base leading-relaxed">
          Start blank, import a repository, or describe an app and let the agent
          write the first version.
        </p>
        <div className="mt-9">
          <StartCta authEnabled={authEnabled} className="w-full sm:w-fit" />
        </div>
      </div>
      <div className={SPLIT_PICTURE}>
        <GenerateShot />
      </div>
    </div>
  </section>
);
