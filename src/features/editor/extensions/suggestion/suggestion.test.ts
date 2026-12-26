import { EditorState, type TransactionSpec } from "@codemirror/state";
import type { EditorView, ViewUpdate } from "@codemirror/view";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { postAi } from "../../lib/ai-request";
import { TIDY } from "../../lib/tidy";
import { SuggestionRequests } from ".";

vi.mock("../../lib/ai-request", () => ({
  postAi: vi.fn(),
  isAbort: () => false,
  reportAiError: vi.fn(),
}));

const DELAY = 300;

/** An editor's state and the plugin, without a page to show it on. */
const open = (doc: string) => {
  const view = {
    state: EditorState.create({ doc, selection: { anchor: doc.length } }),
    dispatch: vi.fn(),
  };
  const requests = new SuggestionRequests(
    view as unknown as EditorView,
    "a.ts",
    DELAY,
  );
  const edit = (spec: TransactionSpec) => {
    const tr = view.state.update(spec);
    view.state = tr.state;
    requests.update({
      transactions: [tr],
      changes: tr.changes,
      docChanged: tr.docChanged,
      selectionSet: Boolean(tr.selection),
    } as unknown as ViewUpdate);
  };
  return { view, edit };
};

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it("isn't upset by tidying a file that got shorter since it last asked", async () => {
  vi.mocked(postAi).mockReturnValue(new Promise(() => {}));
  const { edit } = open("const total = 1;\n".repeat(20));
  edit({ changes: { from: 0, insert: "x" }, userEvent: "input.type" });
  await vi.advanceTimersByTimeAsync(DELAY);
  expect(postAi).toHaveBeenCalledOnce();

  edit({
    changes: { from: 0, to: 330, insert: "a  \nb" },
    userEvent: "delete.selection",
  });
  expect(() =>
    edit({ changes: { from: 1, to: 3 }, userEvent: TIDY }),
  ).not.toThrow();
});

it("puts a suggestion where the cursor went when the file was tidied", async () => {
  let answer: (value: { suggestion: string }) => void = () => {};
  vi.mocked(postAi).mockReturnValue(
    new Promise((resolve) => {
      answer = resolve;
    }),
  );
  const { view, edit } = open("tidied  \nconst sum =");
  edit({
    changes: { from: 20, insert: " " },
    selection: { anchor: 21 },
    userEvent: "input.type",
  });
  await vi.advanceTimersByTimeAsync(DELAY);
  edit({ changes: { from: 6, to: 8 }, userEvent: TIDY });
  answer({ suggestion: "a + b;" });
  await vi.advanceTimersByTimeAsync(0);
  expect(view.dispatch).toHaveBeenCalledOnce();
  const [{ effects }] = view.dispatch.mock.calls[0];
  expect(effects.value).toEqual({ pos: 19, text: "a + b;" });
});
