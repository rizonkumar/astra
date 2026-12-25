"use client";

import { defaultFilter } from "cmdk";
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
  type WorkbenchAction,
} from "../actions";
import { rankCommands, splitRecent } from "../lib/recent-first";
import {
  getRecentCommands,
  rememberCommand,
} from "../store/use-recent-commands";
import { useWorkbenchStore } from "../store/use-workbench-store";
import { CommandKbd } from "./keybinding-kbd";
import {
  useCloseOverlay,
  WorkbenchCommand,
  WorkbenchDialog,
} from "./workbench-dialog";

/** One heading of the palette with its commands. */
interface Group {
  heading: string;
  actions: WorkbenchAction[];
}

/** Under their categories: in the registry's order, or as the best match has it. */
const byCategory = (
  actions: readonly WorkbenchAction[],
  categories: Iterable<string>,
): Group[] =>
  [...categories]
    .map((heading) => ({
      heading,
      actions: actions.filter((action) => action.category === heading),
    }))
    .filter((group) => group.actions.length > 0);

const idOf = (action: WorkbenchAction) => action.id;

const PaletteContent = ({ context }: { context: ActionContext }) => {
  const close = useCloseOverlay();
  const initialQuery = useWorkbenchStore((store) => store.overlayQuery);
  const [search, setSearch] = useState(initialQuery);
  const [recent] = useState(() => getRecentCommands("workbench"));
  // Snapshot on open: enabled-ness (open tabs, active editor) doesn't change while it's up.
  const actions = useMemo(() => runnableActions(context), [context]);
  const query = search.trim();
  const groups = useMemo(() => {
    if (!query) {
      const { used, others } = splitRecent(actions, idOf, recent);
      const all = byCategory(others, ACTION_CATEGORIES);
      return used.length > 0
        ? [{ heading: "Recently used", actions: used }, ...all]
        : all;
    }
    const found = rankCommands(
      actions,
      ({ category, label, keywords }) =>
        defaultFilter(`${category}: ${label}`, query, keywords),
      idOf,
      recent,
      ({ label }) => label.toLowerCase() === query.toLowerCase(),
    );
    return byCategory(found, new Set(found.map(({ category }) => category)));
  }, [actions, query, recent]);

  return (
    <WorkbenchCommand shouldFilter={false}>
      <CommandInput
        autoFocus
        value={search}
        onValueChange={setSearch}
        placeholder="Type a command…"
        aria-label="Command"
      />
      <CommandList>
        <CommandEmpty>No matching commands.</CommandEmpty>
        {groups.map(({ heading, actions }) => (
          <CommandGroup key={heading} heading={heading}>
            {actions.map((action) => (
              <CommandItem
                key={action.id}
                value={action.id}
                onSelect={() =>
                  close(() => {
                    rememberCommand("workbench", action.id);
                    runAction(action, context);
                  })
                }
              >
                <span className="truncate">{action.label}</span>
                <CommandKbd id={action.id} className="ml-auto" />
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
