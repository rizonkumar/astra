import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { applyEdits, editsBetween, hashText, rebaseEdits } from "./edits";
import type { FileChange } from "./plan";
import { EditSession, type EditCommand } from "./session";
import { pageElementAt } from "./test-page";
import { CannotEdit } from "./types";

const PATH = "src/App.tsx";
const CODE =
  "export const App = () => (\n  <main>\n    <h1>One</h1>\n    <p>Two</p>\n  </main>\n);\n";

const setUp = (code = CODE) => {
  const files = new Map([[PATH, code]]);
  const sent: EditCommand[] = [];
  let failure: Error | null = null;
  let canEdit = true;
  const session = new EditSession();
  session.connect({
    send: (command) => void sent.push(command),
    files: () => new Map(files),
    tailwind: async () => null,
    write: async ({ path, before, after }: FileChange) => {
      if (failure) throw failure;
      const now = files.get(path)!;
      const edits = rebaseEdits(before, now, editsBetween(before, after));
      if (!edits) throw new CannotEdit("Changed in the meantime.");
      files.set(path, applyEdits(now, edits));
    },
    canEdit: () => canEdit,
    errorText: (error) => (error as Error).message,
  });
  const text = () => files.get(PATH)!;
  const click = (
    tag: string,
    why: "click" | "refresh" = "click",
    from = text(),
  ) =>
    session.receive({
      source: "flint-preview",
      type: "edit-selected",
      why,
      element: pageElementAt(PATH, from, from.indexOf(`<${tag}>`), {
        text: new RegExp(`<${tag}>(.*?)<`).exec(from)?.[1] ?? "",
      }),
    });
  const message = (rest: object) =>
    session.receive({ source: "flint-preview", ...rest } as Parameters<
      typeof session.receive
    >[0]);
  return {
    session,
    files,
    sent,
    text,
    click,
    message,
    state: session.getSnapshot,
    fail: (error: Error | null) => (failure = error),
    forbid: () => (canEdit = false),
    last: () => sent.at(-1),
  };
};

const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("a visual editing session", () => {
  it("shows a change first and writes it on save", async () => {
    const { session, click, state, sent, text } = setUp();
    session.start();
    click("h1");
    expect(state().text).toEqual({ text: "One" });
    session.setText("First");
    session.setStyles({ color: { css: "#ff0000" } }, "color");
    await settle();
    expect(sent.at(-1)).toMatchObject({
      type: "edit-show",
      text: "First",
      styles: { color: "#ff0000" },
    });
    expect(text()).toBe(CODE);

    await session.save();
    expect(text()).toContain('<h1 style={{ color: "#ff0000" }}>First</h1>');
    expect(state()).toMatchObject({ saving: false, changes: { styles: {} } });
    expect(state().element?.styles.color).toBe("#ff0000");
    expect(sent.some(({ type }) => type === "edit-saved")).toBe(true);
  });

  it("undoes and redoes drafts, then saves", async () => {
    const { session, click, state, text } = setUp();
    session.start();
    click("h1");
    session.setText("Fir");
    session.setText("First");
    session.endStep();
    session.setText("Last");
    await session.undo();
    expect(state().changes.text).toBe("First");
    await session.undo();
    expect(state().changes.text).toBeUndefined();
    await session.redo();
    await session.save();
    const saved = text();
    expect(saved).toContain("<h1>First</h1>");
    await session.undo();
    expect(text()).toBe(CODE);
    await session.redo();
    expect(text()).toBe(saved);
  });

  it("doesn't undo a save twice when the element leaves the page meanwhile", async () => {
    const { session, click, message, state, text } = setUp();
    session.start();
    click("h1");
    session.setText("First");
    await session.save();
    const undone = session.undo();
    message({ type: "edit-gone" });
    await undone;
    expect(text()).toBe(CODE);
    expect(state()).toMatchObject({ canUndo: false, canRedo: true });
    await session.redo();
    expect(text()).toContain("<h1>First</h1>");
  });

  it("undoes a save without a teammate's later change", async () => {
    const { session, click, files, text } = setUp();
    session.start();
    click("h1");
    session.setText("First");
    await session.save();
    files.set(PATH, text().replace("Two", "Three"));
    session.filesChanged();
    await session.undo();
    expect(text()).toBe(CODE.replace("Two", "Three"));
  });

  it("follows the element when the file changes above it", async () => {
    const { session, click, files, text, state } = setUp();
    session.start();
    click("p");
    session.setText("Second");
    files.set(PATH, `// A note\n${text()}`);
    session.filesChanged();
    expect(state().target?.line).toBe(5);
    await session.save();
    expect(text()).toBe(`// A note\n${CODE.replace("Two", "Second")}`);
  });

  it("asks before another element replaces unsaved changes", async () => {
    const { session, click, message, state, last, text } = setUp();
    session.start();
    click("h1");
    session.setText("First");
    message({ type: "edit-switch" });
    expect(state().waiting).toBe("select");
    session.keepEditing();
    expect(last()).toEqual({ type: "edit-switch", go: false });
    expect(state().changes.text).toBe("First");

    session.leave();
    expect(state()).toMatchObject({ on: true, waiting: "leave" });
    await session.save();
    expect(state().on).toBe(false);
    expect(text()).toContain("First");
  });

  it("discards on request, and leaves", () => {
    const { session, click, state, text, last } = setUp();
    session.start();
    click("h1");
    session.setText("First");
    session.leave();
    session.discard();
    expect(state().on).toBe(false);
    expect(last()).toEqual({ type: "edit", on: false });
    expect(text()).toBe(CODE);
  });

  it("keeps the change when a save fails, and can try again", async () => {
    const { session, click, state, fail, text } = setUp();
    session.start();
    click("h1");
    session.setText("First");
    fail(new Error("Offline"));
    await session.save();
    expect(state()).toMatchObject({
      error: "Offline",
      saving: false,
      changes: { text: "First" },
    });
    expect(text()).toBe(CODE);
    fail(null);
    await session.save();
    expect(text()).toContain("First");
  });

  it("saves what it can and keeps what it can't, with the reason", async () => {
    const code =
      "const A = ({ style }) => <h1 {...{ style }} style={style}>One</h1>;";
    const { session, message, state, text } = setUp(code);
    session.start();
    message({
      type: "edit-selected",
      why: "click",
      element: pageElementAt(PATH, code, code.indexOf("<h1"), { text: "One" }),
    });
    session.setText("First");
    session.setStyles({ color: { css: "#ff0000" } }, "color");
    await session.save();
    await settle();
    expect(text()).toBe(code.replace("One", "First"));
    expect(state().changes).toEqual({ styles: { color: { css: "#ff0000" } } });
    expect(state().plan?.refusals).toHaveLength(1);
  });

  it("does nothing for a viewer", async () => {
    const { session, click, state, forbid, text } = setUp();
    session.start();
    click("h1");
    session.setText("First");
    forbid();
    await session.save();
    expect(text()).toBe(CODE);
    session.stop();
    session.start();
    expect(state().on).toBe(false);
  });

  it("waits for a page that runs older code, then finds the element", async () => {
    const { session, click, state, sent } = setUp();
    session.start();
    const old = CODE.replace("Two", "Before");
    click("h1", "click", old);
    expect(state()).toMatchObject({ locating: true, blocked: null });
    await vi.advanceTimersByTimeAsync(500);
    expect(sent.at(-1)).toEqual({ type: "edit-locate" });
    click("h1", "refresh");
    expect(state()).toMatchObject({ locating: false, blocked: null });
    expect(state().target?.path).toBe(PATH);
  });

  it("stops waiting after a while and says so", async () => {
    const { session, click, state } = setUp();
    session.start();
    const old = CODE.replace("Two", "Before");
    click("h1", "click", old);
    for (let i = 0; i < 20; i++) {
      await vi.advanceTimersByTimeAsync(500);
      if (state().blocked) break;
      click("h1", "refresh", old);
    }
    expect(state().blocked).toMatch(/different version/);
  });

  it("keeps unsaved changes while a build is slow", async () => {
    const { session, click, files, state, text } = setUp();
    session.start();
    click("h1");
    session.setText("First");
    files.set(PATH, text().replace("Two", "Three"));
    session.filesChanged();
    for (let i = 0; i < 20; i++) {
      click("h1", "refresh", CODE);
      await vi.advanceTimersByTimeAsync(500);
    }
    expect(state()).toMatchObject({
      blocked: null,
      changes: { text: "First" },
    });
    await session.save();
    expect(text()).toBe(CODE.replace("Two", "Three").replace("One", "First"));
  });

  it("ignores a save that ends after it was stopped", async () => {
    const { session, click, state } = setUp();
    session.start();
    click("h1");
    session.setText("First");
    const saving = session.save();
    session.stop();
    session.start();
    await saving;
    expect(state()).toMatchObject({ element: null, canUndo: false });
  });

  it("selects the element again when the page loads again", () => {
    const { session, click, last } = setUp();
    session.start();
    click("h1");
    session.pageLoaded();
    expect(last()).toEqual({
      type: "edit",
      on: true,
      selector: "#root > *",
    });
  });

  it("ignores the page while it is off, and values that aren't CSS", () => {
    const { session, click, state } = setUp();
    click("h1");
    expect(state().element).toBeNull();
    session.start();
    click("h1");
    session.setStyles({ color: { css: "red;}" } }, "color");
    expect(state().changes).toEqual({ styles: {} });
  });

  it("finds an element that code from before a hot update made", async () => {
    const { session, click, message, state, text } = setUp();
    session.start();
    click("h1");
    session.setText("First");
    await session.save();
    session.filesChanged();
    session.setStyles({ color: { css: "#ff0000" } }, "color");
    await session.save();
    expect(text()).not.toBe(CODE);

    const element = (hash: string | null) => ({
      type: "edit-selected",
      why: "click",
      element: pageElementAt(PATH, CODE, CODE.indexOf("<p>"), {
        text: "Two",
        source: {
          kind: "module",
          file: PATH,
          line: 4,
          column: 5,
          hash,
          now: hashText(text()),
        },
      }),
    });
    message(element(hashText(CODE)));
    expect(state()).toMatchObject({ blocked: null, text: { text: "Two" } });
    expect(state().target?.at).toBe(text().indexOf("<p>"));

    message(element("abc"));
    expect(state().blocked).toMatch(/older code/);
  });
});
