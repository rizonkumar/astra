import { create } from "zustand";

import type { IntelSession } from "../lib/session";
import type { CodeLocation } from "../lib/protocol";

interface IntelStore {
  /** The running language service; null until a code file is opened. */
  session: IntelSession | null;
  /** A code file was opened, so the service should start. */
  wanted: boolean;
  /** Every package the project imports was looked up in its node_modules. */
  packagesLoaded: boolean;
  /** What the References list shows. */
  references: { symbol: string; locations: CodeLocation[] } | null;
}

export const useIntelStore = create<IntelStore>(() => ({
  session: null,
  wanted: false,
  packagesLoaded: false,
  references: null,
}));

/** Starts the language service, once, when the first code file opens. */
export const requestIntel = () => {
  if (!useIntelStore.getState().wanted) {
    useIntelStore.setState({ wanted: true });
  }
};

export const getIntelSession = () => useIntelStore.getState().session;
