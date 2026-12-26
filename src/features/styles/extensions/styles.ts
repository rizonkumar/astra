import {
  autocompletion,
  pickedCompletion,
  snippet,
  startCompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
  type CompletionSource,
} from "@codemirror/autocomplete";
import { linter, type Diagnostic } from "@codemirror/lint";
import { StateEffect, StateField, type Extension } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  hoverTooltip,
  ViewPlugin,
  type DecorationSet,
} from "@codemirror/view";

import { h } from "@/features/editor/extensions/dom";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { StyleCompletion } from "../lib/protocol";
import { isCssFile, isHtmlFile } from "../lib/style-files";
import { getStyleSession, useStylesStore } from "../store/use-styles-store";
import { swatch } from "./colors";

type FileId = Id<"files">;

const LINT_DELAY_MS = 400;
const COLORS_DELAY_MS = 150;

/** The service and the file's path, once both are there. */
const connect = (fileId: FileId) => {
  const session = getStyleSession();
  const file = session?.fileOf(fileId);
  return session && file ? { session, path: file.path } : null;
};

/** The project's stylesheets changed, or the service just started. */
const refresh = StateEffect.define<null>();

const follow = ViewPlugin.define((view) => {
  let release: (() => void) | undefined;
  let gone = false;
  const attach = () => {
    release?.();
    release = getStyleSession()?.subscribe(() => {
      if (!gone) view.dispatch({ effects: refresh.of(null) });
    });
  };
  attach();
  const stop = useStylesStore.subscribe((state, previous) => {
    if (state.session !== previous.session) attach();
  });
  return {
    destroy: () => {
      gone = true;
      stop();
      release?.();
    },
  };
});

const problems = (fileId: FileId) =>
  linter(
    async (view): Promise<Diagnostic[]> => {
      const { doc } = view.state;
      const at = connect(fileId);
      if (!at) return [];
      const found = await at.session
        .call("problems", at.path, doc.toString())
        .catch(() => []);
      return found.map(({ from, to, severity, message, source }) => ({
        from: Math.min(from, doc.length),
        to: Math.min(to, doc.length),
        severity,
        message,
        source,
      }));
    },
    {
      delay: LINT_DELAY_MS,
      needsRefresh: ({ transactions }) =>
        transactions.some(({ effects }) =>
          effects.some((effect) => effect.is(refresh)),
        ),
    },
  );

/* ────────────────────────── Colours of classes ────────────────────────── */

const setSwatches = StateEffect.define<DecorationSet>();

const swatches = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update: (value, tr) => {
    for (const effect of tr.effects) {
      if (effect.is(setSwatches)) return effect.value;
    }
    return value.map(tr.changes);
  },
  provide: (field) => EditorView.decorations.from(field),
});

const colors = (fileId: FileId) => [
  swatches,
  ViewPlugin.define((view) => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let gone = false;
    const load = async () => {
      const { doc } = view.state;
      const at = connect(fileId);
      if (!at) return;
      const found = await at.session
        .call(
          "colors",
          at.path,
          doc.toString(),
          view.visibleRanges.map(({ from, to }) => ({ from, to })),
        )
        .catch(() => null);
      if (gone || !found || view.state.doc !== doc) return;
      const marks = found.map(({ css, from }) => swatch(css, from));
      view.dispatch({ effects: setSwatches.of(Decoration.set(marks, true)) });
    };
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void load(), COLORS_DELAY_MS);
    };
    schedule();
    return {
      update: ({ docChanged, viewportChanged, transactions }) => {
        const asked = transactions.some(({ effects }) =>
          effects.some((effect) => effect.is(refresh)),
        );
        if (docChanged || viewportChanged || asked) schedule();
      },
      destroy: () => {
        gone = true;
        if (timer) clearTimeout(timer);
      },
    };
  }),
];

/* ──────────────────────────── Suggestions ──────────────────────────── */

interface ColorCompletion extends Completion {
  color?: string;
}

const toOption = (found: StyleCompletion, order: number): ColorCompletion => {
  const { label, type, detail, info, color, insert } = found;
  return {
    label,
    type,
    detail,
    color,
    // The service's own order; the editor's would put "p-10" before "p-2".
    boost: -order / 100,
    ...(info && {
      info: () =>
        h(
          "div",
          { className: "cm-type-info" },
          h(
            type === "class" || type === "constant" ? "pre" : "p",
            {
              className:
                type === "class" || type === "constant"
                  ? "cm-type-signature"
                  : "cm-type-docs",
            },
            info,
          ),
        ),
    }),
    apply: found.snippet
      ? snippet(insert)
      : (view, completion, from, to) => {
          view.dispatch({
            changes: { from, to, insert },
            selection: { anchor: from + insert.length },
            annotations: pickedCompletion.of(completion),
            userEvent: "input.complete",
            scrollIntoView: true,
          });
          if (found.variant) startCompletion(view);
        },
  };
};

/** What the language offers by itself, until the service has started. */
const languageCompletions = async (context: CompletionContext) => {
  const sources = context.state.languageDataAt<unknown>(
    "autocomplete",
    context.pos,
  );
  for (const source of sources) {
    if (typeof source !== "function") continue;
    const result = await (source as CompletionSource)(context);
    if (result) return result;
  }
  return null;
};

/** Classes, and in stylesheets everything CSS has. */
export const styleCompletions =
  (fileId: FileId, { stylesheet = false } = {}): CompletionSource =>
  async (context): Promise<CompletionResult | null> => {
    const before = context.matchBefore(
      stylesheet ? /[@:(#.\w-][ \w-]*$/ : /[^\s"'`]+$/,
    );
    if (!before && !context.explicit) return null;
    const at = connect(fileId);
    if (!at) return stylesheet ? languageCompletions(context) : null;
    const result = await at.session
      .call("completions", at.path, context.state.doc.toString(), context.pos)
      .catch(() => null);
    if (context.aborted || !result?.options.length) return null;
    return {
      from: result.from,
      to: result.to,
      options: result.options.map((option, index) =>
        toOption(option, result.complete ? 0 : index),
      ),
      ...(result.complete
        ? { validFor: /^[@:#.]?[\w-]*$/ }
        : { filter: false }),
    };
  };

/** Shows a suggestion's colour between its icon and its name. */
export const completionSwatches = autocompletion({
  addToOptions: [
    {
      position: 30,
      render: (completion: ColorCompletion) => {
        if (!completion.color) return null;
        const swatch = h("span", { className: "cm-swatch" });
        swatch.style.setProperty("--swatch", completion.color);
        return swatch;
      },
    },
  ],
});

/* ─────────────────────────────── Hover ─────────────────────────────── */

const meanings = (fileId: FileId) =>
  hoverTooltip(
    async (view, position) => {
      const at = connect(fileId);
      const found = await at?.session
        .call("hover", at.path, view.state.doc.toString(), position)
        .catch(() => null);
      if (!found) return null;
      return {
        pos: found.from,
        end: found.to,
        above: true,
        create: () => ({
          dom: h(
            "div",
            { className: "cm-type-info" },
            found.code
              ? h("pre", { className: "cm-type-signature" }, found.code)
              : h("p", { className: "cm-type-docs" }, found.text ?? ""),
          ),
        }),
      };
    },
    { hoverTime: 350 },
  );

/**
 * Colours, mistakes and meanings of a file's CSS and Tailwind classes, and
 * suggestions in stylesheets and HTML. Code files have their own list of
 * suggestions, which includes `styleCompletions`.
 */
export const styles = (fileId: FileId, fileName: string): Extension => {
  const stylesheet = isCssFile(fileName);
  const source = styleCompletions(fileId, { stylesheet });
  return [
    follow,
    problems(fileId),
    colors(fileId),
    meanings(fileId),
    completionSwatches,
    stylesheet
      ? autocompletion({ override: [source] })
      : isHtmlFile(fileName)
        ? autocompletion({
            override: [source, languageCompletions],
          })
        : [],
  ];
};
