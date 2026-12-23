import type { FunctionReturnType } from "convex/server";

import type { api } from "../../../../convex/_generated/api";

export type IndexStatus = NonNullable<
  FunctionReturnType<typeof api.codeIndex.status>
>;

/** Whether files are being indexed now, or will be in a moment. */
export const isWorking = ({ state, searchable }: IndexStatus) =>
  state === "building" ||
  state === "updating" ||
  (state === "ready" && !searchable);

/** How far the first build is, in percent; null when nobody can tell. */
export const progressOf = ({
  searchable,
  total,
  files,
  leftOut,
}: Pick<IndexStatus, "searchable" | "total" | "files" | "leftOut">) =>
  searchable || !total
    ? null
    : Math.min(99, Math.floor((100 * (files + leftOut)) / total));

/** "1 file", "1,240 files". */
export const count = (number: number, noun: string) =>
  `${number.toLocaleString("en")} ${noun}${number === 1 ? "" : "s"}`;

/** Where the owner picks another model, as error messages call it. */
export const INDEX_SETTINGS = "the index's settings";

/** Where an error's message sends its reader; null when it only needs time. */
export const placeToFix = (
  error: string,
): "providers" | "local" | "index" | null => {
  if (error.includes("Settings → Providers")) return "providers";
  if (error.includes("Settings → Local models")) return "local";
  return error.includes(INDEX_SETTINGS) || error.includes("another model")
    ? "index"
    : null;
};
