import { auth } from "@clerk/nextjs/server";
import type { Metadata } from "next";

import { AuthGate } from "@/features/auth/components/auth-gate";
import { isDevAuthServerEnabled } from "@/features/auth/lib/dev-auth-server";
import {
  isClerkConfigured,
  isDevAuthEnabled,
} from "@/features/auth/lib/public-env";
import { MarketingPage } from "@/features/marketing/components/marketing-page";
import { ProjectsView } from "@/features/projects/components/projects-view";

const title = "Flint — an AI code editor that runs in your browser";
const description =
  "Edit with inline suggestions, run the app in a live preview, and hand tasks to an agent that changes your files. Free on Gemini, or bring your own model.";

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  alternates: { canonical: "/" },
  openGraph: { title, description },
  twitter: { title, description },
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

const HomePage = async () => {
  if (!(await isSignedIn())) {
    return <MarketingPage authEnabled={isClerkConfigured} />;
  }

  return (
    <AuthGate>
      <ProjectsView />
    </AuthGate>
  );
};

export default HomePage;
