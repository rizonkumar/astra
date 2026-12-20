/**
 * The most MCP tools one run can be offered: servers for all projects plus
 * the servers limited to the project that has the most. `projectId` names
 * that project when project-limited servers push it over the others.
 */
export const busiestProject = <
  S extends {
    enabled: boolean;
    scope: "all" | "projects";
    projectIds: readonly string[];
  },
>(
  servers: readonly S[],
  toolCount: (server: S) => number,
  projectIds: readonly string[],
): { count: number; projectId: string | null } => {
  const enabled = servers.filter((server) => server.enabled);
  const forAll = enabled
    .filter((server) => server.scope === "all")
    .reduce((sum, server) => sum + toolCount(server), 0);
  let busiest = { count: forAll, projectId: null as string | null };
  for (const projectId of projectIds) {
    const count =
      forAll +
      enabled
        .filter(
          (server) =>
            server.scope === "projects" &&
            server.projectIds.includes(projectId),
        )
        .reduce((sum, server) => sum + toolCount(server), 0);
    if (count > busiest.count) busiest = { count, projectId };
  }
  return busiest;
};
