import {
  autocompletion,
  completeFromList,
  ifNotIn,
  pickedCompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
  type CompletionSource,
} from "@codemirror/autocomplete";
import {
  localCompletionSource,
  snippets,
  typescriptSnippets,
} from "@codemirror/lang-javascript";
import {
  forEachDiagnostic,
  linter,
  setDiagnosticsEffect,
  type Diagnostic,
} from "@codemirror/lint";
import {
  StateEffect,
  StateField,
  type Extension,
  type Text,
} from "@codemirror/state";
import {
  Decoration,
  EditorView,
  hoverTooltip,
  ViewPlugin,
  type DecorationSet,
} from "@codemirror/view";

import { h } from "@/features/editor/extensions/dom";
import { symbolLookup } from "@/features/editor/extensions/symbol-uses";
import { getLinter } from "@/features/lint/lib/project-linter";

import type { Id } from "../../../../convex/_generated/dataModel";
import { applyToView } from "../lib/apply-edits";
import { fileIndent } from "../lib/file-indent";
import { goToDefinition } from "../lib/navigation";
import type { CodeFix, TsCompletion } from "../lib/protocol";
import type { IntelSession } from "../lib/session";
import { typedName } from "../lib/typed-name";
import { getIntelSession, useIntelStore } from "../store/use-intel-store";
import { parameterHints } from "./parameter-hints";
import { renderSignature } from "./signature";

type FileId = Id<"files">;

const LINT_DELAY_MS = 400;
/** After other files or types change, before this one is checked again. */
const REFRESH_DELAY_MS = 500;

/** Sends the editor's text and returns where to ask about it. */
const connect = (fileId: FileId) => {
  // The text is only turned into a string when the document really changed.
  let last: { doc: Text; session: IntelSession } | null = null;
  return (doc: Text) => {
    const session = getIntelSession();
    if (!session) return null;
    if (last?.doc === doc && last.session === session) {
      const path = session.pathOf(fileId);
      return path ? { session, path } : null;
    }
    const path = session.sync(fileId, doc.toString());
    if (!path) return null;
    last = { doc, session };
    return { session, path };
  };
};

type Connect = ReturnType<typeof connect>;

/* ─────────────────────────────── Errors ─────────────────────────────── */

/** The most fixes listed under an error; ⌥⌘. lists them all. */
const FIXES_IN_TOOLTIP = 3;

/**
 * An error's text with its fixes under it, looked up once it is shown. `doc`
 * is the text the error was found in: the fixes only fit that one.
 */
const messageWithFixes = (
  view: EditorView,
  doc: Text,
  message: string,
  find: () => Promise<CodeFix[]>,
) => {
  const list = h("div", { className: "cm-fixes" });
  if (!view.state.doc.eq(doc)) return h("span", {}, message, list);
  void find()
    .then((fixes) => {
      for (const { title, edits } of fixes.slice(0, FIXES_IN_TOOLTIP)) {
        const button = h(
          "button",
          { className: "cm-fix", type: "button" },
          title,
        );
        button.addEventListener("click", () => {
          applyToView(view, doc, edits);
          view.focus();
        });
        list.append(button);
      }
    })
    .catch(() => undefined);
  return h("span", {}, message, list);
};

const refresh = StateEffect.define<null>();

const errors = (connection: Connect, fileId: FileId) =>
  linter(
    async (view): Promise<Diagnostic[]> => {
      const { doc } = view.state;
      const at = connection(doc);
      if (!at) return [];
      const found = await at.session
        .call("diagnostics", at.path)
        .catch(() => []);
      return found.map(({ from, to, severity, message, code }) => ({
        from: Math.min(from, doc.length),
        to: Math.min(to, doc.length),
        severity: severity === "unused" ? "hint" : severity,
        message,
        source: `ts ${code}`,
        ...(severity !== "unused" && {
          renderMessage: (shown) =>
            messageWithFixes(shown, doc, message, () =>
              at.session.call(
                "fixes",
                at.path,
                from,
                to,
                code,
                fileIndent(fileId),
              ),
            ),
        }),
        ...(severity === "unused" && { markClass: "cm-unused-code" }),
      }));
    },
    {
      delay: LINT_DELAY_MS,
      // Checking again (another file was saved) leaves an error's tooltip open
      // while the error is still there; null is the usual behaviour.
      hideOn: (tr, from, to) =>
        !tr.docChanged &&
        tr.effects.some(
          (effect) =>
            effect.is(setDiagnosticsEffect) &&
            effect.value.some((at) => at.from === from && at.to === to),
        )
          ? false
          : null,
      needsRefresh: ({ transactions }) =>
        transactions.some(({ effects }) =>
          effects.some((effect) => effect.is(refresh)),
        ),
    },
  );

const ESLINT = "eslint";

/** The ESLint marks shown now, moved along with the edits made since. */
const shownLint = (view: EditorView) => {
  const shown: Diagnostic[] = [];
  forEachDiagnostic(view.state, (diagnostic, from, to) => {
    if (diagnostic.source?.startsWith(ESLINT)) {
      shown.push({ ...diagnostic, from, to });
    }
  });
  return shown;
};

/**
 * What the project's own ESLint says. It is slower than the type checker, so
 * the marks from before stay until its new answer is in.
 */
const lintProblems = (connection: Connect) => {
  let answered: { doc: Text; found: Diagnostic[] } | null = null;
  return linter(
    (view): Diagnostic[] => {
      const { doc } = view.state;
      const at = connection(doc);
      if (!at) return [];
      const lint = getLinter(at.session.projectId);
      const answer = lint.lint(at.path, doc.toString());
      void answer.then((problems) => {
        const found = (problems ?? []).map(
          ({ from, to, severity, message, rule, fixes }): Diagnostic => ({
            from,
            to,
            severity,
            message,
            source: `${ESLINT} ${rule}`.trim(),
            renderMessage: (shown) =>
              messageWithFixes(shown, doc, message, async () => fixes),
          }),
        );
        const current =
          view.dom.isConnected && view.state.doc.eq(doc) ? view : null;
        const same =
          answered?.doc === doc &&
          answered.found
            .map(({ from, source }) => `${from} ${source}`)
            .join() ===
            found.map(({ from, source }) => `${from} ${source}`).join();
        if (!current || same) return;
        answered = { doc, found };
        current.dispatch({ effects: refresh.of(null) });
      });
      return answered?.doc === doc ? answered.found : shownLint(view);
    },
    { delay: LINT_DELAY_MS },
  );
};

/** Holds the file open in the session and checks again when the project changes. */
const follow = (fileId: FileId) =>
  ViewPlugin.define((view) => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let release: (() => void) | null = null;
    const recheck = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(
        () => view.dispatch({ effects: refresh.of(null) }),
        REFRESH_DELAY_MS,
      );
    };
    const attach = (session: IntelSession | null) => {
      release?.();
      release = null;
      if (!session) return;
      const letGo = session.hold(fileId);
      const unsubscribe = session.subscribe(recheck);
      const unsubscribeLint = getLinter(session.projectId).subscribe(recheck);
      release = () => {
        letGo();
        unsubscribe();
        unsubscribeLint();
      };
      recheck();
    };
    attach(getIntelSession());
    const stop = useIntelStore.subscribe((state, previous) => {
      if (state.session !== previous.session) attach(state.session);
    });
    return {
      destroy: () => {
        stop();
        release?.();
        if (timer) clearTimeout(timer);
      },
    };
  });

/* ───────────────────────────── Completions ───────────────────────────── */

const COMPLETION_TYPES: Record<string, string> = {
  function: "function",
  "local function": "function",
  method: "method",
  construct: "method",
  class: "class",
  interface: "interface",
  type: "type",
  "type parameter": "type",
  "primitive type": "type",
  enum: "enum",
  "enum member": "constant",
  const: "constant",
  let: "variable",
  var: "variable",
  "local var": "variable",
  parameter: "variable",
  alias: "variable",
  property: "property",
  getter: "property",
  setter: "property",
  "JSX attribute": "property",
  keyword: "keyword",
  module: "namespace",
  "external module name": "namespace",
  script: "namespace",
  directory: "namespace",
};

/** TypeScript's own order, within what the typed word matches. */
const boostOf = ({ sortText, source }: TsCompletion) => {
  if (source) return -30;
  if (sortText <= "11") return 20;
  return sortText >= "15" ? -10 : 0;
};

const describe = (signature: string, documentation: string) =>
  h(
    "div",
    { className: "cm-type-info" },
    ...(signature ? [renderSignature(signature)] : []),
    ...(documentation
      ? [h("p", { className: "cm-type-docs" }, documentation)]
      : []),
  );

const toOption = (
  entry: TsCompletion,
  position: number,
  { session, path }: NonNullable<ReturnType<Connect>>,
): Completion => {
  const details = () =>
    session.call("completionDetails", path, position, entry).catch(() => null);
  return {
    label: entry.label,
    type: COMPLETION_TYPES[entry.kind],
    detail: entry.source,
    boost: boostOf(entry),
    info: async () => {
      const found = await details();
      return found?.signature
        ? describe(found.signature, found.documentation)
        : null;
    },
    apply: (view, completion, from, to) => {
      const { doc } = view.state;
      const start = entry.from ?? from;
      // Asked before the text changes, so the edits fit the text above.
      const pending = entry.source ? details() : null;
      const insert = entry.insertText ?? entry.label;
      view.dispatch({
        changes: { from: start, to: Math.max(to, entry.to ?? to), insert },
        selection: { anchor: start + insert.length },
        annotations: pickedCompletion.of(completion),
        userEvent: "input.complete",
        scrollIntoView: true,
      });
      void pending?.then((found) => {
        const edits = (found?.edits ?? []).filter(
          (edit) =>
            edit.to <= start &&
            view.state.sliceDoc(0, edit.to) === doc.sliceString(0, edit.to),
        );
        if (edits.length === 0) return;
        view.dispatch({
          changes: edits.map((edit) => ({
            from: edit.from,
            to: edit.to,
            insert: edit.text,
          })),
          userEvent: "input.complete",
        });
      });
    },
  };
};

const typedCompletions =
  (connection: Connect): CompletionSource =>
  async (context: CompletionContext): Promise<CompletionResult | null> => {
    const { asks, validFor } = typedName(context.state, context.pos);
    if (!asks && !context.explicit) return null;
    const at = connection(context.state.doc);
    // The service isn't running yet: offer the names in this file.
    if (!at) return localCompletionSource(context);
    const result = await at.session
      .call("completions", at.path, context.pos)
      .catch(() => null);
    if (context.aborted || !result?.entries.length) return null;
    return {
      from: result.from,
      options: result.entries.map((entry) => toOption(entry, context.pos, at)),
      validFor: result.truncated ? undefined : validFor,
    };
  };

const NO_SNIPPETS_IN = [
  "TemplateString",
  "String",
  "RegExp",
  "LineComment",
  "BlockComment",
  "VariableDefinition",
  "PropertyDefinition",
  "PropertyName",
  "JSXText",
  "JSXAttributeValue",
  ".",
  "?.",
];

/* ──────────────────────────────── Types ──────────────────────────────── */

const types = (connection: Connect) =>
  hoverTooltip(
    async (view, position) => {
      if (!view.state.wordAt(position)) return null;
      const at = connection(view.state.doc);
      const info = await at?.session
        .call("hover", at.path, position)
        .catch(() => null);
      if (!info?.signature) return null;
      return {
        pos: info.from,
        end: info.to,
        above: true,
        create: () => ({ dom: describe(info.signature, info.documentation) }),
      };
    },
    { hoverTime: 350 },
  );

/* ───────────────────────────── ⌘ + click ───────────────────────────── */

const setLink = StateEffect.define<{ from: number; to: number } | null>();

const link = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update: (value, tr) => {
    for (const effect of tr.effects) {
      if (!effect.is(setLink)) continue;
      return effect.value
        ? Decoration.set(
            Decoration.mark({ class: "cm-definition-link" }).range(
              effect.value.from,
              effect.value.to,
            ),
          )
        : Decoration.none;
    }
    return tr.docChanged ? Decoration.none : value;
  },
  provide: (field) => EditorView.decorations.from(field),
});

const isLinkClick = (event: MouseEvent | KeyboardEvent) =>
  (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey;

const showLink = (
  view: EditorView,
  range: { from: number; to: number } | null,
) => {
  const current = view.state.field(link);
  let same = !range && current.size === 0;
  if (range) {
    current.between(range.from, range.to, (from, to) => {
      same = from === range.from && to === range.to;
    });
  }
  if (!same) view.dispatch({ effects: setLink.of(range) });
};

const wordUnder = (view: EditorView, event: MouseEvent) => {
  const position = view.posAtCoords({ x: event.clientX, y: event.clientY });
  if (position === null) return null;
  const word = view.state.wordAt(position);
  return word && { from: word.from, to: word.to, position };
};

/** ⌘/Ctrl marks the name under the pointer as a link; a click follows it. */
const definitionLinks = [
  link,
  EditorView.domEventHandlers({
    mousemove: (event, view) => {
      showLink(view, isLinkClick(event) ? wordUnder(view, event) : null);
    },
    mouseleave: (_, view) => showLink(view, null),
    keyup: (event, view) => {
      if (!isLinkClick(event)) showLink(view, null);
    },
    blur: (_, view) => showLink(view, null),
    mousedown: (event, view) => {
      if (event.button !== 0 || !isLinkClick(event)) return false;
      const word = wordUnder(view, event);
      // Elsewhere the click adds a cursor, as it does in other files.
      if (!word) return false;
      event.preventDefault();
      showLink(view, null);
      view.dispatch({ selection: { anchor: word.position } });
      view.focus();
      void goToDefinition(word.position);
      return true;
    },
  }),
];

/** Uses of the symbol at the cursor, as TypeScript scopes them. */
const uses = (connection: Connect) =>
  symbolLookup.of(async ({ doc }, position) => {
    const at = connection(doc);
    return at
      ? at.session.call("highlights", at.path, position).catch(() => null)
      : null;
  });

/** Errors, completions, hover types and go to definition for one file. */
export const intelligence = (
  fileId: FileId,
  {
    typescript,
    sources = [],
  }: {
    typescript: boolean;
    /** More suggestions, listed with these. */
    sources?: CompletionSource[];
  },
): Extension => {
  const connection = connect(fileId);
  return [
    follow(fileId),
    errors(connection, fileId),
    lintProblems(connection),
    autocompletion({
      override: [
        ...sources,
        typedCompletions(connection),
        ifNotIn(
          NO_SNIPPETS_IN,
          completeFromList(typescript ? typescriptSnippets : snippets),
        ),
      ],
    }),
    types(connection),
    uses(connection),
    parameterHints(async (doc, position, typed) => {
      const at = connection(doc);
      return at
        ? at.session.call("signatures", at.path, position, typed)
        : null;
    }),
    definitionLinks,
  ];
};
