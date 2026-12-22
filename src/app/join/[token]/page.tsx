import type { Metadata } from "next";

import { JoinProject } from "@/features/members/components/join-project";
import { socialMetadata } from "@/lib/social-metadata";

export const metadata: Metadata = {
  title: "Join a project",
  ...socialMetadata(
    "Join a project on Flint",
    "Someone invited you to work on a project together.",
  ),
  // The address is the invite: keep it out of search and other sites' logs.
  robots: { index: false },
  referrer: "no-referrer",
};

const JoinPage = async ({ params }: { params: Promise<{ token: string }> }) => {
  const { token } = await params;
  return <JoinProject token={token} />;
};

export default JoinPage;
