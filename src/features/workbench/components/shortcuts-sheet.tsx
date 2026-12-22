"use client";

import { useMemo } from "react";

import {
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";

import {
  ACTION_CATEGORIES,
  ACTIONS,
  isActionEnabled,
  runAction,
  type ActionContext,
} from "../actions";
import {
  resolveKeybinding,
  useKeybindingStore,
} from "@/features/keybindings/store";

import { CommandKbd } from "./keybinding-kbd";
import {
  useCloseOverlay,
  WorkbenchCommand,
  WorkbenchDialog,
} from "./workbench-dialog";

const ShortcutsContent = ({ context }: { context: ActionContext }) => {
  const close = useCloseOverlay();
  const overrides = useKeybindingStore((state) => state.overrides);
  const groups = useMemo(
    () =>
      ACTION_CATEGORIES.map((category) => ({
        category,
        actions: ACTIONS.filter(
          (action) =>
            action.category === category &&
            resolveKeybinding(action.id, overrides),
        ),
      })).filter((group) => group.actions.length > 0),
    [overrides],
  );
  const enabled = useMemo(
    () =>
      new Set(
        ACTIONS.filter(
          (action) => action.run && isActionEnabled(action, context),
        ).map((action) => action.id),
      ),
    [context],
  );

  return (
    <WorkbenchCommand>
      <CommandInput
        autoFocus
        placeholder="Search shortcuts…"
        aria-label="Search shortcuts"
      />
      <CommandList>
        <CommandEmpty>No matching shortcuts.</CommandEmpty>
        {groups.map(({ category, actions }) => (
          <CommandGroup key={category} heading={category}>
            {actions.map((action) => (
              <CommandItem
                key={action.id}
                value={`${category}: ${action.label}`}
                keywords={action.keywords}
                disabled={!enabled.has(action.id)}
                onSelect={() => close(() => runAction(action, context))}
                className="data-[disabled=true]:opacity-70"
              >
                <span className="truncate">{action.label}</span>
                {action.keyHandledElsewhere && action.category === "Editor" && (
                  <span className="label-micro">in editor</span>
                )}
                <CommandKbd
                  id={action.id}
                  className="ml-auto pointer-coarse:inline-flex"
                />
              </CommandItem>
            ))}
          </CommandGroup>
        ))}
      </CommandList>
    </WorkbenchCommand>
  );
};

/** ⌘/: every keybinding, generated from the action registry. */
export const ShortcutsSheet = ({ context }: { context: ActionContext }) => (
  <WorkbenchDialog
    overlay="shortcuts"
    title="Keyboard shortcuts"
    description="Every keyboard shortcut in the editor"
  >
    <ShortcutsContent context={context} />
  </WorkbenchDialog>
);
