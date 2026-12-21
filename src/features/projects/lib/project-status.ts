import type { Doc } from "../../../../convex/_generated/dataModel";

export type ProjectStatusProject = Pick<
  Doc<"projects">,
  "importStatus" | "importError" | "exportStatus"
>;

export type ProjectActivity =
  | "importing"
  | "import-failed"
  | "partial-import"
  | "exporting"
  | "export-failed"
  | "exported";

/**
 * What the project is doing or just did with GitHub or a local import, in
 * priority order (an import problem outranks the export state), or null.
 */
export const getProjectActivity = (
  project: ProjectStatusProject,
): ProjectActivity | null => {
  if (project.importStatus === "importing") return "importing";
  if (project.importStatus === "failed") return "import-failed";
  if (project.importStatus === "completed" && project.importError) {
    return "partial-import";
  }
  if (project.exportStatus === "exporting") return "exporting";
  if (project.exportStatus === "failed") return "export-failed";
  if (project.exportStatus === "completed") return "exported";
  return null;
};
