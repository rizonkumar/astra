"use client";

import {
  BoxIcon,
  CodeXmlIcon,
  ComponentIcon,
  ListIcon,
  type LucideIcon,
  ShapesIcon,
  SquareFunctionIcon,
  VariableIcon,
} from "lucide-react";
import { useMemo, useRef, useState, type ReactNode } from "react";

import { EmptyState } from "@/components/empty-state";
import { ListSkeleton } from "@/components/skeletons";
import { Button } from "@/components/ui/button";
import {
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { useEditorPreferences } from "@/features/editor/store/use-editor-preferences";
import {
  useCloseOverlay,
  WorkbenchCommand,
  WorkbenchDialog,
} from "@/features/workbench/components/workbench-dialog";
import { useWorkbenchStore } from "@/features/workbench/store/use-workbench-store";
import { formatCount } from "@/lib/format";

import type { Id } from "../../../../convex/_generated/dataModel";
import { useProjectSymbols } from "../hooks/use-project-symbols";
import { openLocation } from "../lib/navigation";
import type { CodeSymbol, SymbolKind } from "../lib/protocol";
import { rankSymbols, type RankedSymbol } from "../lib/rank-symbols";

/** Enough to choose from; typing narrows the rest. */
const MAX_SHOWN = 100;

const KIND_ICONS: Record<SymbolKind, LucideIcon> = {
  component: ComponentIcon,
  function: SquareFunctionIcon,
  method: SquareFunctionIcon,
  class: BoxIcon,
  type: ShapesIcon,
  enum: ListIcon,
  variable: VariableIcon,
};

/** The name with the letters that matched emphasised, in as few pieces as can be. */
const MatchedName = ({ symbol, indices }: RankedSymbol) => {
  const matched = new Set(indices);
  const parts: { text: string; isMatch: boolean }[] = [];
  symbol.name.split("").forEach((char, index) => {
    const isMatch = matched.has(index);
    const last = parts.at(-1);
    if (last?.isMatch === isMatch) last.text += char;
    else parts.push({ text: char, isMatch });
  });
  return parts.map(({ text, isMatch }, index) =>
    isMatch ? (
      <mark
        key={index}
        className="text-foreground bg-transparent font-semibold"
      >
        {text}
      </mark>
    ) : (
      text
    ),
  );
};

const SymbolRow = (found: RankedSymbol) => {
  const { name, kind, container, path, line } = found.symbol;
  const Icon = KIND_ICONS[kind];
  return (
    <>
      <Icon aria-hidden className="size-4 stroke-[1.5]" />
      <span className="flex min-w-0 flex-1 items-baseline gap-x-2 max-sm:flex-col">
        <span
          title={name}
          className="max-w-full min-w-0 shrink truncate font-mono text-[12.5px] sm:max-w-[60%] sm:shrink-0"
        >
          <MatchedName {...found} />
          <span className="sr-only">, {kind}</span>
          {container && (
            <span className="text-muted-foreground"> in {container}</span>
          )}
        </span>
        <span
          title={`${path}:${line}`}
          className="text-muted-foreground max-w-full min-w-0 truncate font-mono text-[11px]"
        >
          <span className="sr-only">, </span>
          {path}
          <span className="tabular-nums">:{line}</span>
        </span>
      </span>
      <span aria-hidden className="text-faint-foreground shrink-0 text-[11px]">
        {kind}
      </span>
    </>
  );
};

const GoToSymbolContent = ({ projectId }: { projectId: Id<"projects"> }) => {
  const close = useCloseOverlay();
  const initialQuery = useWorkbenchStore((store) => store.overlayQuery);
  const [search, setSearch] = useState(initialQuery);
  const fieldRef = useRef<HTMLInputElement>(null);
  const project = useProjectSymbols(projectId);
  const symbols = project.status === "ready" ? project.symbols : null;
  const activePath = project.status === "ready" ? project.activePath : null;
  const query = search.trim();

  const { found, total } = useMemo(() => {
    if (!symbols) return { found: [], total: 0 };
    if (query) return rankSymbols(symbols, query, MAX_SHOWN);
    // Nothing typed yet: what the open file has, in its own order.
    const own = symbols.filter(({ path }) => path === activePath);
    return {
      found: own.slice(0, MAX_SHOWN).map((symbol) => ({ symbol, indices: [] })),
      total: own.length,
    };
  }, [symbols, query, activePath]);

  const open = (symbol: CodeSymbol) =>
    close(() => openLocation(symbol), { movesFocus: true });

  // The button goes away once it is pressed; what comes next is typing a name.
  const focusField = () => fieldRef.current?.focus();

  let message: ReactNode = null;
  if (project.status === "off") {
    message = (
      <EmptyState
        icon={CodeXmlIcon}
        title="Code intelligence is off"
        action={
          <Button
            size="sm"
            variant="outline"
            className="pointer-coarse:h-10"
            onClick={() => {
              useEditorPreferences
                .getState()
                .togglePreference("codeIntelligence");
              focusField();
            }}
          >
            Turn it on
          </Button>
        }
      >
        It finds the symbols in your files, in this browser.
      </EmptyState>
    );
  } else if (project.status === "failed") {
    message = (
      <EmptyState
        action={
          <Button
            size="sm"
            variant="outline"
            className="pointer-coarse:h-10"
            onClick={() => {
              project.retry();
              focusField();
            }}
          >
            Try again
          </Button>
        }
      >
        <span role="alert">
          Couldn&apos;t read the project&apos;s code. Check your connection.
        </span>
      </EmptyState>
    );
  } else if (project.status === "loading") {
    message = (
      <ListSkeleton
        rows={5}
        meta
        className="px-3 py-2"
        label="Reading the project's code"
      />
    );
  } else if (project.symbols.length === 0) {
    message = (
      <EmptyState icon={CodeXmlIcon}>
        No symbols yet. They come from TypeScript and JavaScript files.
      </EmptyState>
    );
  } else if (found.length === 0) {
    message = (
      <p className="text-muted-foreground px-4 py-8 text-center text-[13px] break-words">
        {query
          ? `No symbol matches “${query}”.`
          : "Type the name of a function, component, class or type."}
      </p>
    );
  }

  return (
    <WorkbenchCommand
      shouldFilter={false}
      // Two lines fit in a row on a phone.
      className="max-sm:[&_[cmdk-item]]:h-12!"
    >
      <CommandInput
        ref={fieldRef}
        autoFocus
        value={search}
        onValueChange={setSearch}
        placeholder="Search functions, components, classes and types"
        aria-label="Symbol name"
      />
      <p role="status" className="sr-only">
        {query && symbols && symbols.length > 0
          ? `${total === 0 ? "No" : total} ${total === 1 ? "symbol matches" : "symbols match"}`
          : ""}
      </p>
      {/* Outside the list: a listbox may hold only its options. */}
      {message}
      <CommandList className={message ? "hidden" : undefined}>
        {found.length > 0 && (
          <CommandGroup heading={query ? "Symbols" : "In this file"}>
            {found.map((item) => {
              const { path, line, column } = item.symbol;
              const value = `${path}:${line}:${column}`;
              return (
                <CommandItem
                  key={value}
                  value={value}
                  onSelect={() => open(item.symbol)}
                >
                  <SymbolRow {...item} />
                </CommandItem>
              );
            })}
          </CommandGroup>
        )}
        {total > found.length && (
          <p className="text-muted-foreground px-3 py-2 text-xs tabular-nums">
            Showing the first {MAX_SHOWN} of {formatCount(total)}. Type to
            narrow them down.
          </p>
        )}
      </CommandList>
    </WorkbenchCommand>
  );
};

/** ⌘⇧O: every function, component, class and type in the project, by name. */
export const GoToSymbol = ({ projectId }: { projectId: Id<"projects"> }) => (
  <WorkbenchDialog
    overlay="goToSymbol"
    title="Go to symbol"
    description="Search the project's functions, components, classes and types by name"
  >
    <GoToSymbolContent projectId={projectId} />
  </WorkbenchDialog>
);
