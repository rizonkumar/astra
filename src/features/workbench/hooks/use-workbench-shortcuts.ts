import { useEffect } from "react";

import { ACTIONS, runAction, type ActionContext } from "../actions";
import {
  isApplePlatform,
  matchesKeybinding,
  usesCommandModifier,
} from "../keybindings";

const BOUND_ACTIONS = ACTIONS.filter(
  (action) => action.keybinding && action.run && !action.keyHandledElsewhere,
);

const isTextField = (element: Element) =>
  element.matches("input, textarea, select, [contenteditable='true']");

/** Dispatches every registry keybinding; one capture-phase listener for the IDE. */
export const useWorkbenchShortcuts = (context: ActionContext) => {
  useEffect(() => {
    const apple = isApplePlatform();

    const onKeyDown = (event: KeyboardEvent) => {
      const action = BOUND_ACTIONS.find(
        ({ keybinding }) =>
          keybinding && matchesKeybinding(event, keybinding, apple),
      );
      if (!action?.keybinding) return;

      const target = event.target instanceof Element ? event.target : null;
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
