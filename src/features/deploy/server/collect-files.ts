import "server-only";

import { ALWAYS_IGNORED } from "@/features/projects/lib/local-folder/scan";
import { convex } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { DeployFile } from "./vercel";

const PAGE = { numItems: 100, maximumBytesRead: 4 * 1024 * 1024 };
/** Keeps one deploy's upload bounded. */
const MAX_DEPLOY_BYTES = 100 * 1024 * 1024;

/** Dependencies, git data and build output never go up (paths relative to the upload root). */
const isIgnored = (path: string) =>
  path.split("/").some((name) => ALWAYS_IGNORED.has(name));

/**
 * Every project file as bytes. With `under`, only files in that folder,
 * with paths relative to it (Netlify's publish folder).
 */
export const collectProjectFiles = async (
  projectId: Id<"projects">,
  internalKey: string,
  under = "",
): Promise<DeployFile[]> => {
  const encoder = new TextEncoder();
  const prefix = under ? `${under}/` : "";
  const files: DeployFile[] = [];
  let bytes = 0;
  let cursor: string | null = null;
  for (;;) {
    const page: {
      files: { path: string; content?: string; storageUrl: string | null }[];
      isDone: boolean;
      continueCursor: string;
    } = await convex.query(api.git.listFilesPage, {
      internalKey,
      projectId,
      paginationOpts: { ...PAGE, cursor },
    });
    for (const file of page.files) {
      if (prefix && !file.path.startsWith(prefix)) continue;
      const path = file.path.slice(prefix.length);
      if (isIgnored(path)) continue;
      let data: Uint8Array;
      if (file.content !== undefined) {
        data = encoder.encode(file.content);
      } else if (file.storageUrl) {
        const response = await fetch(file.storageUrl);
        if (!response.ok) throw new Error(`Couldn't read ${file.path}`);
        data = new Uint8Array(await response.arrayBuffer());
      } else {
        continue;
      }
      bytes += data.byteLength;
      if (bytes > MAX_DEPLOY_BYTES) {
        throw new Error(
          "This project is over 100 MB, too large to deploy from Flint.",
        );
      }
      files.push({ path, data });
    }
    if (page.isDone) break;
    cursor = page.continueCursor;
  }
  return files;
};
