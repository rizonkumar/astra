import type { Metadata } from "next";

import { JoinProject } from "@/features/members/components/join-project";

export const metadata: Metadata = {
  title: "Join a project",
  // The address is the invite: keep it out of search and other sites' logs.
  robots: { index: false },
  referrer: "no-referrer",
};

const JoinPage = async ({ params }: { params: Promise<{ token: string }> }) => {
  const { token } = await params;
  return <JoinProject token={token} />;
};

export default JoinPage;
