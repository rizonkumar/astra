import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";

import { AgentShell } from "@/features/agent/components/agent-shell";
import { AiOffRedirect } from "@/features/agent/components/ai-off-redirect";

export const metadata: Metadata = { title: "Agent" };

/**
 * Agent layout. Signed-out visitors never reach it: the app providers wrap
 * every route except `/` in the auth gate. With AI features off it sends the
 * visitor to the Editor instead.
 */
const AgentLayout = ({ children }: { children: ReactNode }) => (
  <Suspense>
    <AiOffRedirect>
      <AgentShell>{children}</AgentShell>
    </AiOffRedirect>
  </Suspense>
);

export default AgentLayout;
