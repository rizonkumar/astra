import { create } from "zustand";

import { useEditorBranchStore } from "@/features/branches/store/use-editor-branch";

import type { Id } from "../../../../convex/_generated/dataModel";
import {
  dropPlaces,
  movePlaces,
  NO_PLACES,
  stepPlace,
  visitPlace,
  type Place,
  type PlaceHistory,
} from "../lib/place-history";

interface PlaceHistoryStore {
  /** Per project, for this visit only. */
  byProject: Record<Id<"projects">, PlaceHistory>;
}

/** Where the cursor has been, for "Go back" and "Go forward". */
export const usePlaceHistory = create<PlaceHistoryStore>(() => ({
  byProject: {},
}));

const historyOf = (projectId: Id<"projects">) =>
  usePlaceHistory.getState().byProject[projectId] ?? NO_PLACES;

const update = (
  projectId: Id<"projects">,
  change: (history: PlaceHistory) => PlaceHistory,
) => {
  const before = historyOf(projectId);
  const after = change(before);
  if (after === before) return;
  usePlaceHistory.setState(({ byProject }) => ({
    byProject: { ...byProject, [projectId]: after },
  }));
};

export const recordPlace = (projectId: Id<"projects">, place: Place) =>
  update(projectId, (history) => visitPlace(history, place));

export const moveRecordedPlaces = (
  projectId: Id<"projects">,
  file: Pick<Place, "fileId" | "branchId">,
  lineOf: (line: number) => number,
) => update(projectId, (history) => movePlaces(history, file, lineOf));

export const forgetPlaces = (projectId: Id<"projects">, fileId: string) =>
  update(projectId, (history) =>
    history.places.some((place) => place.fileId === fileId)
      ? dropPlaces(history, fileId)
      : history,
  );

/** Going back never switches the editor to another branch. */
const nextIndex = (
  projectId: Id<"projects">,
  history: PlaceHistory,
  direction: 1 | -1,
) => {
  const viewed = useEditorBranchStore.getState().byProject[projectId] ?? null;
  return stepPlace(history, direction, ({ branchId }) => branchId === viewed);
};

/** The file "Go back" (-1) or "Go forward" (1) would open, or null. */
export const nextPlaceFile = (
  projectId: Id<"projects">,
  history: PlaceHistory | undefined,
  direction: 1 | -1,
) => {
  if (!history) return null;
  const index = nextIndex(projectId, history, direction);
  return index === null ? null : history.places[index].fileId;
};

export const canStepPlace = (projectId: Id<"projects">, direction: 1 | -1) =>
  nextIndex(projectId, historyOf(projectId), direction) !== null;

/** Makes the place before (-1) or after (1) the current one, and returns it. */
export const takePlace = (projectId: Id<"projects">, direction: 1 | -1) => {
  const history = historyOf(projectId);
  const index = nextIndex(projectId, history, direction);
  if (index === null) return null;
  update(projectId, () => ({ ...history, index }));
  return history.places[index];
};
