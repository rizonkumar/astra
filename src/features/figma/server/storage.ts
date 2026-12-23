import "server-only";

import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

const STORAGE_TIMEOUT_MS = 30_000;

/** Puts bytes in Flint's file storage. One nobody claims is removed in a day. */
export const storeBytes = async (bytes: Uint8Array, mimeType: string) => {
  const uploadUrl = await convex.mutation(api.github.generateUploadUrl, {
    internalKey: getInternalKey(),
  });
  const response = await fetch(uploadUrl, {
    method: "POST",
    headers: { "Content-Type": mimeType },
    body: new Uint8Array(bytes),
    signal: AbortSignal.timeout(STORAGE_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`Storing an image failed with status ${response.status}`);
  }
  const { storageId } = (await response.json()) as {
    storageId: Id<"_storage">;
  };
  return storageId;
};
