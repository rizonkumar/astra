"use client";

import { useAuth } from "@clerk/nextjs";
import { useEffect } from "react";

import { claimDrafts } from "../store/use-draft-store";

/**
 * Unsent messages stay with the account that typed them: signing out, or in as
 * someone else, forgets them. Waits for Clerk, whose answer is definite (a
 * slow or dropped connection doesn't sign anyone out). Renders nothing.
 */
export const ForgetDraftsSignedOut = () => {
  const { isLoaded, userId } = useAuth();

  useEffect(() => {
    if (isLoaded) void claimDrafts(userId ?? null);
  }, [isLoaded, userId]);

  return null;
};
