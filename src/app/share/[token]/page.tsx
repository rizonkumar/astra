import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";

import { isAuthConfigured } from "@/features/auth/lib/public-env";
import { SharedProjectView } from "@/features/sharing/components/shared-project-view";
import { socialMetadata } from "@/lib/social-metadata";
import { convex } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";

interface SharePageProps {
  params: Promise<{ token: string }>;
}

/** One fetch per request, shared by the metadata and the page. */
const getSharedProject = cache(async (token: string) =>
  isAuthConfigured
    ? await convex.query(api.sharing.getShared, { token })
    : null,
);

export const generateMetadata = async ({
  params,
}: SharePageProps): Promise<Metadata> => {
  const shared = await getSharedProject((await params).token);
  if (!shared) return { title: "Shared project" };
  const title = shared.name;
  const description = `Read-only view of ${shared.name}, shared from Flint.`;
  // Without these a pasted link would show the homepage's title.
  return {
    title,
    description,
    ...socialMetadata(title, description),
  };
};

const SharePage = async ({ params }: SharePageProps) => {
  const { token } = await params;
  const shared = await getSharedProject(token);
  if (!shared) notFound();

  return <SharedProjectView token={token} initialName={shared.name} />;
};

export default SharePage;
