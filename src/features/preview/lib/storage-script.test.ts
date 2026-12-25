import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useStorageStore } from "../store/use-storage-store";
import { parsePreviewMessage } from "./preview-messages";
import { PREVIEW_SOURCE } from "./preview-script";
import { STORAGE_SCRIPT } from "./storage-script";

const memory = (items: Record<string, string>) => {
  const map = new Map(Object.entries(items));
  return {
    get length() {
      return map.size;
    },
    key: (index: number) => [...map.keys()][index] ?? null,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (value.length > 1_000_000) throw new Error("Quota exceeded");
      map.set(key, value);
    },
    removeItem: (key: string) => void map.delete(key),
  };
};

/** Takes only the cookies a page in another site's frame may keep. */
const framedCookies = () => {
  interface Kept {
    name: string;
    value: string;
    path: string;
    partitioned: boolean;
    expires: number | null;
  }
  let jar: Kept[] = [];
  const document = {
    get cookie() {
      return jar.map(({ name, value }) => `${name}=${value}`).join("; ");
    },
    set cookie(text: string) {
      const [pair, ...attributes] = text.split("; ");
      const of = (name: string) =>
        attributes.find((attribute) => attribute.startsWith(`${name}=`));
      if (of("SameSite") !== "SameSite=None") return;
      const at = pair.indexOf("=");
      const cookie = {
        name: pair.slice(0, at),
        value: pair.slice(at + 1),
        path: of("Path")?.slice(5) ?? "/",
        partitioned: attributes.includes("Partitioned"),
        expires: of("Expires") ? Date.parse(of("Expires")!.slice(8)) : null,
      };
      jar = jar.filter(
        ({ name, path, partitioned }) =>
          name !== cookie.name ||
          path !== cookie.path ||
          partitioned !== cookie.partitioned,
      );
      if (!of("Max-Age")) jar.push(cookie);
    },
  };
  const cookieStore = {
    getAll: async () =>
      jar.map((cookie) => ({ ...cookie, sameSite: "none", secure: true })),
  };
  return { document, cookieStore };
};

/** The page and Flint's store, talking to each other. */
const connect = (
  local: object | null = memory({ theme: "dark", user: "1" }),
  { tellsCookies = true } = {},
) => {
  const { document, cookieStore } = framedCookies();
  document.cookie = "seen=yes; SameSite=None";
  const window = {
    sessionStorage: memory({ draft: "hi" }),
    get localStorage() {
      if (!local) throw new Error("Blocked");
      return local;
    },
  };
  const store = useStorageStore.getState();
  const { watchStorage, changeStorage } = new Function(
    "window",
    "document",
    "location",
    "cookieStore",
    "send",
    "clip",
    "nativeTimeout",
    `${STORAGE_SCRIPT}; return { watchStorage, changeStorage };`,
  )(
    window,
    document,
    { pathname: "/" },
    tellsCookies ? cookieStore : undefined,
    (message: object) => {
      const parsed = parsePreviewMessage({
        source: PREVIEW_SOURCE,
        ...message,
      });
      if (parsed?.type === "storage") store.receive(parsed.areas);
      else if (parsed?.type === "storage-changed") store.changed(parsed);
      else throw new Error("Refused by Flint");
    },
    (text: string, max: number) => text.slice(0, max),
    setTimeout,
  );
  const disconnect = store.connect((message) =>
    message.type === "storage-watch"
      ? watchStorage(message.on)
      : void changeStorage(message.id, message.changes),
  );
  return { window, document, cookieStore, disconnect };
};

const keys = (area: "local" | "session" | "cookie") =>
  useStorageStore.getState().areas?.[area]?.items.map(({ key }) => key);

let leave = () => {};
beforeEach(() => {
  vi.useFakeTimers();
  leave = useStorageStore.getState().watch();
});
afterEach(() => {
  leave();
  vi.useRealTimers();
});

describe("the app's storage", () => {
  it("is listed, and followed while somebody looks", () => {
    const { window } = connect();
    expect(keys("local")).toEqual(["theme", "user"]);
    expect(keys("session")).toEqual(["draft"]);
    expect(keys("cookie")).toEqual(["seen"]);
    window.sessionStorage.setItem("step", "2");
    vi.advanceTimersByTime(1_000);
    expect(keys("session")).toEqual(["draft", "step"]);
    leave();
    window.sessionStorage.setItem("later", "3");
    vi.advanceTimersByTime(5_000);
    expect(keys("session")).toEqual(["draft", "step"]);
    leave = useStorageStore.getState().watch();
  });

  it("clears everything, and puts it back", async () => {
    connect();
    const { change } = useStorageStore.getState();
    const before = await change(
      (["local", "session", "cookie"] as const).map((area) => ({
        area,
        key: null,
        value: null,
      })),
    );
    expect([keys("local"), keys("session"), keys("cookie")]).toEqual([
      [],
      [],
      [],
    ]);
    await change(before);
    expect([keys("local"), keys("session"), keys("cookie")]).toEqual([
      ["theme", "user"],
      ["draft"],
      ["seen"],
    ]);
  });

  it("changes, deletes and puts back every cookie of a name", async () => {
    const { document, cookieStore } = connect();
    document.cookie =
      "seen=no; Path=/shop; SameSite=None; Partitioned; Expires=Fri, 01 Jan 2100 00:00:00 GMT";
    const all = await cookieStore.getAll();
    const { change } = useStorageStore.getState();
    const changed = await change([{ area: "cookie", key: "seen", value: "2" }]);
    expect(document.cookie).toBe("seen=2; seen=2");
    expect(keys("cookie")).toEqual(["seen"]);
    await change(changed);
    expect(await cookieStore.getAll()).toEqual(all);
    const deleted = await change([
      { area: "cookie", key: "seen", value: null },
    ]);
    expect(document.cookie).toBe("");
    await change(deleted);
    expect(await cookieStore.getAll()).toEqual(all);
  });

  it("changes cookies where the browser tells only their values", async () => {
    const { document } = connect(memory({}), { tellsCookies: false });
    const { change } = useStorageStore.getState();
    const before = await change([{ area: "cookie", key: "seen", value: null }]);
    expect(document.cookie).toBe("");
    await change(before);
    expect(document.cookie).toBe("seen=yes");
  });

  it("refuses a value a cookie can't have, and keeps the old one", async () => {
    const { document } = connect();
    await expect(
      useStorageStore
        .getState()
        .change([{ area: "cookie", key: "seen", value: "a;b" }]),
    ).rejects.toThrow("semicolon");
    expect(document.cookie).toBe("seen=yes");
  });

  it("undoes an added key by removing it", async () => {
    connect();
    const { change } = useStorageStore.getState();
    const before = await change([{ area: "local", key: "new", value: "1" }]);
    expect(keys("local")).toContain("new");
    await change(before);
    expect(keys("local")).not.toContain("new");
  });

  it("says why a value didn't fit, and keeps the old one", async () => {
    const { window } = connect();
    await expect(
      useStorageStore
        .getState()
        .change([
          { area: "local", key: "theme", value: "x".repeat(1_000_001) },
        ]),
    ).rejects.toThrow("Quota exceeded");
    expect((window.localStorage as Storage).getItem("theme")).toBe("dark");
  });

  it("shows what is blocked as blocked, and the rest", () => {
    connect(null);
    expect(useStorageStore.getState().areas?.local).toBeNull();
    expect(keys("session")).toEqual(["draft"]);
  });

  it("doesn't wait for a page that went away", async () => {
    const { disconnect } = connect();
    useStorageStore.setState({ send: () => undefined });
    const change = useStorageStore
      .getState()
      .change([{ area: "local", key: "a", value: "1" }]);
    useStorageStore.getState().pageLoaded();
    await expect(change).rejects.toThrow("didn't answer");
    disconnect();
  });
});
