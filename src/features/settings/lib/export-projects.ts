import type { ConvexReactClient } from "convex/react";

import { api } from "../../../../convex/_generated/api";
import type { Doc } from "../../../../convex/_generated/dataModel";
import { createZip, type ZipEntry } from "./zip";

/** Folder-safe project name for the archive's top-level folders. */
const folderName = (name: string, taken: Set<string>) => {
  const base = name.replace(/[\\/:*?"<>|]+/g, "-").trim() || "project";
  let candidate = base;
  for (let n = 2; taken.has(candidate); n++) candidate = `${base}-${n}`;
  taken.add(candidate);
  return candidate;
};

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
 * Every project the user owns as one zip: `<project>/<path>` per file.
 * Binary files are fetched from storage. Reports progress as (done, total).
 */
export const exportAllProjects = async (
  convex: ConvexReactClient,
  onProgress?: (done: number, total: number) => void,
) => {
  const projects = await convex.query(api.projects.get, {});
  const encoder = new TextEncoder();
  const taken = new Set<string>();
  const entries: ZipEntry[] = [];

  for (const [index, project] of projects.entries()) {
    onProgress?.(index, projects.length);
    const root = folderName(project.name, taken);
    const files = await convex.query(api.files.getFiles, {
      projectId: project._id,
    });
    const byId = new Map(files.map((file) => [file._id as string, file]));
    for (const file of files) {
      if (file.type !== "file") continue;
      const path = `${root}/${pathOf(file, byId)}`;
      if (file.storageId) {
        const url = await convex.query(api.files.getFileUrl, { id: file._id });
        if (!url) continue;
        const response = await fetch(url);
        if (!response.ok) continue;
        entries.push({
          path,
          data: new Uint8Array(await response.arrayBuffer()),
        });
      } else {
        entries.push({ path, data: encoder.encode(file.content ?? "") });
      }
    }
  }
  onProgress?.(projects.length, projects.length);
  return { blob: createZip(entries), projects: projects.length };
};
