import { useEffect } from "react";

import { getActiveEditorView } from "@/features/editor/lib/editor-bridge";

import { ACTIONS, runAction, type ActionContext } from "../actions";
import {
  codeFor,
  isApplePlatform,
  matchesKeybinding,
  usesCommandModifier,
} from "../keybindings";

const BOUND_ACTIONS = ACTIONS.filter(
  (action) => action.keybinding && action.run && !action.keyHandledElsewhere,
);
const SINGLE_KEY = BOUND_ACTIONS.filter((action) => !action.keybinding?.then);
const CHORDS = BOUND_ACTIONS.filter((action) => action.keybinding?.then);

/** How long the second key of a chord (⌘K Z) is waited for. */
const CHORD_TIMEOUT_MS = 1_500;

const isTextField = (element: Element) =>
  element.matches("input, textarea, select, [contenteditable='true']");

const hasModifier = (event: KeyboardEvent) =>
  event.metaKey || event.ctrlKey || event.altKey || event.shiftKey;

/**
 * Dispatches every registry keybinding; one capture-phase listener for the IDE.
 * Chords start on their first key only when nothing else wants it (⌘K over an
 * editor selection stays quick edit).
 */
export const useWorkbenchShortcuts = (context: ActionContext) => {
  useEffect(() => {
    const apple = isApplePlatform();
    let chord: { actions: typeof CHORDS; expires: number } | null = null;

    const finishChord = (event: KeyboardEvent) => {
      const pending = chord;
      chord = null;
      if (!pending || Date.now() > pending.expires || hasModifier(event)) {
        return false;
      }
      const action = pending.actions.find(
        ({ keybinding }) =>
          keybinding?.then && event.code === codeFor(keybinding.then),
      );
      if (!action) return false;
      event.preventDefault();
      event.stopPropagation();
      runAction(action, context);
      return true;
    };

    const startChord = (event: KeyboardEvent, target: Element | null) => {
      const actions = CHORDS.filter(
        ({ keybinding }) =>
          keybinding && matchesKeybinding(event, keybinding, apple),
      );
      if (actions.length === 0) return false;
      const inEditor = Boolean(target?.closest(".cm-editor"));
      const editorSelection = getActiveEditorView()?.state.selection.main;
      if (inEditor && editorSelection && !editorSelection.empty) return false;
      if (target && !inEditor && isTextField(target)) return false;
      event.preventDefault();
      chord = { actions, expires: Date.now() + CHORD_TIMEOUT_MS };
      return true;
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (["Meta", "Control", "Shift", "Alt"].includes(event.key)) return;
      if (finishChord(event)) return;

      const target = event.target instanceof Element ? event.target : null;
      if (startChord(event, target)) return;

      const action = SINGLE_KEY.find(
        ({ keybinding }) =>
          keybinding && matchesKeybinding(event, keybinding, apple),
      );
      if (!action?.keybinding) return;

      const inEditor = Boolean(target?.closest(".cm-editor"));
      if (action.outsideEditorOnly && inEditor) return;
      if (
        !usesCommandModifier(action.keybinding) &&
        target &&
        !inEditor &&
        isTextField(target)
      ) {
        return;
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
