"use client";

import { SignInButton, SignUpButton } from "@clerk/nextjs";
import { ArrowRightIcon } from "lucide-react";

import { Wordmark } from "@/components/brand/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { PROVIDER_LIST } from "@/lib/ai/model-ref";

import { ProductShot } from "./product-shot";

export const UnauthenticatedView = () => (
  <div className="bg-background flex min-h-dvh flex-col overflow-x-clip">
    <header className="flex h-14 items-center justify-between px-5 md:px-10">
      <Wordmark className="text-xl" />
      <div className="flex items-center gap-1">
        <ThemeToggle />
        <SignInButton mode="modal">
          <Button variant="ghost" size="sm">
            Sign in
          </Button>
        </SignInButton>
      </div>
    </header>

    <main className="grid flex-1 items-center gap-12 px-5 pt-8 pb-0 md:px-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16 lg:pb-16">
      <section className="flex max-w-xl flex-col">
        <p className="label-micro">AI code editor · in the browser</p>
        <h1 className="font-display mt-5 text-[clamp(2.5rem,6vw,4.5rem)] leading-[0.98] font-bold tracking-[-0.03em] text-balance">
          Ship code with any model at the helm.
        </h1>
        <p className="text-muted-foreground mt-6 max-w-md text-[15px] leading-relaxed">
          Vela pairs a fast editor and live preview with an agent that edits
          your files. Start free on Gemini, bring your own key, or run fully
          local with Ollama.
        </p>
        <div className="mt-9 flex flex-wrap items-center gap-2">
          <SignUpButton mode="modal">
            <Button size="lg">
              Start building
              <ArrowRightIcon />
            </Button>
          </SignUpButton>
          <SignInButton mode="modal">
            <Button size="lg" variant="outline">
              I have an account
            </Button>
          </SignInButton>
        </div>
        <div className="mt-14 flex flex-col gap-3">
          <span className="label-micro">Runs on</span>
          <ul className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1.5 text-sm font-medium">
            {PROVIDER_LIST.map((provider) => (
              <li key={provider.id}>{provider.label}</li>
            ))}
          </ul>
        </div>
      </section>

      <div className="relative -mr-5 h-[340px] sm:h-[420px] md:-mr-10 lg:mr-0 lg:h-[520px]">
        <ProductShot className="absolute inset-y-0 left-0 w-[min(100%_+_3rem,880px)] lg:w-full" />
      </div>
    </main>
  </div>
);
