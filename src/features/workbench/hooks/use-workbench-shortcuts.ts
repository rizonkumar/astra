import { useEffect } from "react";

import { withoutAiWhenOff } from "@/features/editor/lib/ai-features";
import { getActiveEditorView } from "@/features/editor/lib/editor-bridge";
import { aiFeaturesOn } from "@/features/editor/store/use-editor-preferences";
import {
  isApplePlatform,
  matchesKeybinding,
  matchesThen,
  usesCommandModifier,
  type Keybinding,
} from "@/features/keybindings/core";
import {
  CHORD_TIMEOUT_MS,
  matchesCommand,
} from "@/features/keybindings/use-shortcuts";
import { getKeybinding, isRecordingKeys } from "@/features/keybindings/store";

import {
  ACTIONS,
  runAction,
  type ActionContext,
  type WorkbenchAction,
} from "../actions";

const DISPATCHED = ACTIONS.filter(
  (action) => action.run && !action.keyHandledElsewhere,
);

const isTextField = (element: Element) =>
  element.matches("input, textarea, select, [contenteditable='true']");

/**
 * Actions with their binding in effect now (the user's, else the default).
 * AI actions have no key while AI features are off, so it reaches the page.
 */
const boundActions = () =>
  withoutAiWhenOff(DISPATCHED, aiFeaturesOn()).flatMap((action) => {
    const binding = getKeybinding(action.id);
    return binding ? [[action, binding] as [WorkbenchAction, Keybinding]] : [];
  });

/**
 * Dispatches every workbench keybinding; one capture-phase listener for the
 * IDE. Bindings come from the keybinding registry, so custom keys apply at
 * once. Chords start on their first key only when nothing else wants it
 * (quick edit's key over an editor selection stays quick edit).
 */
export const useWorkbenchShortcuts = (context: ActionContext) => {
  useEffect(() => {
    const apple = isApplePlatform();
    let chord: {
      actions: [WorkbenchAction, Keybinding][];
      expires: number;
    } | null = null;

    const finishChord = (event: KeyboardEvent) => {
      const pending = chord;
      chord = null;
      if (!pending || Date.now() > pending.expires) return false;
      const match = pending.actions.find(([, binding]) =>
        matchesThen(event, binding, apple),
      );
      if (!match) return false;
      event.preventDefault();
      event.stopPropagation();
      runAction(match[0], context);
      return true;
    };

    const startChord = (
      event: KeyboardEvent,
      target: Element | null,
      bound: [WorkbenchAction, Keybinding][],
    ) => {
      const actions = bound.filter(
        ([, binding]) =>
          binding.then && matchesKeybinding(event, binding, apple),
      );
      if (actions.length === 0) return false;
      const inEditor = Boolean(target?.closest(".cm-editor"));
      const editorSelection = getActiveEditorView()?.state.selection.main;
      if (
        aiFeaturesOn() &&
        inEditor &&
        editorSelection &&
        !editorSelection.empty &&
        matchesCommand(event, "editor.quickEdit", apple)
      ) {
        return false;
      }
      if (target && !inEditor && isTextField(target)) return false;
      event.preventDefault();
      chord = { actions, expires: Date.now() + CHORD_TIMEOUT_MS };
      return true;
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (["Meta", "Control", "Shift", "Alt"].includes(event.key)) return;
      if (isRecordingKeys()) return;
      if (finishChord(event)) return;

      const target = event.target instanceof Element ? event.target : null;
      const bound = boundActions();
      if (startChord(event, target, bound)) return;

      const match = bound.find(
        ([, binding]) =>
          !binding.then && matchesKeybinding(event, binding, apple),
      );
      if (!match) return;
      const [action, binding] = match;

      const inEditor = Boolean(target?.closest(".cm-editor"));
      if (action.outsideEditorOnly && inEditor) return;
      // Keys without ⌘/Ctrl type text: never in fields, and in the code
      // editor only with ⌥ (⌥W, ⌥Z), so a plain-letter binding can't eat typing.
      if (!usesCommandModifier(binding)) {
        if (inEditor && !binding.alt) return;
        if (target && !inEditor && isTextField(target)) return;
      }

      event.preventDefault();
      if (!action.propagate) event.stopPropagation();
      runAction(action, context);
    };

    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () =>
      window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [context]);
};
