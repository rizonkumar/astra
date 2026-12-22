import type { Doc } from "../../../../convex/_generated/dataModel";

export type VersionSource = Doc<"fileVersions">["source"];

export const SOURCE_LABEL: Record<VersionSource, string> = {
  user: "You",
  agent: "Agent",
  restore: "Before restore",
  other: "Other",
};

/** Text size for a version: "512 B", "4.2 KB". Characters stand in for bytes. */
export const formatSize = (chars: number) =>
  chars < 1000 ? `${chars} B` : `${(chars / 1000).toFixed(1)} KB`;
