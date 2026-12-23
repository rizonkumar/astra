import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { SharedThreadView } from "@/features/sharing/components/shared-thread-view";
import { TURNS_PER_PAGE } from "@/features/sharing/lib/shared-page";
import { getSharedThread } from "@/features/sharing/server/shared-thread";
import { convex } from "@/lib/convex-server";
import { socialMetadata } from "@/lib/social-metadata";

import { api } from "../../../../../convex/_generated/api";

interface SharedThreadPageProps {
  params: Promise<{ token: string }>;
}

export const generateMetadata = async ({
  params,
}: SharedThreadPageProps): Promise<Metadata> => {
  const shared = await getSharedThread((await params).token);
  if (!shared) return { title: "Shared thread" };
  const { title } = shared;
  const description = "Read-only view of a thread, shared from Flint.";
  return {
    title,
    description,
    // The image is `opengraph-image.tsx` beside this file.
    ...socialMetadata(title, description, { image: false }),
  };
};

const SharedThreadPage = async ({ params }: SharedThreadPageProps) => {
  const { token } = await params;
  const shared = await getSharedThread(token);
  if (!shared) notFound();
  const { page } = await convex.query(api.threadSharing.listTurns, {
    token,
    version: shared.version,
    paginationOpts: { numItems: TURNS_PER_PAGE, cursor: null },
  });

  return (
    <SharedThreadView token={token} initial={shared} initialTurns={page} />
  );
};

export default SharedThreadPage;
