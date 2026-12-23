import { auth } from "@clerk/nextjs/server";
import type { Metadata } from "next";

import { isDevAuthServerEnabled } from "@/features/auth/lib/dev-auth-server";
import {
  isClerkConfigured,
  isDevAuthEnabled,
} from "@/features/auth/lib/public-env";
import { MarketingPage } from "@/features/marketing/components/marketing-page";
import { socialMetadata } from "@/lib/social-metadata";

const title = "Flint — an AI code editor that runs in your browser";
const description =
  "Edit with inline suggestions, run the app in a live preview, and hand tasks to an agent that changes your files. Bring your own key (Gemini has a free one) or a local model.";

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  alternates: { canonical: "/" },
  ...socialMetadata(title, description),
};

/**
 * Without Clerk/Convex env there is no session to read; everyone is a visitor.
 * In DEV-ONLY local mode (no Clerk) everyone is the local user, so signed in;
 * the client AuthGate still waits for Convex to accept the dev token.
 */
const isSignedIn = async () => {
  if (!isClerkConfigured) {
    return isDevAuthEnabled && isDevAuthServerEnabled();
  }
  const { userId } = await auth();
  return userId !== null;
};

/** The homepage, for everyone; signed in, its actions open the dashboard. */
const HomePage = async () => (
  <MarketingPage
    authEnabled={isClerkConfigured}
    signedIn={await isSignedIn()}
  />
);

export default HomePage;
