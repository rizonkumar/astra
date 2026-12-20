"use client";

import { useMemo, useState } from "react";

import {
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";

import {
  ACTION_CATEGORIES,
  runAction,
  runnableActions,
  type ActionContext,
} from "../actions";
import { useWorkbenchStore } from "../store/use-workbench-store";
import { KeybindingKbd } from "./keybinding-kbd";
import {
  useCloseOverlay,
  WorkbenchCommand,
  WorkbenchDialog,
} from "./workbench-dialog";

const PaletteContent = ({ context }: { context: ActionContext }) => {
  const close = useCloseOverlay();
  const initialQuery = useWorkbenchStore((store) => store.overlayQuery);
  const [search, setSearch] = useState(initialQuery);
  // Snapshot on open: enabled-ness (open tabs, active editor) doesn't change while it's up.
  const groups = useMemo(() => {
    const actions = runnableActions(context);
    return ACTION_CATEGORIES.map((category) => ({
      category,
      actions: actions.filter((action) => action.category === category),
    })).filter((group) => group.actions.length > 0);
  }, [context]);

  return (
    <WorkbenchCommand>
      <CommandInput
        autoFocus
        value={search}
        onValueChange={setSearch}
        placeholder="Type a command…"
        aria-label="Command"
      />
      <CommandList>
        <CommandEmpty>No matching commands.</CommandEmpty>
        {groups.map(({ category, actions }) => (
          <CommandGroup key={category} heading={category}>
            {actions.map((action) => (
              <CommandItem
                key={action.id}
                value={`${category}: ${action.label}`}
                keywords={action.keywords}
                onSelect={() => close(() => runAction(action, context))}
              >
                <span className="truncate">{action.label}</span>
                {action.keybinding && (
                  <KeybindingKbd
                    binding={action.keybinding}
                    className="ml-auto"
                  />
                )}
              </CommandItem>
            ))}
          </CommandGroup>
        ))}
      </CommandList>
    </WorkbenchCommand>
  );
};

/** ⌘⇧P: every IDE command from the action registry, with its shortcut. */
export const CommandPalette = ({ context }: { context: ActionContext }) => (
  <WorkbenchDialog
    overlay="commandPalette"
    title="Command palette"
    description="Search for a command to run"
  >
    <PaletteContent context={context} />
  </WorkbenchDialog>
);
