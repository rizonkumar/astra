import { create } from "zustand";

import type { Id } from "../../../../convex/_generated/dataModel";

/** One the new thread page didn't answer by then would open out of nowhere. */
const EXPIRES_MS = 15_000;

interface PullPickerStore {
  request: { projectId: Id<"projects">; at: number } | null;
}

/** A palette asked for the pull request picker of the new thread page. */
export const usePullPickerStore = create<PullPickerStore>(() => ({
  request: null,
}));

export const requestPullPicker = (projectId: Id<"projects">) =>
  usePullPickerStore.setState({ request: { projectId, at: Date.now() } });

/** Whether this project's picker was just asked for; answers yes once. */
export const takePullPickerRequest = (projectId: Id<"projects">) => {
  const { request } = usePullPickerStore.getState();
  if (request?.projectId !== projectId) return false;
  usePullPickerStore.setState({ request: null });
  return Date.now() - request.at < EXPIRES_MS;
};
