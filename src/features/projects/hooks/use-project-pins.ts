import { useMutation, useQuery } from "convex/react";
import { useMemo } from "react";
import { toast } from "sonner";

import { errorText } from "@/lib/error-text";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

const NONE: Id<"projects">[] = [];

/** The projects the reader pinned; theirs alone, also in shared projects. */
export const useProjectPins = () => {
  const list = useQuery(api.projectPins.list);
  const pins: ReadonlySet<Id<"projects">> = useMemo(
    () => new Set(list ?? NONE),
    [list],
  );
  return { pins, isLoading: list === undefined };
};

export const useSetProjectPinned = () => {
  const set = useMutation(api.projectPins.set).withOptimisticUpdate(
    (store, { projectId, pinned }) => {
      const list = store.getQuery(api.projectPins.list, {});
      if (!list) return;
      const others = list.filter((id) => id !== projectId);
      store.setQuery(
        api.projectPins.list,
        {},
        pinned ? [...others, projectId] : others,
      );
    },
  );
  return (projectId: Id<"projects">, pinned: boolean) =>
    void set({ projectId, pinned }).catch((error: unknown) =>
      toast.error(errorText(error)),
    );
};
