import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";

import { AgentShell } from "@/features/agent/components/agent-shell";

export const metadata: Metadata = { title: "Agent" };

/**
 * Agent layout. Signed-out visitors never reach it: the app providers wrap
 * every route except `/` in the auth gate.
 */
const AgentLayout = ({ children }: { children: ReactNode }) => (
  <Suspense>
    <AgentShell>{children}</AgentShell>
  </Suspense>
);

export default AgentLayout;
