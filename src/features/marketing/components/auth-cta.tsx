"use client";

import { SignInButton, SignUpButton } from "@clerk/nextjs";
import { ArrowRightIcon } from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { DASHBOARD_HREF } from "@/lib/routes";
import { cn } from "@/lib/utils";

type ButtonProps = React.ComponentProps<typeof Button>;

/** What the visitor can do: set Flint up, sign in, or go to their projects. */
export interface AuthState {
  /** False when Clerk/Convex env is missing: there is no sign-in to open. */
  authEnabled: boolean;
  /** Signed in: the actions lead to the dashboard instead of sign-up. */
  signedIn: boolean;
}

interface AuthCtaProps extends AuthState {
  size?: ButtonProps["size"];
  className?: string;
}

const ARROW =
  "transition-transform duration-(--duration-normal) ease-(--ease-out) group-hover:translate-x-0.5";

/**
 * The page's main action. Signed in, it opens the dashboard. Otherwise it
 * opens Clerk's sign-up modal; on a fresh clone without auth env it points
 * at the self-host steps instead.
 */
export const StartCta = ({
  authEnabled,
  signedIn,
  size = "lg",
  className,
}: AuthCtaProps) => {
  if (signedIn) {
    return (
      <Button size={size} className={cn("group", className)} asChild>
        <Link href={DASHBOARD_HREF}>
          Open dashboard
          <ArrowRightIcon className={ARROW} />
        </Link>
      </Button>
    );
  }

  if (!authEnabled) {
    return (
      <Button size={size} className={cn("group", className)} asChild>
        <a href="#self-host">
          Set up Flint
          <ArrowRightIcon className={ARROW} />
        </a>
      </Button>
    );
  }

  return (
    <SignUpButton mode="modal" forceRedirectUrl={DASHBOARD_HREF}>
      <Button size={size} className={cn("group", className)}>
        Start building
        <ArrowRightIcon className={ARROW} />
      </Button>
    </SignUpButton>
  );
};

/** Header sign-in. Renders nothing when auth isn't configured or the visitor is signed in. */
export const SignInCta = ({
  authEnabled,
  signedIn,
  size = "sm",
  className,
}: AuthCtaProps) =>
  authEnabled && !signedIn ? (
    <SignInButton mode="modal" forceRedirectUrl={DASHBOARD_HREF}>
      <Button variant="ghost" size={size} className={className}>
        Sign in
      </Button>
    </SignInButton>
  ) : null;
