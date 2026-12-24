import type { Id } from "../../../../convex/_generated/dataModel";

/**
 * The project a "New thread" starts in: the open one, else the first the user
 * may edit. The page of a deleted project isn't an open project.
 */
export const projectForNewThread = (
  projects: { _id: Id<"projects">; role?: string }[] | undefined,
  activeProjectId: Id<"projects"> | null,
) => {
  if (!projects) return activeProjectId ?? undefined;
  const editable = projects.filter(({ role }) => role !== "viewer");
  return (editable.find(({ _id }) => _id === activeProjectId) ?? editable.at(0))
    ?._id;
};
