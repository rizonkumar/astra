"use client";

import { SignInButton } from "@clerk/nextjs";
import { Slot } from "@radix-ui/react-slot";

import { isDevAuthEnabled } from "../lib/public-env";

interface SignInCtaProps {
  /** A single button element, like Clerk's `SignInButton` child. */
  children: React.ReactNode;
  /** Where to go once signed in, e.g. back to the page that asked for it. */
  returnTo?: string;
}

/**
 * Wraps a button so it opens sign-in. With Clerk that's the Clerk modal; in
 * DEV-ONLY local mode the visitor is always signed in, so a reload is enough.
 */
export const SignInCta = ({ children, returnTo }: SignInCtaProps) =>
  isDevAuthEnabled ? (
    <Slot onClick={() => window.location.reload()}>{children}</Slot>
  ) : (
    <SignInButton
      mode="modal"
      forceRedirectUrl={returnTo}
      signUpForceRedirectUrl={returnTo}
    >
      {children}
    </SignInButton>
  );
