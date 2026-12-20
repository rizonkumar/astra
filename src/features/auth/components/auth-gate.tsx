"use client";

import { Authenticated, AuthLoading, Unauthenticated } from "convex/react";

import { AuthLoadingView } from "./auth-loading-view";
import { SignInRequiredView } from "./sign-in-required-view";

/** Renders app routes only for signed-in users; must sit inside the Convex + Clerk providers. */
export const AuthGate = ({ children }: { children: React.ReactNode }) => (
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
