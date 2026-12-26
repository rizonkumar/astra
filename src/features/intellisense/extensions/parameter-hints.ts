import { closeCompletion, currentCompletions } from "@codemirror/autocomplete";
import { syntaxTree } from "@codemirror/language";
import {
  Prec,
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
  type Text,
} from "@codemirror/state";
import {
  EditorView,
  keymap,
  showTooltip,
  ViewPlugin,
  type Tooltip,
  type TooltipView,
  type ViewUpdate,
} from "@codemirror/view";
import { toast } from "sonner";

import { h, svgIcon } from "@/features/editor/extensions/dom";

import type { Signature, SignatureHelp } from "../lib/protocol";
import { renderSignature } from "./signature";

export type AskForHelp = (
  doc: Text,
  position: number,
  typed?: "(" | ",",
) => Promise<SignatureHelp | null>;

export interface Hint {
  help: SignatureHelp;
  /** The signature shown. */
  index: number;
  /** Picked with the arrow keys, so it stays while typing goes on. */
  picked: boolean;
}

/** Long enough to skip the keys of a fast typist, too short to notice. */
const DELAY_MS = 60;

const setHint = StateEffect.define<Hint | null>();
const requestHint = StateEffect.define<null>();

/** The parameter an argument goes to: all extra ones to a "...rest". */
export const currentParameter = (
  { parameters, variadic }: Signature,
  argument: number,
) => (variadic ? Math.min(argument, parameters.length - 1) : argument);

/** The new answer, on the signature someone picked in the last one. */
export const keepPicked = (help: SignatureHelp, before: Hint | null): Hint => {
  const same =
    before?.picked && before.help.signatures.length === help.signatures.length;
  return {
    help,
    index: same ? before.index : help.selected,
    picked: Boolean(same),
  };
};

/** A signature's text, and where the current parameter is in it. */
export const signatureText = (signature: Signature, argument: number) => {
  const { prefix, parameters, separator, suffix } = signature;
  const current = currentParameter(signature, argument);
  let text = prefix;
  let strong: { from: number; to: number } | undefined;
  parameters.forEach(({ label }, index) => {
    if (index > 0) text += separator;
    if (index === current)
      strong = { from: text.length, to: text.length + label.length };
    text += label;
  });
  return { text: text + suffix, strong };
};

/** What a screen reader hears: the call first, then only what changed. */
export const spokenHint = ({ help, index }: Hint, before: Hint | null) => {
  const signature = help.signatures[index];
  const { text } = signatureText(signature, help.argument);
  const at = currentParameter(signature, help.argument);
  const parameter = signature.parameters[at];
  const sameCall =
    before?.index === index &&
    signatureText(before.help.signatures[index], 0).text === text;
  if (
    sameCall &&
    currentParameter(before.help.signatures[index], before.help.argument) === at
  ) {
    return "";
  }
  const spoken = parameter
    ? [`Parameter ${parameter.label}`, parameter.documentation]
    : [];
  if (!sameCall) {
    const count = help.signatures.length;
    spoken.unshift(
      count > 1 ? `Signature ${index + 1} of ${count}: ${text}` : text,
    );
  }
  return spoken.filter(Boolean).join(". ");
};

/* ─────────────────────────────── Popover ─────────────────────────────── */

const CHEVRON = { up: "m18 15-6-6-6 6", down: "m6 9 6 6 6-6" };

const stepButton = (view: EditorView, direction: 1 | -1) => {
  const button = h(
    "button",
    {
      type: "button",
      className: "cm-hint-step",
      title: direction === 1 ? "Next signature" : "Previous signature",
      // The arrow keys do the same without leaving the code.
      tabIndex: -1,
      // The editor keeps the focus, or the popover would close.
      onmousedown: (event) => event.preventDefault(),
      onclick: () => step(view, direction),
    },
    svgIcon(direction === 1 ? CHEVRON.down : CHEVRON.up, "size-3.5"),
  );
  button.setAttribute("aria-label", button.title);
  return button;
};

const content = (view: EditorView, { help, index }: Hint) => {
  const signature = help.signatures[index];
  const { text, strong } = signatureText(signature, help.argument);
  const parameter =
    signature.parameters[currentParameter(signature, help.argument)];
  const nodes: Node[] = [];
  if (help.signatures.length > 1) {
    nodes.push(
      h(
        "div",
        { className: "cm-hint-steps" },
        stepButton(view, -1),
        h("span", {}, `${index + 1} of ${help.signatures.length}`),
        stepButton(view, 1),
      ),
    );
  }
  const body = h(
    "div",
    { className: "cm-type-info" },
    renderSignature(text, strong),
  );
  if (parameter?.documentation) {
    const [name] = parameter.label.split(/[?:]/);
    body.append(
      h(
        "p",
        { className: "cm-type-docs" },
        h("strong", {}, name.replace(/^\.{3}/, "")),
        ` ${parameter.documentation}`,
      ),
    );
  }
  if (signature.documentation) {
    body.append(h("p", { className: "cm-type-docs" }, signature.documentation));
  }
  nodes.push(body);
  return nodes;
};

const create = (view: EditorView): TooltipView => {
  const dom = h("div", { className: "cm-parameter-hint" });
  const draw = () => {
    const hint = view.state.field(parameterHint, false);
    if (hint) dom.replaceChildren(...content(view, hint));
  };
  draw();
  return {
    dom,
    update: ({ startState, state }) => {
      if (
        startState.field(parameterHint, false) !==
        state.field(parameterHint, false)
      ) {
        draw();
      }
    },
  };
};

/** At the call while it is on the cursor's line, else at that line's code. */
const placeOf = (state: EditorState, from: number) => {
  const { head } = state.selection.main;
  const line = state.doc.lineAt(head);
  if (from >= line.from && from <= line.to) return from;
  const indent = /^\s*/.exec(line.text)![0].length;
  return Math.min(line.from + indent, head);
};

export const parameterHint = StateField.define<Hint | null>({
  create: () => null,
  update: (hint, tr) => {
    for (const effect of tr.effects) {
      if (effect.is(setHint)) return effect.value;
    }
    if (!hint || (!tr.docChanged && !tr.selection)) return hint;
    const from = tr.changes.mapPos(hint.help.from, -1);
    const { main, ranges } = tr.newSelection;
    // Out of the call to the left; the other ways out need TypeScript.
    if (ranges.length > 1 || main.head < from) return null;
    return from === hint.help.from
      ? hint
      : { ...hint, help: { ...hint.help, from } };
  },
  provide: (field) =>
    showTooltip.compute([field, "selection"], (state): Tooltip | null => {
      const hint = state.field(field);
      return (
        hint && { pos: placeOf(state, hint.help.from), above: true, create }
      );
    }),
});

/* ─────────────────────────────── Commands ─────────────────────────────── */

const show = (view: EditorView, hint: Hint) => {
  const spoken = spokenHint(hint, view.state.field(parameterHint));
  view.dispatch({
    effects: [
      setHint.of(hint),
      ...(spoken ? [EditorView.announce.of(spoken)] : []),
    ],
  });
};

/** Not `completionStatus`: that one is "active" for an empty list too. */
const listsSuggestions = (state: EditorState) =>
  currentCompletions(state).length > 0;

const step = (view: EditorView, direction: 1 | -1) => {
  const hint = view.state.field(parameterHint);
  const count = hint?.help.signatures.length ?? 0;
  // The arrow keys belong to the list of suggestions while it is open.
  if (!hint || count < 2 || listsSuggestions(view.state)) {
    return false;
  }
  const index = (hint.index + direction + count) % count;
  show(view, { ...hint, index, picked: true });
  return true;
};

export const closeParameterHint = (view: EditorView) => {
  if (!view.state.field(parameterHint, false)) return false;
  view.dispatch({ effects: setHint.of(null) });
  return true;
};

/** Shows the hint for the call the cursor is in, or says there is none. */
export const showParameterHint = (view: EditorView) =>
  view.dispatch({ effects: requestHint.of(null) });

/** The "(" or "," that was just typed, also when its ")" came with it. */
const typedTrigger = ({ transactions, state }: ViewUpdate) => {
  if (!transactions.some((tr) => tr.isUserEvent("input.type"))) return null;
  const { head } = state.selection.main;
  const char = state.sliceDoc(head - 1, head);
  return char === "(" || char === "," ? char : null;
};

/** Text, where a "(" or "," calls nothing. */
const TEXT =
  /^(?:String|TemplateString|RegExp|\w+Comment|JSXText|JSXAttributeValue)$/;

const isInText = (state: EditorState) =>
  TEXT.test(syntaxTree(state).resolveInner(state.selection.main.head, -1).name);

const asker = (ask: AskForHelp) =>
  ViewPlugin.define((view) => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let round = 0;
    // A call was typed and TypeScript hasn't answered: typing on asks again.
    let waiting = false;
    const cancel = () => {
      round += 1;
      waiting = false;
      if (timer) clearTimeout(timer);
      timer = null;
    };
    const request = (typed: "(" | "," | null, asked: boolean) => {
      cancel();
      const current = round;
      timer = setTimeout(async () => {
        const { doc, selection } = view.state;
        const help = await ask(
          doc,
          selection.main.head,
          typed ?? undefined,
        ).catch(() => null);
        if (current !== round) return;
        waiting = false;
        if (help && help.signatures.length > 0) {
          show(view, keepPicked(help, view.state.field(parameterHint)));
        } else if (asked) {
          closeParameterHint(view);
          toast("Put the cursor inside a function call", {
            id: "parameter-hint",
          });
        } else closeParameterHint(view);
      }, DELAY_MS);
    };
    return {
      update: (update) => {
        const { docChanged, selectionSet, transactions, state } = update;
        const asked = transactions.some(({ effects }) =>
          effects.some((effect) => effect.is(requestHint)),
        );
        const open = state.field(parameterHint) !== null;
        if (asked) return request(null, true);
        if (!docChanged && !selectionSet) {
          // Closed by hand: an answer on its way must not bring it back.
          if (update.startState.field(parameterHint) && !open) cancel();
          return;
        }
        if (state.selection.ranges.length > 1) return cancel();
        const typed = typedTrigger(update);
        // An open hint stays up inside text, where typing "(" says nothing.
        if (open) request(null, false);
        else if (typed) {
          request(typed, false);
          waiting = !isInText(state);
        } else if (waiting && docChanged) {
          request(null, false);
          waiting = true;
        } else cancel();
      },
      destroy: cancel,
    };
  });

/**
 * What a function takes, shown above the call while it is typed. The
 * suggestions stay below the line, so both can be open.
 */
export const parameterHints = (ask: AskForHelp): Extension => [
  parameterHint,
  asker(ask),
  // Not a key binding: the suggestions' own come first, and take Escape while
  // they load or when they found nothing to list.
  Prec.high(
    EditorView.domEventHandlers({
      keydown: ({ key }, view) => {
        if (key !== "Escape" || listsSuggestions(view.state)) return false;
        if (!closeParameterHint(view)) return false;
        closeCompletion(view);
        return true;
      },
    }),
  ),
  Prec.high(
    keymap.of([
      { key: "ArrowDown", run: (view) => step(view, 1) },
      { key: "ArrowUp", run: (view) => step(view, -1) },
    ]),
  ),
  EditorView.domEventHandlers({
    blur: (_, view) => {
      closeParameterHint(view);
    },
  }),
];
