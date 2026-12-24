import { create } from "zustand";

import { DEFAULT_FOLDER, MAX_EXTRA_FILES } from "../lib/extra-files";

/** A file the message had no room for. */
export interface ExtraFile {
  id: string;
  file: File;
  /** Why adding it to the project failed the last time. */
  failed?: string;
}

/** Files offered to the project instead, for one draft. */
export interface ExtraOffer {
  /** Stays the same when the draft moves to another thread. */
  id: string;
  files: ExtraFile[];
  /** As typed. */
  folder: string;
  /** Set while they are being added. */
  adding: { done: number; total: number; stopped: boolean } | null;
}

interface ExtraFilesStore {
  offers: Record<string, ExtraOffer>;
}

/** Kept in memory only: a browser can't save the files over a reload. */
export const useExtraFiles = create<ExtraFilesStore>(() => ({ offers: {} }));

/** Changes the offer of `draft`, making one if there is none; null drops it. */
const put = (draft: string, change: (offer: ExtraOffer) => ExtraOffer | null) =>
  useExtraFiles.setState(({ offers }) => {
    const { [draft]: current, ...others } = offers;
    const next = change(
      current ?? {
        id: crypto.randomUUID(),
        files: [],
        folder: DEFAULT_FOLDER,
        adding: null,
      },
    );
    return {
      offers:
        next && (next.files.length > 0 || next.adding)
          ? { ...others, [draft]: next }
          : others,
    };
  });

/** Offers files to the project. Returns how many were too many even for that. */
export const offerExtras = (
  draft: string,
  files: ExtraFile[],
  folder?: string,
) => {
  let left = 0;
  put(draft, (offer) => {
    const all = [...offer.files, ...files];
    left = Math.max(all.length - MAX_EXTRA_FILES, 0);
    return {
      ...offer,
      files: all.slice(0, MAX_EXTRA_FILES),
      folder: folder ?? offer.folder,
    };
  });
  return left;
};

/** Changes an offer wherever its draft is by now; nothing if it is gone. */
export const patchOffer = (
  id: string,
  change: (offer: ExtraOffer) => ExtraOffer | null,
) => {
  const draft = draftOfOffer(id);
  if (draft !== null) put(draft, change);
};

/** The draft an offer belongs to now, or null once it is gone. */
export const draftOfOffer = (id: string) =>
  Object.entries(useExtraFiles.getState().offers).find(
    ([, offer]) => offer.id === id,
  )?.[0] ?? null;

/** Takes the offer of `from` along to `to`, after any that is there. */
export const moveExtras = (from: string, to: string) => {
  if (from === to) return;
  useExtraFiles.setState(({ offers }) => {
    const { [from]: moved, ...others } = offers;
    if (!moved) return { offers };
    const there = others[to];
    // The one being added keeps its identity: its run looks it up.
    const base = there?.adding ? there : moved;
    return {
      offers: {
        ...others,
        [to]: { ...base, files: [...(there?.files ?? []), ...moved.files] },
      },
    };
  });
};

export const dropExtras = (draft: string) => put(draft, () => null);

/** Someone else signed in, or nobody is. */
export const forgetExtras = () => useExtraFiles.setState({ offers: {} });
