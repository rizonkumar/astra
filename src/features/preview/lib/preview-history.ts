import { localPort } from "./terminal-links";

/**
 * The preview's own back/forward list. The browser's list is shared between
 * Flint and the frame, so `history.back()` could leave Flint itself.
 */
export interface PreviewHistory {
  entries: string[];
  index: number;
  /** Where a back, forward or typed address is heading, until the page reports in. */
  pending: boolean;
}

export type LocationKind = "load" | "push" | "replace" | "pop";

const MAX_ENTRIES = 100;

export const emptyHistory: PreviewHistory = {
  entries: [],
  index: -1,
  pending: false,
};

const push = (history: PreviewHistory, href: string): PreviewHistory => {
  const entries = [...history.entries.slice(0, history.index + 1), href].slice(
    -MAX_ENTRIES,
  );
  return { entries, index: entries.length - 1, pending: false };
};

const replace = (history: PreviewHistory, href: string): PreviewHistory => ({
  entries: history.entries.map((entry, index) =>
    index === history.index ? href : entry,
  ),
  index: history.index,
  pending: false,
});

const withoutHash = (href: string) => href.replace(/#.*$/, "");

/** Takes in a location the page reported. */
export const reportLocation = (
  history: PreviewHistory,
  kind: LocationKind,
  href: string,
): PreviewHistory => {
  const current = history.entries[history.index];
  if (current === undefined) return push(history, href);
  // Our own navigation arriving; a redirect may have changed the address.
  if (history.pending) return replace(history, href);
  if (href === current) return history;
  if (kind === "replace") return replace(history, href);
  if (kind === "pop") {
    if (history.entries[history.index - 1] === href) {
      return { ...history, index: history.index - 1 };
    }
    if (history.entries[history.index + 1] === href) {
      return { ...history, index: history.index + 1 };
    }
    // A click on an #anchor also arrives as a pop, and is a new entry.
    if (withoutHash(href) !== withoutHash(current)) {
      return replace(history, href);
    }
  }
  return push(history, href);
};

/** Starts a typed address: a new entry the page will confirm. */
export const visit = (history: PreviewHistory, href: string) => ({
  ...(href === history.entries[history.index] ? history : push(history, href)),
  pending: true,
});

export const canStep = (history: PreviewHistory, delta: -1 | 1) =>
  history.entries[history.index + delta] !== undefined;

export const step = (history: PreviewHistory, delta: -1 | 1) =>
  canStep(history, delta)
    ? { ...history, index: history.index + delta, pending: true }
    : history;

/** What the address field shows: the part after the host. */
export const toPath = (href: string) => {
  try {
    const url = new URL(href);
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return "/";
  }
};

const WITH_LOCAL_HOST =
  /^(?:localhost|127(?:\.\d+){3}|0\.0\.0\.0|\[::1?\])(?::\d+)?(?:[/?#]|$)/i;

/**
 * Resolves a typed address inside the app; null when it points elsewhere. The
 * address its dev server prints ("http://localhost:5173/") is the app too.
 */
export const resolveAddress = (input: string, previewUrl: string) => {
  const typed = input.trim();
  const text = WITH_LOCAL_HOST.test(typed) ? `http://${typed}` : typed;
  const base = new URL(previewUrl);
  try {
    const url = /^https?:\/\//i.test(text)
      ? new URL(text)
      : new URL(text.replace(/^\/*/, "/"), base.origin);
    if (url.origin === base.origin) return url.href;
    const port = localPort(url);
    return port !== null && base.host.includes(`--${port}--`)
      ? base.origin + url.pathname + url.search + url.hash
      : null;
  } catch {
    return null;
  }
};
