import type { ConvexReactClient } from "convex/react";

import { createZip, type ZipEntry } from "@/features/settings/lib/zip";
import { buildPaths } from "@/lib/file-paths";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

/** Gives the browser time to start the download before the blob URL is freed. */
const REVOKE_DELAY_MS = 10_000;

/**
 * "Download as zip": the project's files under one folder, saved by the
 * browser. The fallback where folder sync isn't supported.
 */
export const downloadProjectZip = async (
  convex: ConvexReactClient,
  projectId: Id<"projects">,
  projectName: string,
) => {
  const files = await convex.query(api.files.getFiles, { projectId });
  const paths = buildPaths(files);
  const encoder = new TextEncoder();
  const root = projectName.replace(/[\\/:*?"<>|]+/g, "-").trim() || "project";
  const entries: ZipEntry[] = [];
  for (const file of files) {
    const relative = paths.get(file._id);
    if (file.type !== "file" || relative === undefined) continue;
    const path = `${root}/${relative}`;
    if (!file.storageId) {
      entries.push({ path, data: encoder.encode(file.content ?? "") });
      continue;
    }
    const url = await convex.query(api.files.getFileUrl, { id: file._id });
    const response = url ? await fetch(url) : null;
    if (!response?.ok) throw new Error(`Couldn't download ${path}`);
    entries.push({ path, data: new Uint8Array(await response.arrayBuffer()) });
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(createZip(entries));
  link.download = `${root}.zip`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), REVOKE_DELAY_MS);
  return entries.length;
};
