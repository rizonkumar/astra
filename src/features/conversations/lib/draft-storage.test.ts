import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createDraftStorage,
  SAVE_AFTER_MS,
  SAVE_AT_LEAST_MS,
} from "./draft-storage";
import { draftsFor, EMPTY_DRAFT, putDraft, type OwnedDrafts } from "./drafts";

const KEY = "drafts";

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** The browser's storage, which tabs share. */
const browser = () => {
  const items = new Map<string, string>();
  const setItem = vi.fn((name: string, value: string) => {
    items.set(name, value);
  });
  const texts = () =>
    Object.fromEntries(
      Object.entries(
        (
          JSON.parse(items.get(KEY) ?? '{"state":{"drafts":{}}}') as {
            state: OwnedDrafts;
          }
        ).state.drafts,
      ).map(([key, { text }]) => [key, text]),
    );
  return {
    items,
    setItem,
    texts,
    storage: {
      getItem: (name: string) => items.get(name) ?? null,
      setItem,
      removeItem: (name: string) => void items.delete(name),
    },
  };
};

/** A tab, using the storage the way zustand's `persist` does. */
const openTab = (
  { storage }: ReturnType<typeof browser>,
  owner: string | null = "a",
) => {
  const drafts = createDraftStorage<OwnedDrafts>(storage);
  let state: OwnedDrafts = { owner, drafts: {} };
  const save = () => drafts.setItem(KEY, { state, version: 0 });
  const read = () => {
    const saved = drafts.getItem(KEY) as { state: OwnedDrafts } | null;
    if (saved) state = { ...state, ...saved.state };
  };
  read();
  return {
    read,
    flush: drafts.flush,
    text: (key: string) => state.drafts[key]?.text,
    type: (key: string, text: string) => {
      state = {
        ...state,
        drafts: putDraft(state.drafts, key, {
          ...EMPTY_DRAFT,
          text,
          updatedAt: Date.now(),
        }),
      };
      save();
    },
    claim: (userId: string | null) => {
      read();
      state = draftsFor(state, userId);
      save();
      drafts.flush();
    },
  };
};

describe("saving drafts", () => {
  it("writes once, shortly after typing stops", () => {
    const shared = browser();
    const tab = openTab(shared);
    for (let i = 1; i <= 10; i++) {
      tab.type("t", "x".repeat(i));
      vi.advanceTimersByTime(50);
    }
    expect(shared.setItem).not.toHaveBeenCalled();
    vi.advanceTimersByTime(SAVE_AFTER_MS);
    expect(shared.setItem).toHaveBeenCalledTimes(1);
    expect(shared.texts()).toEqual({ t: "x".repeat(10) });
  });

  it("saves now and then while someone keeps typing", () => {
    const shared = browser();
    const tab = openTab(shared);
    for (let ms = 0; ms < 2 * SAVE_AT_LEAST_MS; ms += 100) {
      tab.type("t", `at ${ms}`);
      vi.advanceTimersByTime(100);
    }
    expect(shared.setItem).toHaveBeenCalledTimes(2);
  });

  it("writes at once when asked, and only what is new", () => {
    const shared = browser();
    const tab = openTab(shared);
    tab.type("t", "hello");
    tab.flush();
    expect(shared.texts()).toEqual({ t: "hello" });
    tab.flush();
    vi.runAllTimers();
    expect(shared.setItem).toHaveBeenCalledTimes(1);
  });

  it("keeps what is typed when the drafts are read again", () => {
    const shared = browser();
    const [one, two] = [openTab(shared), openTab(shared)];
    one.type("t", "mine");
    two.type("other", "theirs");
    two.flush();
    // The storage event.
    one.read();
    expect(one.text("t")).toBe("mine");
    expect(one.text("other")).toBe("theirs");
    one.flush();
    expect(shared.texts()).toEqual({ t: "mine", other: "theirs" });
  });

  it("leaves another tab's drafts alone, seen or not", () => {
    const shared = browser();
    const [one, two] = [openTab(shared), openTab(shared)];
    one.type("t", "mine");
    two.type("other", "theirs");
    two.flush();
    one.flush();
    one.type("t", "mine, longer");
    one.flush();
    expect(shared.texts()).toEqual({ t: "mine, longer", other: "theirs" });
  });

  it("forgets a sent draft", () => {
    const shared = browser();
    const tab = openTab(shared);
    tab.type("t", "hello");
    tab.flush();
    tab.type("t", "");
    tab.flush();
    expect(shared.texts()).toEqual({});
  });

  it("saves nothing for an account that signed out in another tab", () => {
    const shared = browser();
    const [one, two] = [openTab(shared), openTab(shared)];
    one.type("t", "secret");
    one.flush();
    two.read();
    one.type("t", "secret, longer");
    two.claim(null);
    expect(shared.texts()).toEqual({});
    vi.runAllTimers();
    expect(shared.texts()).toEqual({});
  });

  it("goes on with a saved value it can't read", () => {
    const shared = browser();
    shared.items.set(KEY, "{broken");
    const tab = openTab(shared);
    tab.type("t", "hello");
    tab.flush();
    expect(shared.texts()).toEqual({ t: "hello" });
  });
});
