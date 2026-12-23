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
