import type { OptimisticUpdate } from "convex/browser";
import { useMutation, useQuery } from "convex/react";
import type { FunctionArgs } from "convex/server";

import { api } from "../../../../convex/_generated/api";
import type { Doc, Id } from "../../../../convex/_generated/dataModel";

/** Shared by blank and template creation: both take a project name. */
const insertCreatedProject: OptimisticUpdate<{ name: string }> = (
  localStore,
  args,
) => {
  const projects = localStore.getQuery(api.projects.get);
  if (projects === undefined) return;

  const now = Date.now();
  const optimistic: Doc<"projects"> = {
    _id: crypto.randomUUID() as Id<"projects">,
    _creationTime: now,
    name: args.name,
    ownerId: "optimistic",
    updatedAt: now,
  };
  localStore.setQuery(api.projects.get, {}, [optimistic, ...projects]);
};

const applyRename: OptimisticUpdate<
  FunctionArgs<typeof api.projects.rename>
> = (localStore, args) => {
  const now = Date.now();
  const rename = (project: Doc<"projects">) =>
    project._id === args.id
      ? { ...project, name: args.name, updatedAt: now }
      : project;

  const project = localStore.getQuery(api.projects.getById, { id: args.id });
  if (project) {
    localStore.setQuery(api.projects.getById, { id: args.id }, rename(project));
  }

  const projects = localStore.getQuery(api.projects.get);
  if (projects !== undefined) {
    localStore.setQuery(api.projects.get, {}, projects.map(rename));
  }
};

const dropRemovedProject: OptimisticUpdate<
  FunctionArgs<typeof api.projects.remove>
> = (localStore, args) => {
  const projects = localStore.getQuery(api.projects.get);
  if (projects !== undefined) {
    localStore.setQuery(
      api.projects.get,
      {},
      projects.filter((project) => project._id !== args.id),
    );
  }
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
