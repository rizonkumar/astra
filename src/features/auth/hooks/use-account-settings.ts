"use client";

import { useClerk } from "@clerk/nextjs";
import { toast } from "sonner";

import { isDevAuthEnabled } from "../lib/public-env";

const useClerkAccountSettings = () => {
  const clerk = useClerk();
  return () => clerk.openUserProfile();
};

const openLocalAccountSettings = () => {
  toast.info("Connect GitHub needs Clerk", {
    description:
      "Local mode has no accounts. Add Clerk keys to .env.local to connect GitHub, or set GITHUB_TOKEN to import public repositories.",
  });
};

const useLocalAccountSettings = () => openLocalAccountSettings;

/**
 * Opens the account settings (where GitHub is connected). Clerk's profile
 * modal normally; in DEV-ONLY local mode, a note that this needs Clerk.
 */
export const useOpenAccountSettings = isDevAuthEnabled
  ? useLocalAccountSettings
  : useClerkAccountSettings;
