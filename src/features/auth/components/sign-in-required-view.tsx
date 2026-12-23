"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { Wordmark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";

import { PRIVACY_HREF, TERMS_HREF } from "@/lib/routes";

import { SignInCta } from "./sign-in-cta";

const LEGAL_LINK =
  "hover:text-foreground underline underline-offset-4 transition-colors duration-(--duration-fast)";

/** This page's address, so an invite or a thread link survives signing in. */
const usePageUrl = () => {
  const pathname = usePathname();
  return typeof window === "undefined"
    ? pathname
    : `${pathname}${window.location.search}`;
};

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
        <SignInCta returnTo={usePageUrl()}>
          <Button size="lg">Sign in to Flint</Button>
        </SignInCta>
        <Button size="lg" variant="outline" asChild>
          <Link href="/">See what Flint does</Link>
        </Button>
      </div>
      <p className="text-muted-foreground mt-8 text-xs leading-relaxed">
        By signing in you agree to the{" "}
        <Link href={TERMS_HREF} className={LEGAL_LINK}>
          terms
        </Link>{" "}
        and the{" "}
        <Link href={PRIVACY_HREF} className={LEGAL_LINK}>
          privacy policy
        </Link>
        .
      </p>
    </div>
  </main>
);
