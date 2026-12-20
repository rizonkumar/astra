"use client";

import { CheckIcon, KeyRoundIcon, LaptopIcon, SparkleIcon } from "lucide-react";
import { useState } from "react";

import {
  DEFAULT_PROVIDER_ID,
  PROVIDERS,
  type ProviderAccess,
} from "@/features/marketing/lib/content";
import { cn } from "@/lib/utils";

import { Chapter, WRAP } from "./section";

const ACCESS: Record<
  ProviderAccess,
  { text: string; icon: typeof KeyRoundIcon }
> = {
  free: { text: "Free tier key", icon: SparkleIcon },
  key: { text: "Your key, encrypted at rest", icon: KeyRoundIcon },
  local: { text: "No key. Runs on your machine", icon: LaptopIcon },
};

/** Chapter 2: every provider as a typographic index that drives a model picker. */
export const ModelsChapter = () => {
  const [selectedId, setSelectedId] = useState(DEFAULT_PROVIDER_ID);
  const selected =
    PROVIDERS.find((provider) => provider.id === selectedId) ?? PROVIDERS[0];
  const access = ACCESS[selected.access];
  const AccessIcon = access.icon;

  return (
    <Chapter
      id="models"
      label="Models"
      title="Any model, including the one on your laptop."
      lede="Start free on Gemini, bring a key for the big labs, or point Flint at Ollama and keep the whole loop on your machine."
    >
      <div className={cn(WRAP, "grid gap-10 lg:grid-cols-12 lg:gap-6")}>
        <ul
          aria-label="Providers"
          className="flex flex-wrap gap-x-5 gap-y-1 lg:col-span-5 lg:flex-col lg:gap-0"
        >
          {PROVIDERS.map((provider) => {
            const active = provider.id === selected.id;
            return (
              <li key={provider.id}>
                <button
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSelectedId(provider.id)}
                  onMouseEnter={() => setSelectedId(provider.id)}
                  className={cn(
                    "font-display group relative flex min-h-11 items-center text-[clamp(1.75rem,3.6vw,3.25rem)] leading-[1.08] font-semibold tracking-[-0.035em] transition-colors duration-(--duration-normal) lg:pl-6",
                    active
                      ? "text-foreground"
                      : "text-foreground/45 hover:text-foreground/75",
                  )}
                >
                  <span
                    aria-hidden
                    className={cn(
                      "bg-primary absolute top-1/2 left-0 hidden h-[0.6em] w-0.5 -translate-y-1/2 transition-[opacity,transform] duration-(--duration-normal) lg:block",
                      active
                        ? "scale-y-100 opacity-100"
                        : "scale-y-0 opacity-0",
                    )}
                  />
                  {provider.label}
                </button>
              </li>
            );
          })}
        </ul>

        <div className="lg:col-span-7">
          <div
            aria-live="polite"
            className="mk-window bg-background flex h-full min-h-[440px] flex-col overflow-hidden rounded-lg"
          >
            <div className="bg-sidebar flex h-11 items-center gap-3 border-b px-4">
              <span className="label-micro">Model</span>
              <span className="text-muted-foreground ml-auto flex items-center gap-1.5 text-[12px]">
                <AccessIcon className="size-3.5 stroke-[1.5]" />
                {access.text}
              </span>
            </div>

            <div className="flex items-baseline justify-between gap-4 px-5 pt-6 pb-4">
              <p className="font-display text-2xl font-semibold tracking-[-0.02em]">
                {selected.label}
              </p>
              {selected.id === DEFAULT_PROVIDER_ID ? (
                <span className="label-micro text-foreground">Default</span>
              ) : null}
            </div>

            {selected.models.length ? (
              <ul className="flex flex-col px-2">
                {selected.models.map((model, index) => (
                  <li
                    key={`${selected.id}-${model.id}`}
                    style={{ animationDelay: `${index * 40}ms` }}
                    className={cn(
                      "animate-rise-in flex h-12 items-center gap-3 rounded-sm px-3",
                      index === 0 && "bg-muted/70 keel-left",
                    )}
                  >
                    <span className="flex size-4 items-center justify-center">
                      {index === 0 ? <CheckIcon className="size-3.5" /> : null}
                    </span>
                    <span className="text-[14px] font-medium">
                      {model.label}
                    </span>
                    <span className="text-muted-foreground hidden truncate font-mono text-[11.5px] sm:inline">
                      {model.id}
                    </span>
                    {model.context ? (
                      <span className="text-muted-foreground ml-auto font-mono text-[11.5px] tabular-nums">
                        {model.context}
                      </span>
                    ) : null}
                  </li>
                ))}
                {selected.moreModels > 0 ? (
                  <li className="text-muted-foreground flex h-10 items-center px-10 text-[13px]">
                    and {selected.moreModels} more
                  </li>
                ) : null}
              </ul>
            ) : (
              <div className="animate-rise-in flex flex-col gap-4 px-5">
                <p className="text-foreground/90 max-w-sm text-[15px] leading-relaxed">
                  Flint lists the models you have pulled, straight from your
                  Ollama server.
                </p>
                <p className="bg-card text-muted-foreground w-fit rounded-sm border px-3 py-2 font-mono text-[12px]">
                  http://localhost:11434
                </p>
                <ul className="mt-1 flex flex-col font-mono text-[12px]">
                  {["qwen2.5-coder:7b · 4.7B", "llama3.2:latest · 3.2B"].map(
                    (model) => (
                      <li
                        key={model}
                        className="text-muted-foreground flex h-8 items-center gap-2"
                      >
                        <span className="bg-success size-1.5 rounded-full" />
                        {model}
                      </li>
                    ),
                  )}
                </ul>
              </div>
            )}

            <div className="mt-auto border-t px-4 py-3">
              <div className="bg-card flex items-center gap-2 rounded-lg border px-3.5 py-3">
                <span className="text-muted-foreground text-[13px]">
                  Ask Flint to build…
                </span>
                <span className="text-ai ml-auto flex items-center gap-1.5 font-mono text-[11px]">
                  <span aria-hidden className="bg-ai size-1.5 rounded-full" />
                  {selected.models[0]?.id ?? "ollama"}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Chapter>
  );
};
