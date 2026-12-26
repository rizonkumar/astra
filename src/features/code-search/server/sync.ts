import "server-only";

import { APICallError, RetryError } from "ai";
import type { FunctionReturnType } from "convex/server";

import { loadProjectEnv } from "@/features/env/server/project-env";
import { budgetStop } from "@/features/usage/server/budget";
import { describeAiError, parseModelRef } from "@/lib/ai";
import { HttpError } from "@/lib/api/route";
import { indexedPieces, type CodePiece } from "@/lib/code-index/pieces";
import { convex, getInternalKey } from "@/lib/convex-server";
import { redactSecrets } from "@/lib/redact-secrets";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { SyncPosition } from "./events";
import { INDEX_SETTINGS } from "../lib/status";
import { embedPieces, resolveEmbedder } from "./embed";

/** New pieces sent and saved together; one file with more goes on its own. */
const GROUP_PIECES = 64;
/** Unchanged or unwanted files saved together. */
const GROUP_FILES = 100;
/** A part stops after this long, or this many pieces, and says where it was. */
const PART_MS = 25_000;
const PART_PIECES = 400;

export type PartResult =
  /** The next part, or null when every file is done. */
  | { status: "next"; position: SyncPosition | null }
  /** The provider wants us to slow down, or is having trouble. */
  | { status: "wait"; position: SyncPosition; moved: boolean; reason: string }
  | { status: "failed"; reason: string }
  /** Turned off, or built again with another model. */
  | { status: "gone" };

const GENERIC = "Something went wrong while indexing. Try again.";

/** Whether trying the same request later can work. */
const isTemporary = (error: unknown) => {
  const cause = RetryError.isInstance(error) ? error.lastError : error;
  if (APICallError.isInstance(cause)) return cause.isRetryable;
  return (
    cause instanceof Error &&
    (cause.name === "TimeoutError" || cause.name === "AbortError")
  );
};

type Page = NonNullable<FunctionReturnType<typeof api.codeIndex.page>>;
type PageFile = Page["files"][number];

interface Prepared {
  file: PageFile;
  hashes: string[];
  fresh: CodePiece[];
  leftOut?: boolean;
}

/** Splits a file and finds what of it is new. */
const prepare = (file: PageFile, room: number): Prepared => {
  const pieces = file.text === null ? [] : indexedPieces(file.path, file.text);
  if (pieces.length - file.known.length > room) {
    return { file, hashes: [], fresh: [], leftOut: true };
  }
  const known = new Set(file.known);
  return {
    file,
    hashes: pieces.map((piece) => piece.hash),
    fresh: pieces.filter((piece) => !known.has(piece.hash)),
  };
};

/** Starts a round. Null when there is nothing to work on. */
export const beginSync = async (
  indexId: Id<"codeIndexes">,
): Promise<SyncPosition | null> => {
  const begun = await convex.mutation(api.codeIndex.begin, {
    internalKey: getInternalKey(),
    indexId,
  });
  if (!begun) return null;
  const { syncTo, syncedAt } = begun;
  return syncedAt === undefined
    ? { syncTo, scan: "all", since: 0, cursor: null }
    : { syncTo, scan: "changed", since: syncedAt, cursor: null };
};

const after = (
  position: SyncPosition,
  page: Page,
  room: number,
): SyncPosition | null => {
  if (page.folderMoved) return { ...position, scan: "all", cursor: null };
  if (page.cursor !== null) return { ...position, cursor: page.cursor };
  if (position.scan === "changed") {
    return { ...position, scan: "added", cursor: null };
  }
  // Files went or shrank. Not for a little room, or every edit of a project
  // that is too large would read all of them again.
  return position.scan !== "leftOut" &&
    page.worthwhile !== null &&
    room >= page.worthwhile
    ? { ...position, scan: "leftOut", cursor: null }
    : null;
};

/**
 * One part of a round: reads some files, has the new pieces of code turned
 * into vectors and saves both. Files are saved as they are done, so a part
 * that is run again skips them and pays for nothing twice.
 */
export const syncPart = async (
  indexId: Id<"codeIndexes">,
  position: SyncPosition,
): Promise<PartResult> => {
  const internalKey = getInternalKey();
  const index = await convex.query(api.codeIndex.forWork, {
    internalKey,
    indexId,
  });
  if (!index) return { status: "gone" };
  const { ownerId, modelRef, projectId } = index;
  const provider = parseModelRef(modelRef)?.provider;
  let moved = false;
  try {
    const page = await convex.query(api.codeIndex.page, {
      internalKey,
      indexId,
      scan: position.scan,
      since: position.since,
      cursor: position.cursor,
    });
    if (!page) return { status: "gone" };
    // A moved folder means looking at every file; this page is among them.
    const files = page.folderMoved ? [] : page.files;

    let setup: Promise<{
      embedder: Awaited<ReturnType<typeof resolveEmbedder>>;
      secrets: string[];
    }> | null = null;
    const getSetup = () =>
      (setup ??= Promise.all([
        resolveEmbedder(ownerId, modelRef),
        // Values of environment variables stay out, also when pasted in code.
        loadProjectEnv(projectId).then(Object.values<string>),
      ]).then(([embedder, secrets]) => ({ embedder, secrets })));

    const started = Date.now();
    let room = page.room;
    let sent = 0;
    let group: Prepared[] = [];
    let groupPieces = 0;

    const saveGroup = async () => {
      const wanted = group.flatMap(({ file, fresh }) =>
        fresh.map((piece) => ({ file, piece })),
      );
      let embedded: Awaited<ReturnType<typeof embedPieces>> | null = null;
      if (wanted.length > 0) {
        const stop = await budgetStop(ownerId, modelRef);
        if (stop) throw new HttpError(402, stop);
        const { embedder, secrets } = await getSetup();
        embedded = await embedPieces(
          embedder,
          wanted.map(({ file, piece }) => ({
            path: file.path,
            text: redactSecrets(piece.text, secrets),
          })),
        );
      }
      const alive = await convex.mutation(api.codeIndex.save, {
        internalKey,
        indexId,
        files: group.map(({ file, hashes, leftOut }) => ({
          fileId: file.fileId,
          path: file.path,
          updatedAt: file.updatedAt,
          hashes,
          leftOut,
        })),
        vectors: wanted.map(({ file, piece }, at) => ({
          fileId: file.fileId,
          hash: piece.hash,
          embedding: embedded!.embeddings[at],
        })),
        usage: embedded?.usage,
      });
      sent += wanted.length;
      moved = true;
      group = [];
      groupPieces = 0;
      return alive;
    };

    for (const file of files) {
      const prepared = prepare(file, room);
      room -= prepared.leftOut
        ? -file.known.length
        : prepared.hashes.length - file.known.length;
      if (
        group.length > 0 &&
        (groupPieces + prepared.fresh.length > GROUP_PIECES ||
          group.length >= GROUP_FILES)
      ) {
        if (!(await saveGroup())) return { status: "gone" };
        // The rest of the page comes again: what is saved is skipped then.
        if (sent >= PART_PIECES || Date.now() - started > PART_MS) {
          return { status: "next", position };
        }
      }
      group.push(prepared);
      groupPieces += prepared.fresh.length;
    }
    if (!(await saveGroup())) return { status: "gone" };
    return { status: "next", position: after(position, page, room) };
  } catch (error) {
    const described = describeAiError(error, provider, INDEX_SETTINGS);
    // An account without credit answers like a busy one, but waiting won't help.
    if (isTemporary(error) && described?.status !== 400) {
      const reason = described?.message ?? "The model didn't answer in time.";
      // Also a sign of life, so nobody else starts the same work meanwhile.
      await convex.mutation(api.codeIndex.save, {
        internalKey,
        indexId,
        files: [],
        vectors: [],
        // Nobody has to try again: the work goes on by itself.
        waiting: reason.replace(/ Try again shortly\.$/, ""),
      });
      return { status: "wait", position, moved, reason };
    }
    if (described) return { status: "failed", reason: described.message };
    if (error instanceof HttpError) {
      return { status: "failed", reason: error.message };
    }
    // The provider refused in a way we don't know; the same request won't do.
    if (APICallError.isInstance(error)) {
      console.warn("[code-index] the provider refused", error.statusCode);
      return { status: "failed", reason: GENERIC };
    }
    throw error;
  }
};

export const finishSync = (indexId: Id<"codeIndexes">, syncTo: number) =>
  convex.mutation(api.codeIndex.finish, {
    internalKey: getInternalKey(),
    indexId,
    syncTo,
  });

export const failSync = (indexId: Id<"codeIndexes">, error = GENERIC) =>
  convex.mutation(api.codeIndex.fail, {
    internalKey: getInternalKey(),
    indexId,
    error,
  });
