import type { ConvexReactClient } from "convex/react";

import { createZip, type ZipEntry } from "@/features/settings/lib/zip";

import { api } from "../../../../convex/_generated/api";
import type { Doc, Id } from "../../../../convex/_generated/dataModel";

const pathOf = (file: Doc<"files">, byId: Map<string, Doc<"files">>) => {
  const parts = [file.name];
  let parent = file.parentId ? byId.get(file.parentId) : undefined;
  while (parent) {
    parts.unshift(parent.name);
    parent = parent.parentId ? byId.get(parent.parentId) : undefined;
  }
  return parts.join("/");
};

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
  const byId = new Map(files.map((file) => [file._id as string, file]));
  const encoder = new TextEncoder();
  const root = projectName.replace(/[\\/:*?"<>|]+/g, "-").trim() || "project";
  const entries: ZipEntry[] = [];
  for (const file of files) {
    if (file.type !== "file") continue;
    const path = `${root}/${pathOf(file, byId)}`;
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
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  return entries.length;
};
