import "server-only";

import { HttpError } from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

/** Counts the code of a project that would be indexed. Only for its owner. */
export const measureProject = async (
  projectId: Id<"projects">,
  userId: string,
) => {
  const size = { files: 0, pieces: 0, chars: 0, maxPieces: 0 };
  let cursor: string | null = null;
  do {
    const page: {
      files: number;
      pieces: number;
      chars: number;
      maxPieces: number;
      cursor: string | null;
    } | null = await convex.query(api.codeIndex.measure, {
      internalKey: getInternalKey(),
      projectId,
      userId,
      cursor,
    });
    if (!page) throw new HttpError(404, "Project not found");
    size.files += page.files;
    size.pieces += page.pieces;
    size.chars += page.chars;
    size.maxPieces = page.maxPieces;
    cursor = page.cursor;
  } while (cursor !== null);
  return size;
};
