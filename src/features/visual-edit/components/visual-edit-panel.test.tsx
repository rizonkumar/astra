import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";
import type { PreviewFrameState } from "@/features/preview/hooks/use-preview-frame";

import type { VisualEdit } from "../hooks/use-visual-edit";
import type { Target } from "../lib/plan";
import { EditSession, type EditState } from "../lib/session";
import { pageElementAt } from "../lib/test-page";
import { usePanelStore } from "../store/use-panel-store";
import { VisualEditButton } from "./visual-edit-button";
import { VisualEditPanel } from "./visual-edit-panel";

vi.mock("../hooks/use-visual-edit", () => ({}));

const element = pageElementAt("src/App.tsx", "<p>a</p>", 0, {
  styles: { "font-size": "16px", "padding-left": "4px", "font-weight": "400" },
});
const target: Target = {
  kind: "jsx",
  path: "src/App.tsx",
  text: "<p>a</p>",
  at: 0,
  tag: "p",
  line: 1,
  component: "Card",
  usages: 3,
  isLayout: false,
};

const editWith = (
  state: Partial<EditState>,
  rest: Partial<VisualEdit> = {},
): VisualEdit => {
  const session = new EditSession();
  return {
    state: { ...session.getSnapshot(), on: true, ...state },
    session,
    swatches: { own: [], palette: [] },
    canEdit: true,
    toggle: () => {},
    askAgent: () => {},
    openSource: null,
    ...rest,
  };
};

const render = (edit: VisualEdit) =>
  renderToStaticMarkup(
    <TooltipProvider>
      <VisualEditPanel edit={edit} below={false} size={288} />
    </TooltipProvider>,
  );

/** The server render reads a store's first state, so that is what is set. */
const fold = (folded: "type"[]) => {
  usePanelStore.getInitialState().folded = folded;
};
afterEach(() => fold([]));

describe("the visual editing panel", () => {
  it("keeps the fields of a folded section, and says it has changes", () => {
    const edit = editWith({
      element,
      target,
      changes: { styles: { "font-size": { css: "20px" } } },
    });
    expect(render(edit)).not.toContain("Changed");
    fold(["type"]);
    const html = render(edit);
    expect(html).toContain("Changed");
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('value="20"');
  });

  it("says what to do, and that it is looking", () => {
    expect(render(editWith({}))).toContain("Select an element");
    expect(render(editWith({ element, locating: true }))).toContain("Finding");
  });

  it("explains what it can't edit and offers the agent", () => {
    const html = render(editWith({ element, blocked: "It is a list item." }));
    expect(html).toContain("It is a list item.");
    expect(html).toContain("Ask the agent");
  });

  it("says how many places change before saving", () => {
    const html = render(
      editWith({
        element,
        target,
        text: { reason: "This text comes from the code." },
        changes: { styles: { "font-size": { css: "20px" } } },
        plan: {
          files: [],
          changes: [
            {
              what: "font-size",
              place: "tailwind",
              path: "src/App.tsx",
              detail: "text-xl",
            },
          ],
          refusals: [{ what: "color", reason: "It comes from props." }],
          notes: [],
          onPage: 1,
          sharedRule: null,
        },
      }),
    );
    // The IDE leaves ⌘S to it.
    expect(html).toContain("data-own-save");
    expect(html).toContain("Card is used in 3 places");
    expect(html).toContain("Save in 3 places");
    expect(html).toContain("Tailwind classes in App.tsx");
    expect(html).toContain("text-xl");
    expect(html).toContain("the text colour here. It comes from props.");
    expect(html).toContain('value="20"');
    expect(html).toContain("This text comes from the code.");
  });

  it("is off for viewers", () => {
    const html = renderToStaticMarkup(
      <TooltipProvider>
        <VisualEditButton
          edit={editWith({ on: false }, { canEdit: false })}
          frame={{ ready: true } as PreviewFrameState}
          running
        />
      </TooltipProvider>,
    );
    expect(html).toContain("disabled");
  });
});
