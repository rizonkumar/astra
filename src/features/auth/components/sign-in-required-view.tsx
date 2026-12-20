"use client";

import { SignInButton } from "@clerk/nextjs";
import Link from "next/link";

import { Wordmark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";

/** Shown on app routes when the visitor is signed out. */
export const SignInRequiredView = () => (
  <main className="bg-background flex min-h-dvh items-center px-6 py-16">
    <div className="mx-auto w-full max-w-md">
      <Link href="/" aria-label="Flint home" className="inline-flex rounded-sm">
        <Wordmark className="text-2xl" />
      </Link>
      <p className="label-micro mt-10">Signed out</p>
      <h1 className="font-display mt-3 text-3xl font-semibold tracking-[-0.02em]">
        Sign in to open your projects
      </h1>
      <p className="text-muted-foreground mt-3 text-[15px] leading-relaxed">
        Projects, conversations and saved keys belong to your account.
      </p>
      <div className="mt-8 flex flex-wrap gap-2">
        <SignInButton mode="modal">
          <Button size="lg">Sign in to Flint</Button>
        </SignInButton>
        <Button size="lg" variant="outline" asChild>
          <Link href="/">See what Flint does</Link>
        </Button>
      </div>
    </div>
  </main>
);
