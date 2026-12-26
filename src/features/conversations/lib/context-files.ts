/**
 * Pure helpers for the composer's context row and its file picker: chip
 * labels, binary file details and fuzzy ranking with recent files first.
 */
import { fuzzyMatch } from "@/features/workbench/lib/fuzzy";
import type { AskAgentDetail } from "@/features/editor/lib/agent-bridge";
import { formatBytes } from "@/lib/format";

import { cutText } from "../../../../convex/lib/text";
import { MAX_SNIPPET_CHARS } from "../constants";
import type { ContextSnippet } from "../types";

/** Metadata the context chips show; see `api.files.contextFileInfo`. */
export interface ContextFileInfo {
  path: string;
  exists: boolean;
  binary: boolean;
  size?: number | null;
  contentType?: string | null;
  /** A preview URL, for images only. */
  url?: string | null;
}

/** An element picked in the preview ("<button>"), rather than lines of a file. */
export const isPickedElement = (path: string) => path.startsWith("<");

/**
 * The lines of a file a snippet is, e.g. "3-7". Null for what isn't part of a
 * file: a picked element, or output with a title of its own (from line 0).
 */
export const snippetRange = ({
  path,
  fromLine,
  toLine,
}: Pick<ContextSnippet, "path" | "fromLine" | "toLine">) => {
  if (fromLine < 1 || isPickedElement(path)) return null;
  return fromLine === toLine ? `${fromLine}` : `${fromLine}-${toLine}`;
};

/** What was handed to the agent as the message sends it. */
export const toSnippet = (detail: AskAgentDetail): ContextSnippet => ({
  path: detail.fileName,
  fromLine: detail.fromLine,
  toLine: detail.toLine,
  code: cutText(detail.code, 0, MAX_SNIPPET_CHARS),
});

/** `snippets` with this one last; the very same one isn't attached twice. */
export const addSnippet = (
  snippets: ContextSnippet[],
  snippet: ContextSnippet,
) => [
  ...snippets.filter(
    ({ path, code, fromLine }) =>
      path !== snippet.path ||
      code !== snippet.code ||
      fromLine !== snippet.fromLine,
  ),
  snippet,
];

export const baseName = (path: string | undefined | null) =>
  (path ?? "").split("/").pop() ?? "";

/**
 * For file names shown more than once, the shortest end of each one's folder
 * path that tells them apart ("app" and "lib" for two index.ts). Names shown
 * once get no entry; a file at the project root reads "./".
 */
export const clashDirs = (paths: string[]): Map<string, string> => {
  const byName = new Map<string, string[]>();
  for (const path of new Set(paths)) {
    const name = baseName(path);
    byName.set(name, [...(byName.get(name) ?? []), path]);
  }

  const dirs = new Map<string, string>();
  for (const group of byName.values()) {
    if (group.length < 2) continue;
    const parents = group.map((path) => path.split("/").slice(0, -1));
    const deepest = Math.max(...parents.map((parent) => parent.length));
    for (let depth = 1; depth <= deepest; depth++) {
      const suffixes = parents.map((parent) =>
        parent.length === 0 ? "./" : parent.slice(-depth).join("/"),
      );
      if (new Set(suffixes).size === suffixes.length || depth === deepest) {
        group.forEach((path, index) => dirs.set(path, suffixes[index]));
        break;
      }
    }
  }
  return dirs;
};

const IMAGE_EXTENSION = /\.(?:png|jpe?g|gif|webp|avif|bmp|ico)$/i;

export const isImageFile = (path: string, info?: ContextFileInfo) =>
  Boolean(info?.binary) &&
  (Boolean(info?.contentType?.startsWith("image/")) ||
    IMAGE_EXTENSION.test(path));

/** "PNG", "WOFF2", "PDF": the extension, else the stored type, else "Binary". */
export const fileTypeLabel = (path: string, contentType?: string | null) => {
  const extension = /\.([a-z0-9]+)$/i.exec(baseName(path))?.[1];
  if (extension) return extension.toUpperCase();
  const subtype = contentType?.split(";")[0]?.split("/")[1];
  return subtype && !subtype.includes("octet")
    ? subtype.toUpperCase()
    : "Binary";
};

/** "PNG · 120 KB" for a binary chip, or null for text files. */
export const binaryMeta = (path: string, info?: ContextFileInfo) => {
  if (!info?.binary) return null;
  const type = fileTypeLabel(path, info.contentType);
  return info.size != null ? `${type} · ${formatBytes(info.size)}` : type;
};

/** More than this many context items collapse behind "+N more". */
export const COLLAPSE_AFTER = 3;
/** Items still shown while collapsed. */
export const COLLAPSED_VISIBLE = 2;

/** How many of `count` context items the row shows. */
export const visibleCount = (count: number, expanded: boolean) =>
  expanded || count <= COLLAPSE_AFTER ? count : COLLAPSED_VISIBLE;

export interface PickerFile {
  name: string;
  /** "src/app/page.tsx" */
  path: string;
  /** Index in `path` where the name starts. */
  nameStart: number;
}

export interface RankedFile<T extends PickerFile = PickerFile> {
  file: T;
  /** Matched indices in `file.path`, for highlighting. */
  indices: number[];
  isRecent: boolean;
}

const RECENT_BONUS = 12;
/** Each step down the recent list costs this much of the bonus. */
const RECENT_RANK_PENALTY = 0.3;

/**
 * Files for the picker. With no query: `recent` paths in order, then the
 * rest. With a query: fuzzy matches (name first), recent ones nudged up.
 * Paths in `exclude` (already attached) are left out.
 */
export const rankContextFiles = <T extends PickerFile>(
  files: T[],
  recent: string[],
  query: string,
  { exclude = [], limit = 50 }: { exclude?: string[]; limit?: number } = {},
): RankedFile<T>[] => {
  const skip = new Set(exclude);
  const candidates = files.filter((file) => !skip.has(file.path));
  const recentRank = new Map(recent.map((path, index) => [path, index]));

  if (!query.trim()) {
    const byPath = new Map(candidates.map((file) => [file.path, file]));
    const first = [...recentRank.keys()].flatMap(
      (path) => byPath.get(path) ?? [],
    );
    const rest = candidates.filter((file) => !recentRank.has(file.path));
    return [...first, ...rest].slice(0, limit).map((file) => ({
      file,
      indices: [],
      isRecent: recentRank.has(file.path),
    }));
  }

  const scored: (RankedFile<T> & { score: number })[] = [];
  for (const file of candidates) {
    const match = fuzzyMatch(query, file.path, file.nameStart);
    if (!match) continue;
    const rank = recentRank.get(file.path);
    scored.push({
      file,
      indices: match.indices,
      isRecent: rank !== undefined,
      score:
        match.score +
        (rank === undefined ? 0 : RECENT_BONUS - rank * RECENT_RANK_PENALTY),
    });
  }
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ file, indices, isRecent }) => ({ file, indices, isRecent }));
};

/** Whether a picker action ("Open tabs") matches what was typed after @. */
export const matchesAction = (query: string, label: string) =>
  !query.trim() || fuzzyMatch(query, label) !== null;
