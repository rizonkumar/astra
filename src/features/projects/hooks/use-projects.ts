import type { OptimisticLocalStore, OptimisticUpdate } from "convex/browser";
import { useMutation, useQuery } from "convex/react";
import type { FunctionArgs } from "convex/server";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { ProjectView } from "../../../../convex/projects";

/** Shared by blank and template creation: both take a project name. */
const insertCreatedProject: OptimisticUpdate<{ name: string }> = (
  localStore,
  args,
) => {
  const projects = localStore.getQuery(api.projects.get);

  const now = Date.now();
  const optimistic: ProjectView = {
    _id: crypto.randomUUID() as Id<"projects">,
    _creationTime: now,
    name: args.name,
    ownerId: "optimistic",
    role: "owner",
    updatedAt: now,
  };
  if (projects !== undefined) {
    localStore.setQuery(api.projects.get, {}, [optimistic, ...projects]);
  }
  // Limited lists keep their size: the new project pushes the oldest out.
  for (const { args: listArgs, value } of localStore.getAllQueries(
    api.projects.getPartial,
  )) {
    if (value === undefined) continue;
    localStore.setQuery(
      api.projects.getPartial,
      listArgs,
      [optimistic, ...value].slice(0, listArgs.limit),
    );
  }
};

/** Applies `update` to every cached project list (full and limited). */
const updateProjectLists = (
  localStore: OptimisticLocalStore,
  update: (projects: ProjectView[]) => ProjectView[],
) => {
  const projects = localStore.getQuery(api.projects.get);
  if (projects !== undefined) {
    localStore.setQuery(api.projects.get, {}, update(projects));
  }
  for (const { args, value } of localStore.getAllQueries(
    api.projects.getPartial,
  )) {
    if (value !== undefined) {
      localStore.setQuery(api.projects.getPartial, args, update(value));
    }
  }
};

const applyRename: OptimisticUpdate<
  FunctionArgs<typeof api.projects.rename>
> = (localStore, args) => {
  const now = Date.now();
  const rename = (project: ProjectView) =>
    project._id === args.id
      ? { ...project, name: args.name, updatedAt: now }
      : project;

  const project = localStore.getQuery(api.projects.getById, { id: args.id });
  if (project) {
    localStore.setQuery(api.projects.getById, { id: args.id }, rename(project));
  }

  updateProjectLists(localStore, (projects) => projects.map(rename));
};

const dropRemovedProject: OptimisticUpdate<
  FunctionArgs<typeof api.projects.remove>
> = (localStore, args) => {
  updateProjectLists(localStore, (projects) =>
    projects.filter((project) => project._id !== args.id),
  );
};

export const useProject = (projectId: Id<"projects">) =>
  useQuery(api.projects.getById, { id: projectId });

export const useProjects = () => useQuery(api.projects.get);

export const useProjectsPartial = (limit: number) =>
  useQuery(api.projects.getPartial, { limit });

export const useCreateProject = () =>
  useMutation(api.projects.create).withOptimisticUpdate(insertCreatedProject);

export const useCreateProjectFromTemplate = () =>
  useMutation(api.projects.createFromTemplate).withOptimisticUpdate(
    insertCreatedProject,
  );

export const useRenameProject = () =>
  useMutation(api.projects.rename).withOptimisticUpdate(applyRename);

export const useRemoveProject = () =>
  useMutation(api.projects.remove).withOptimisticUpdate(dropRemovedProject);
