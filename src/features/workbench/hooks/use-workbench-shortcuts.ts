import { useEffect, useRef } from "react";

import { withoutAiWhenOff } from "@/features/editor/lib/ai-features";
import { getActiveEditorView } from "@/features/editor/lib/editor-bridge";
import { aiFeaturesOn } from "@/features/editor/store/use-editor-preferences";
import {
  hasModifier,
  isApplePlatform,
  isModifierKey,
  matchesKeybinding,
  matchesThen,
  usesCommandModifier,
  type Keybinding,
} from "@/features/keybindings/core";
import {
  CHORD_TIMEOUT_MS,
  isComposingKey,
  isTextField,
  matchesCommand,
} from "@/features/keybindings/use-shortcuts";
import {
  getKeybinding,
  isRecordingKeys,
  useKeybindingStore,
} from "@/features/keybindings/store";

import {
  ACTIONS,
  runAction,
  type ActionContext,
  type WorkbenchAction,
} from "../actions";

const DISPATCHED = ACTIONS.filter(
  (action) => action.run && !action.keyHandledElsewhere,
);

type Bound = [WorkbenchAction, Keybinding][];

let boundCache: {
  overrides: unknown;
  aiOn: boolean;
  bound: Bound;
} | null = null;

/**
 * Actions with their binding in effect now (the user's, else the default).
 * AI actions have no key while AI features are off, so it reaches the page.
 * Rebuilt only when the user's bindings or the AI switch change, not on
 * every key press.
 */
const boundActions = (): Bound => {
  const overrides = useKeybindingStore.getState().overrides;
  const aiOn = aiFeaturesOn();
  if (boundCache?.overrides === overrides && boundCache.aiOn === aiOn) {
    return boundCache.bound;
  }
  const bound = withoutAiWhenOff(DISPATCHED, aiOn).flatMap((action) => {
    const binding = getKeybinding(action.id);
    return binding ? [[action, binding] as [WorkbenchAction, Keybinding]] : [];
  });
  boundCache = { overrides, aiOn, bound };
  return bound;
};

/**
 * Dispatches every workbench keybinding; one capture-phase listener for the
 * IDE. Bindings come from the keybinding registry, so custom keys apply at
 * once. Chords start on their first key only when nothing else wants it
 * (quick edit's key over an editor selection stays quick edit).
 */
export const useWorkbenchShortcuts = (context: ActionContext) => {
  // Read at key time, so a new context never re-subscribes the listener or
  // drops a chord that is waiting for its second key.
  const contextRef = useRef(context);
  useEffect(() => {
    contextRef.current = context;
  });

  useEffect(() => {
    const apple = isApplePlatform();
    let chord: {
      actions: [WorkbenchAction, Keybinding][];
      expires: number;
    } | null = null;

    /**
     * Runs the pending chord's second key. "failed" means a plain key that
     * is not any chord's second step: it ends the chord and is not a shortcut.
     */
    const finishChord = (event: KeyboardEvent) => {
      const pending = chord;
      chord = null;
      if (!pending || Date.now() > pending.expires) return "none";
      const match = pending.actions.find(([, binding]) =>
        matchesThen(event, binding, apple),
      );
      if (!match) return hasModifier(event) ? "none" : "failed";
      event.preventDefault();
      event.stopPropagation();
      runAction(match[0], contextRef.current);
      return "ran";
    };

    const startChord = (
      event: KeyboardEvent,
      target: Element | null,
      bound: Bound,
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
      if (isModifierKey(event.key) || isComposingKey(event)) return;
      if (isRecordingKeys()) return;
      const finished = finishChord(event);
      if (finished !== "none") return;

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
      if (action.insideEditorOnly && !inEditor) return;
      // Saving belongs to a panel with a Save of its own.
      if (action.id === "file.save" && target?.closest("[data-own-save]")) {
        return;
      }
      // Keys without ⌘/Ctrl type text: never in fields, and in the code
      // editor only with ⌥ (⌥W, ⌥Z), so a plain-letter binding can't eat typing.
      if (!usesCommandModifier(binding)) {
        if (inEditor && !binding.alt) return;
        if (target && !inEditor && isTextField(target)) return;
      }

      event.preventDefault();
      if (!action.propagate) event.stopPropagation();
      runAction(action, contextRef.current);
    };

    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () =>
      window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, []);
};
