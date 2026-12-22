import type { ProjectRole } from "../../../../convex/lib/guards";

export type MemberRole = Exclude<ProjectRole, "owner">;

export const ROLE_LABEL: Record<ProjectRole, string> = {
  owner: "Owner",
  editor: "Can edit",
  viewer: "Can view",
};

/** Where an invite link leads, on whatever origin the app is served from. */
export const inviteUrl = (token: string) =>
  `${window.location.origin}/join/${encodeURIComponent(token)}`;
