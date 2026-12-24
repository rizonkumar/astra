import ky from "ky";

import type { Id } from "../../../../convex/_generated/dataModel";

type ProjectId = Id<"projects">;

/** The routes' own limits, and a little for the way back. */
const options = { timeout: 125_000, retry: 0 } as const;

export interface IndexEstimate {
  size: { files: number; pieces: number; chars: number; maxPieces: number };
  models: {
    ref: string;
    missing: "key" | "install" | "ollama" | null;
  }[];
}

export interface MeaningResult {
  fileId: Id<"files">;
  path: string;
  startLine: number;
  endLine: number;
  /** The first lines, and how many more there are. */
  lines: string[];
  more: number;
  /** How close it is; only comparable with others of the same search. */
  score: number;
  /** How close it is for any model (`closenessOf`); null if not measured. */
  closeness: number | null;
}

export const fetchEstimate = (projectId: ProjectId, signal: AbortSignal) =>
  ky
    .get("/api/code-search/estimate", {
      ...options,
      signal,
      searchParams: { projectId },
    })
    .json<IndexEstimate>();

export const startIndex = (body: {
  projectId: ProjectId;
  model: string;
  files?: number;
}) => ky.post("/api/code-search/start", { ...options, json: body }).json();

export const updateIndex = (projectId: ProjectId) =>
  ky
    .post("/api/code-search/sync", { ...options, json: { projectId } })
    .json<{ started: boolean }>();

export const searchMeaning = (
  body: { projectId: ProjectId; question: string; branchId?: Id<"branches"> },
  signal: AbortSignal,
) =>
  ky
    .post("/api/code-search/query", { ...options, signal, json: body })
    .json<{ results: MeaningResult[] }>()
    .then(({ results }) => results);
