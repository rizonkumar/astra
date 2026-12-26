import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { followOtherTabs } from "@/features/settings/lib/follow-tabs";

/** Reviews whose marks are kept, and marks in one; the oldest go first. */
const MAX_REVIEWS = 50;
const MAX_FILES = 500;

/** The version of each viewed file, as it was when it was marked. */
type Marks = Record<string, string>;

const NONE: Marks = {};

/** A file under review: what names it, and what changes when its diff does. */
export interface ReviewedFile {
  key: string;
  version: string;
}

interface ViewedFilesStore {
  reviews: Record<string, Marks>;
  toggle: (review: string, file: ReviewedFile) => void;
}

const newest = <T>(entries: Record<string, T>, count: number) =>
  Object.fromEntries(Object.entries(entries).slice(-count));

/** Files the reader is done with, saved in this browser for them alone. */
export const useViewedFilesStore = create<ViewedFilesStore>()(
  persist(
    (set) => ({
      reviews: {},
      toggle: (review, { key, version }) =>
        set(({ reviews }) => {
          const { [review]: before = NONE, ...others } = reviews;
          const { [key]: marked, ...marks } = before;
          const next =
            marked === version
              ? marks
              : { ...newest(marks, MAX_FILES - 1), [key]: version };
          const kept = newest(others, MAX_REVIEWS - 1);
          return {
            reviews:
              Object.keys(next).length > 0 ? { ...kept, [review]: next } : kept,
          };
        }),
    }),
    {
      name: "flint-viewed-files",
      storage: createJSONStorage(() => localStorage),
    },
  ),
);

followOtherTabs(useViewedFilesStore);

/**
 * Which files of a review the reader has viewed. A mark only counts for the
 * version it was made on, so a file that changes again is unviewed by itself.
 */
export const useViewedFiles = (
  review: string,
  files: readonly ReviewedFile[],
) => {
  const marks = useViewedFilesStore((store) => store.reviews[review] ?? NONE);
  const toggle = useViewedFilesStore((store) => store.toggle);
  const isViewed = ({ key, version }: ReviewedFile) => marks[key] === version;
  return {
    isViewed,
    count: files.filter(isViewed).length,
    toggle: (file: ReviewedFile) => toggle(review, file),
  };
};
