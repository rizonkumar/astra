"use client";

import { SearchIcon } from "lucide-react";
import { useDeferredValue, useState } from "react";

import { Input } from "@/components/ui/input";
import { ACTION_CATEGORIES, ACTIONS } from "@/features/workbench/actions";
import { KeybindingKbd } from "@/features/workbench/components/keybinding-kbd";

import { SettingsGroup } from "./settings-row";

const BOUND = ACTIONS.filter((action) => action.keybinding);

const matches = (query: string, text: string) =>
  text.toLowerCase().includes(query);

/** Every keyboard shortcut, read from the workbench command registry. */
export const ShortcutsSection = () => {
  const [query, setQuery] = useState("");
  const search = useDeferredValue(query.trim().toLowerCase());
  const groups = ACTION_CATEGORIES.map((category) => ({
    category,
    actions: BOUND.filter(
      (action) =>
        action.category === category &&
        (!search ||
          matches(search, action.label) ||
          matches(search, category) ||
          action.keywords?.some((keyword) => matches(search, keyword))),
    ),
  })).filter((group) => group.actions.length > 0);

  return (
    <div className="flex flex-col gap-6">
      <div className="relative">
        <SearchIcon
          aria-hidden
          className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 stroke-[1.5]"
        />
        <Input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search shortcuts"
          aria-label="Search shortcuts"
          className="h-8 pl-8"
        />
      </div>
      {groups.length === 0 ? (
        <p className="text-muted-foreground text-center text-[13px]">
          No shortcut matches “{query}”.
        </p>
      ) : (
        groups.map(({ category, actions }) => (
          <SettingsGroup key={category} title={category}>
            {actions.map((action) => (
              <div
                key={action.id}
                className="flex min-h-10 items-center justify-between gap-4 px-4 py-1.5"
              >
                <span className="min-w-0 truncate text-[13px]">
                  {action.label}
                  {action.keyHandledElsewhere &&
                    action.category === "Editor" && (
                      <span className="text-faint-foreground ml-2 text-xs">
                        in the editor
                      </span>
                    )}
                </span>
                {action.keybinding && (
                  <KeybindingKbd
                    binding={action.keybinding}
                    className="shrink-0 pointer-coarse:inline-flex"
                  />
                )}
              </div>
            ))}
          </SettingsGroup>
        ))
      )}
    </div>
  );
};
