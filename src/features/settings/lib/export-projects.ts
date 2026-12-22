import type { ConvexReactClient } from "convex/react";

import { api } from "../../../../convex/_generated/api";
import type { Doc } from "../../../../convex/_generated/dataModel";
import { createZip, type ZipEntry } from "./zip";

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

/**
 * One safe path segment: no separators, control characters, `.`/`..`,
 * trailing dots or spaces, or Windows reserved names.
 */
export const safeSegment = (name: string, fallback = "untitled") => {
  const cleaned = name
    .replace(/[\u0000-\u001f\u007f\\/:*?"<>|]+/g, "-")
    .trim()
    .replace(/[. ]+$/, "");
  if (!cleaned || /^\.+$/.test(cleaned)) return fallback;
  return WINDOWS_RESERVED.test(cleaned) ? `_${cleaned}` : cleaned;
};

/** Folder-safe project name for the archive's top-level folders. */
const folderName = (name: string, taken: Set<string>) => {
  const base = safeSegment(name, "project");
  let candidate = base;
  for (let n = 2; taken.has(candidate.toLowerCase()); n++) {
    candidate = `${base}-${n}`;
  }
  taken.add(candidate.toLowerCase());
  return candidate;
};

/** The file's path inside its project; stops if the parent chain cycles. */
export const pathOf = (
  file: Pick<Doc<"files">, "_id" | "name" | "parentId">,
  byId: Map<string, Pick<Doc<"files">, "_id" | "name" | "parentId">>,
) => {
  const parts = [safeSegment(file.name)];
  const visited = new Set<string>([file._id]);
  let parent = file.parentId ? byId.get(file.parentId) : undefined;
  while (parent && !visited.has(parent._id)) {
    visited.add(parent._id);
    parts.unshift(safeSegment(parent.name));
    parent = parent.parentId ? byId.get(parent.parentId) : undefined;
  }
  return parts.join("/");
};

/** Adds ` (2)`, ` (3)` … before the extension until the path is unused. */
export const uniquePath = (path: string, used: Set<string>) => {
  let candidate = path;
  const dot = path.lastIndexOf(".");
  const slash = path.lastIndexOf("/");
  const hasExt = dot > slash + 1;
  const stem = hasExt ? path.slice(0, dot) : path;
  const ext = hasExt ? path.slice(dot) : "";
  for (let n = 2; used.has(candidate.toLowerCase()); n++) {
    candidate = `${stem} (${n})${ext}`;
  }
  used.add(candidate.toLowerCase());
  return candidate;
};

/**
 * Every project the user owns as one zip: `<project>/<path>` per file.
 * Binary files are fetched from storage. Reports progress as (done, total).
 */
export const exportAllProjects = async (
  convex: ConvexReactClient,
  onProgress?: (done: number, total: number) => void,
) => {
  const projects = (await convex.query(api.projects.get, {})).filter(
    ({ role }) => role === "owner",
  );
  const encoder = new TextEncoder();
  const taken = new Set<string>();
  const entries: ZipEntry[] = [];
  let skipped = 0;
  let renamed = 0;

  for (const [index, project] of projects.entries()) {
    onProgress?.(index, projects.length);
    const root = folderName(project.name, taken);
    if (root !== safeSegment(project.name, "project")) renamed++;
    const files = await convex.query(api.files.getFiles, {
      projectId: project._id,
    });
    const byId = new Map(files.map((file) => [file._id as string, file]));
    const usedPaths = new Set<string>();
    for (const file of files) {
      if (file.type !== "file") continue;
      const natural = pathOf(file, byId);
      const unique = uniquePath(natural, usedPaths);
      if (unique !== natural) renamed++;
      const path = `${root}/${unique}`;
      if (file.storageId) {
        try {
          const url = await convex.query(api.files.getFileUrl, {
            id: file._id,
          });
          const response = url ? await fetch(url) : null;
          if (!response?.ok) {
            skipped++;
            continue;
          }
          entries.push({
            path,
            data: new Uint8Array(await response.arrayBuffer()),
          });
        } catch {
          skipped++;
        }
      } else {
        entries.push({ path, data: encoder.encode(file.content ?? "") });
      }
    }
  }
  onProgress?.(projects.length, projects.length);
  return {
    blob: createZip(entries),
    projects: projects.length,
    skipped,
    renamed,
  };
};
