import { FaGithub } from "react-icons/fa";

import { Button } from "@/components/ui/button";
import { REPO_URL } from "@/features/marketing/lib/content";
import { cn } from "@/lib/utils";

import { StartCta } from "./auth-cta";
import { STAGE_WRAP, WRAP } from "./section";
import { SparkField } from "./spark-field";
import { HeroDemo } from "./stage/hero-demo";

/** Staggered entrance, once on load (`animate-rise-in`). Transform and opacity only. */
const delay = (ms: number) => ({ animationDelay: `${ms}ms` });

export const Hero = ({ authEnabled }: { authEnabled: boolean }) => (
  <section
    id="top"
    aria-labelledby="hero-title"
    className="relative isolate overflow-x-clip pt-14 pb-6 md:pt-20 lg:pb-20"
  >
    <div className={cn(WRAP, "flex flex-col items-center text-center")}>
      <p className="animate-rise-in">
        <span className="text-muted-foreground inline-flex items-center gap-2 font-mono text-[11.5px] tracking-[0.04em]">
          <span className="text-foreground">Flint</span>
          <span aria-hidden className="bg-border h-3 w-px" />
          <span>
            AI code editor and agent
            <span className="hidden sm:inline">, in the browser</span>
          </span>
        </span>
      </p>
      <h1
        id="hero-title"
        className="font-display mt-6 max-w-[14ch] text-[clamp(3rem,7.2vw,6.5rem)] leading-[0.94] font-semibold tracking-[-0.045em] text-balance"
      >
        The agent that builds in your browser.
      </h1>
      <p
        style={delay(120)}
        className={cn(
          "animate-rise-in",
          "text-muted-foreground mt-7 max-w-[34rem] text-[17px] leading-relaxed text-pretty md:text-lg",
        )}
      >
        Describe the change. Flint plans it, edits your files and runs the app,
        on free Gemini, your own key, or a model on your laptop.
      </p>
      <div
        style={delay(200)}
        className={cn(
          "animate-rise-in",
          "mt-9 flex w-full flex-col gap-3 sm:w-auto sm:flex-row",
        )}
      >
        <StartCta authEnabled={authEnabled} className="h-11 px-6 text-[15px]" />
        <Button
          variant="outline"
          size="lg"
          className="h-11 bg-transparent px-6 text-[15px]"
          asChild
        >
          <a href={REPO_URL} target="_blank" rel="noreferrer">
            <FaGithub aria-hidden />
            Open source on GitHub
          </a>
        </Button>
      </div>
    </div>

    <div
      style={delay(320)}
      className="animate-rise-in relative mt-16 md:mt-[4.5rem]"
    >
      {/* Light field: a strike line across the window's top edge, light pooling
          above it, and sparks drifting up. Greyscale; drama from light, not hue. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 bottom-[calc(100%-24px)] h-[min(560px,70vh)]"
      >
        <div className="mk-pool absolute inset-0" />
        <SparkField />
      </div>
      <div aria-hidden className="mk-strike absolute inset-x-0 top-0 h-px" />
      <div className={cn(STAGE_WRAP, "relative")}>
        <HeroDemo />
      </div>
    </div>
  </section>
);
