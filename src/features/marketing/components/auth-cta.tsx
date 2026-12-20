"use client";

import { SignInButton, SignUpButton } from "@clerk/nextjs";
import { ArrowRightIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type ButtonProps = React.ComponentProps<typeof Button>;

interface AuthCtaProps {
  /** False when Clerk/Convex env is missing: there is no sign-in to open. */
  authEnabled: boolean;
  size?: ButtonProps["size"];
  className?: string;
}

/**
 * The page's main action. Opens Clerk's sign-up modal; on a fresh clone
 * without auth env it points at the self-host steps instead.
 */
export const StartCta = ({
  authEnabled,
  size = "lg",
  className,
}: AuthCtaProps) => {
  if (!authEnabled) {
    return (
      <Button size={size} className={cn("group", className)} asChild>
        <a href="#self-host">
          Set up Flint
          <ArrowRightIcon className="transition-transform duration-(--duration-normal) ease-(--ease-out) group-hover:translate-x-0.5" />
        </a>
      </Button>
    );
  }

  return (
    <SignUpButton mode="modal">
      <Button size={size} className={cn("group", className)}>
        Start building
        <ArrowRightIcon className="transition-transform duration-(--duration-normal) ease-(--ease-out) group-hover:translate-x-0.5" />
      </Button>
    </SignUpButton>
  );
};

/** Header sign-in. Renders nothing when auth isn't configured. */
export const SignInCta = ({
  authEnabled,
  size = "sm",
  className,
}: AuthCtaProps) =>
  authEnabled ? (
    <SignInButton mode="modal">
      <Button variant="ghost" size={size} className={className}>
        Sign in
      </Button>
    </SignInButton>
  ) : null;
