import type { ConvexReactClient } from "convex/react";
import { toast } from "sonner";

import { createZip, type ZipEntry } from "@/features/settings/lib/zip";
import { buildPaths } from "@/lib/file-paths";
import { isSecretDir, isSecretFile } from "@/lib/secret-paths";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

/** Gives the browser time to start the download before the blob URL is freed. */
const REVOKE_DELAY_MS = 10_000;

/** `.env`, private keys and the like, which the zip leaves out. */
export const isLeftOutOfZip = (path: string) =>
  isSecretFile(path) || path.split("/").slice(0, -1).some(isSecretDir);

/**
 * "Download as zip": the project's files under one folder, saved by the
 * browser, without the ones that may hold secrets.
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
  let leftOut = 0;
  for (const file of files) {
    const relative = paths.get(file._id);
    if (file.type !== "file" || relative === undefined) continue;
    if (isLeftOutOfZip(relative)) {
      leftOut++;
      continue;
    }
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
  return { count: entries.length, leftOut };
};

const downloading = new Set<Id<"projects">>();

const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? "" : "s"}`;

/**
 * Downloads a project's zip and reports it in a toast, so it can be started
 * from a menu that closes. A second ask while one is building does nothing.
 */
export const downloadZipWithToast = async (
  convex: ConvexReactClient,
  projectId: Id<"projects">,
  projectName: string,
) => {
  if (downloading.has(projectId)) return;
  downloading.add(projectId);
  const id = `zip-${projectId}`;
  toast.loading("Building the zip…", { id });
  try {
    const { count, leftOut } = await downloadProjectZip(
      convex,
      projectId,
      projectName,
    );
    toast.success(`Downloaded ${plural(count, "file")}`, {
      id,
      description: leftOut
        ? `Left out ${plural(leftOut, "file")} that may hold secrets, such as .env.`
        : undefined,
    });
  } catch {
    toast.error("Couldn't build the zip. Try again.", { id });
  } finally {
    downloading.delete(projectId);
  }
};
