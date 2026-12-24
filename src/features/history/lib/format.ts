import type { Doc } from "../../../../convex/_generated/dataModel";

export type VersionSource = Doc<"fileVersions">["source"];

export const SOURCE_LABEL: Record<VersionSource, string> = {
  user: "You",
  agent: "Agent",
  restore: "Before restore",
  other: "Other",
};
