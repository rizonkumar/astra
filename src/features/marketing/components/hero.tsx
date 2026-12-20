import { FaGithub } from "react-icons/fa";

import { Button } from "@/components/ui/button";
import { PROVIDER_COUNT, REPO_URL } from "@/features/marketing/lib/content";
import { cn } from "@/lib/utils";

import { StartCta } from "./auth-cta";
import { ProductShot } from "./product-shot";
import { SPLIT, SPLIT_PICTURE, SPLIT_TEXT, WRAP } from "./section";

const FACTS = [
  { label: "Models", value: `${PROVIDER_COUNT} providers` },
  { label: "Default", value: "Gemini free tier" },
  { label: "Preview", value: "WebContainers" },
  { label: "Saved keys", value: "AES-GCM at rest" },
];

const enter = (delay: number) => ({ animationDelay: `${delay}ms` });

export const Hero = ({ authEnabled }: { authEnabled: boolean }) => (
  <section
    id="top"
    aria-labelledby="hero-title"
    className="flex min-h-[calc(100svh-3.5rem)] items-center py-14 md:py-20"
  >
    <div className={cn(WRAP, SPLIT)}>
      <div className={SPLIT_TEXT}>
        <p className="label-micro animate-rise-in">
          AI code editor <span aria-hidden>·</span> runs in the browser
        </p>
        <h1
          id="hero-title"
          className="font-display animate-rise-in mt-5 text-[clamp(2.5rem,5.6vw,4.5rem)] leading-[0.98] font-bold tracking-[-0.03em] text-balance"
          style={enter(60)}
        >
          An AI code editor that runs in your browser
        </h1>
        <p
          className="text-foreground/80 animate-rise-in mt-6 max-w-md text-base leading-relaxed text-pretty"
          style={enter(140)}
        >
          Edit with inline suggestions, run the app in a live preview, and hand
          tasks to an agent that changes your files. Start free on Gemini or
          bring your own model.
        </p>
        <div
          className="animate-rise-in mt-9 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center"
          style={enter(220)}
        >
          <StartCta authEnabled={authEnabled} />
          <Button size="lg" variant="outline" asChild>
            <a href={REPO_URL} target="_blank" rel="noreferrer">
              <FaGithub />
              View the source
            </a>
          </Button>
        </div>
        <dl
          className="animate-rise-in bg-border mt-12 grid grid-cols-2 gap-px overflow-hidden rounded-lg border"
          style={enter(300)}
        >
          {FACTS.map(({ label, value }) => (
            <div
              key={label}
              className="bg-background flex flex-col gap-2 px-4 py-3"
            >
              <dt className="label-micro">{label}</dt>
              <dd className="font-mono text-[12.5px]">{value}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div
        className={cn(
          SPLIT_PICTURE,
          "animate-rise-in h-[360px] sm:h-[460px] lg:h-[560px]",
        )}
        style={enter(180)}
      >
        <ProductShot className="h-full w-full" />
      </div>
    </div>
  </section>
);
