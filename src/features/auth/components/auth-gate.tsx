"use client";

import { Authenticated, AuthLoading, Unauthenticated } from "convex/react";

import { isAuthConfigured } from "../lib/public-env";
import { AuthLoadingView } from "./auth-loading-view";
import { SignInRequiredView } from "./sign-in-required-view";

/** Renders app routes only for signed-in users; must sit inside the Convex + Clerk providers. */
export const AuthGate = ({ children }: { children: React.ReactNode }) => {
  // Fail closed: with no sign-in configured there is no provider to ask, so
  // never render the app instead of relying on callers to guard.
  if (!isAuthConfigured) return <SignInRequiredView />;
  return (
    <>
      <Authenticated>{children}</Authenticated>
      <Unauthenticated>
        <SignInRequiredView />
      </Unauthenticated>
      <AuthLoading>
        <AuthLoadingView />
      </AuthLoading>
    </>
  );
};
