import "server-only";

import { ALWAYS_IGNORED } from "@/features/projects/lib/local-folder/scan";
import { isSafeZipPath } from "@/features/settings/lib/zip";
import { convex } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { isInNeverDeployedDir, isSecretFile } from "../lib/secret-paths";
import type { DeployFile } from "./vercel";

const PAGE = { numItems: 100, maximumBytesRead: 4 * 1024 * 1024 };
/** Keeps one deploy's upload bounded. */
const MAX_DEPLOY_BYTES = 100 * 1024 * 1024;

const FETCH_TIMEOUT_MS = 30_000;

/**
 * What never goes up (paths relative to the upload root): secrets and host
 * state always; dependencies and build output too when the whole project is
 * uploaded. Inside an explicit publish folder, a nested `build/` or `dist/`
 * is part of the site, so only the always-excluded names apply.
 */
const isIgnored = (path: string, publishing: boolean) => {
  if (isSecretFile(path) || isInNeverDeployedDir(path)) return true;
  if (publishing) return false;
  return path.split("/").some((name) => ALWAYS_IGNORED.has(name));
};

/** Bytes of a stored file, refusing error pages, redirects and oversized bodies. */
const readStoredFile = async (url: string, path: string, budget: number) => {
  const response = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Couldn't read ${path}`);
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > budget) throw new TooLargeError();
  return new Uint8Array(await response.arrayBuffer());
};

class TooLargeError extends Error {
  constructor() {
    super("This project is over 100 MB, too large to deploy from Flint.");
  }
}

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
      if (isIgnored(path, Boolean(under)) || !isSafeZipPath(path)) continue;
      let data: Uint8Array;
      if (file.content !== undefined) {
        data = encoder.encode(file.content);
      } else if (file.storageUrl) {
        data = await readStoredFile(
          file.storageUrl,
          file.path,
          MAX_DEPLOY_BYTES - bytes,
        );
      } else {
        continue;
      }
      bytes += data.byteLength;
      if (bytes > MAX_DEPLOY_BYTES) {
        throw new TooLargeError();
      }
      files.push({ path, data });
    }
    if (page.isDone) break;
    cursor = page.continueCursor;
  }
  return files;
};
