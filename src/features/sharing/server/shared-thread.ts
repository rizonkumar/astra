import "server-only";

import { cache } from "react";

import { isAuthConfigured } from "@/features/auth/lib/public-env";
import { convex } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";

/** What a shared thread's page starts from; null when its link is off. */
export const getSharedThread = cache(async (token: string) =>
  isAuthConfigured
    ? await convex.query(api.threadSharing.getShared, { token })
    : null,
);
