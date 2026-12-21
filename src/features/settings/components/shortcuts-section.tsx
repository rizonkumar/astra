"use client";

import {
  KeyboardIcon,
  LockIcon,
  RotateCcwIcon,
  SearchIcon,
  XIcon,
} from "lucide-react";
import {
  useDeferredValue,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  findConflicts,
  type Conflict,
  type ShortcutCommand,
} from "@/features/keybindings/conflicts";
import {
  describeKeybinding,
  formatKeybinding,
  keybindingSearchText,
  keybindingsEqual,
  normalizeKeyQuery,
  strokeFromEvent,
  type KeyStroke,
  type Keybinding,
} from "@/features/keybindings/core";
import { COMMAND_CATEGORIES, COMMANDS } from "@/features/keybindings/registry";
import {
  resolveKeybinding,
  useKeybindingStore,
  type KeybindingOverrides,
} from "@/features/keybindings/store";
import { KeybindingKbd } from "@/features/workbench/components/keybinding-kbd";
import { useModifierKey } from "@/hooks/use-modifier-key";

import { SettingsGroup } from "./settings-row";

const includes = (query: string, text: string) =>
  text.toLowerCase().includes(query);

const toBinding = (strokes: KeyStroke[]): Keybinding | null => {
  if (strokes.length === 0) return null;
  if (strokes.length === 1) return strokes[0];
  return { ...strokes[0], then: strokes[1] };
};

/**
 * Captures key presses while it has focus. Every other shortcut listener
 * stands down meanwhile (`isRecordingKeys`), and the capture-phase handler
 * keeps Esc from closing Settings.
 */
const useKeyRecorder = (
  ref: React.RefObject<HTMLElement | null>,
  onKey: (event: KeyboardEvent) => void,
) => {
  const latest = useRef(onKey);
  useEffect(() => {
    latest.current = onKey;
  });
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (document.activeElement !== ref.current) return;
      if (event.key === "Tab") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      latest.current(event);
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () =>
      window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [ref]);
};

/* ──────────────────────────────── Recorder ──────────────────────────────── */

const Recorder = ({
  command,
  current,
  overrides,
  onDone,
}: {
  command: ShortcutCommand;
  current: Keybinding | null;
  overrides: KeybindingOverrides;
  onDone: () => void;
}) => {
  const apple = useModifierKey() === "⌘";
  const setBinding = useKeybindingStore((state) => state.setBinding);
  const setBindings = useKeybindingStore((state) => state.setBindings);
  const reset = useKeybindingStore((state) => state.reset);
  const [strokes, setStrokes] = useState<KeyStroke[]>([]);
  const ref = useRef<HTMLDivElement>(null);
  const hintId = useId();
  const modified = command.id in overrides;

  const candidate = toBinding(strokes);
  const conflicts: Conflict[] = useMemo(
    () =>
      candidate
        ? findConflicts(
            COMMANDS,
            (id) => resolveKeybinding(id, overrides),
            command.id,
            candidate,
            apple,
          )
        : [],
    [apple, candidate, command.id, overrides],
  );
  const unchanged = keybindingsEqual(candidate, current, apple);
  const canSwap =
    conflicts.length === 1 &&
    conflicts[0].kind === "same" &&
    !conflicts[0].command.fixed;
  const blockedByFixed = conflicts.some((conflict) => conflict.command.fixed);

  useEffect(() => {
    ref.current?.focus();
  }, []);

  const finish = (message: string) => {
    toast.success(message, { id: "keybinding" });
    onDone();
  };

  const save = () => {
    if (!candidate || conflicts.length > 0) return;
    setBinding(command.id, candidate);
    finish(`${command.label}: ${formatKeybinding(candidate, apple)}`);
  };

  const replace = () => {
    if (!candidate || blockedByFixed) return;
    setBindings({
      [command.id]: candidate,
      ...Object.fromEntries(
        conflicts.map((conflict) => [conflict.command.id, null]),
      ),
    });
    finish(
      `${command.label}: ${formatKeybinding(candidate, apple)}. Removed from ${conflicts
        .map((conflict) => conflict.command.label)
        .join(", ")}.`,
    );
  };

  const swap = () => {
    if (!candidate || !canSwap) return;
    const other = conflicts[0].command;
    setBindings({ [command.id]: candidate, [other.id]: current });
    finish(
      current
        ? `Swapped: ${other.label} is now ${formatKeybinding(current, apple)}.`
        : `${command.label}: ${formatKeybinding(candidate, apple)}. ${other.label} has no key now.`,
    );
  };

  useKeyRecorder(ref, (event) => {
    if (event.key === "Escape") return onDone();
    if (event.key === "Enter") {
      if (unchanged) return onDone();
      return save();
    }
    if (event.key === "Backspace" || event.key === "Delete") {
      return setStrokes([]);
    }
    const stroke = strokeFromEvent(event, apple);
    if (!stroke) return;
    setStrokes((previous) =>
      command.singleStroke || previous.length !== 1
        ? [stroke]
        : [previous[0], stroke],
    );
  });

  return (
    <div className="bg-background/60 flex flex-col gap-3 px-4 py-3">
      <div
        ref={ref}
        tabIndex={0}
        role="textbox"
        aria-readonly
        aria-label={`New key for ${command.label}`}
        aria-describedby={hintId}
        data-key-recorder=""
        className="border-ring bg-card focus-visible:outline-ring flex min-h-11 items-center justify-between gap-3 rounded-md border px-3 py-2 outline-none focus-visible:outline-2 focus-visible:outline-offset-1"
      >
        <span aria-live="polite" className="flex min-w-0 items-center gap-2">
          {candidate ? (
            <>
              <KeybindingKbd
                binding={candidate}
                className="pointer-coarse:inline-flex"
              />
              <span className="sr-only">
                {describeKeybinding(candidate, apple)}
              </span>
              {strokes.length === 1 && !command.singleStroke && (
                <span className="text-faint-foreground text-xs">
                  Press another key for a chord
                </span>
              )}
            </>
          ) : (
            <span className="text-muted-foreground text-[13px]">
              Press the new keys…
            </span>
          )}
        </span>
        <span
          id={hintId}
          className="text-faint-foreground hidden shrink-0 text-xs sm:inline"
        >
          ↵ save · Esc cancel · ⌫ clear
        </span>
      </div>

      {conflicts.length > 0 && candidate && (
        <div role="alert" className="flex flex-col gap-1 text-xs">
          {conflicts.map((conflict) => (
            <p key={conflict.command.id} className="text-muted-foreground">
              <span className="text-foreground">
                {formatKeybinding(conflict.binding, apple)}
              </span>{" "}
              {conflict.kind === "same"
                ? "is already"
                : "overlaps with the key for"}{" "}
              <span className="text-foreground">{conflict.command.label}</span>{" "}
              ({conflict.command.category}
              {conflict.kind === "prefix" && ", starts the same way"}).
              {conflict.command.fixed &&
                " That key belongs to the code editor."}
            </p>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1.5">
        {conflicts.length === 0 ? (
          <Button
            size="sm"
            disabled={!candidate || unchanged}
            onClick={save}
            className="pointer-coarse:h-10"
          >
            Save
          </Button>
        ) : (
          <>
            {canSwap && (
              <Button size="sm" onClick={swap} className="pointer-coarse:h-10">
                Swap keys
              </Button>
            )}
            <Button
              size="sm"
              variant={canSwap ? "outline" : "default"}
              disabled={blockedByFixed}
              onClick={replace}
              className="pointer-coarse:h-10"
            >
              Replace
            </Button>
          </>
        )}
        <Button
          size="sm"
          variant="ghost"
          onClick={onDone}
          className="pointer-coarse:h-10"
        >
          Cancel
        </Button>
        <span className="flex-1" />
        {current && (
          <Button
            size="sm"
            variant="ghost"
            className="text-muted-foreground pointer-coarse:h-10"
            onClick={() => {
              setBinding(command.id, null);
              finish(`${command.label} has no key now.`);
            }}
          >
            Remove key
          </Button>
        )}
        {modified && (
          <Button
            size="sm"
            variant="ghost"
            className="text-muted-foreground pointer-coarse:h-10"
            onClick={() => {
              reset(command.id);
              finish(`${command.label} is back to its default.`);
            }}
          >
            Reset to default
          </Button>
        )}
      </div>
    </div>
  );
};

/* ────────────────────────────────── Row ────────────────────────────────── */

const ShortcutRow = ({
  command,
  binding,
  modified,
  conflicted,
  recording,
  onRecord,
  onStop,
  overrides,
}: {
  command: ShortcutCommand;
  binding: Keybinding | null;
  modified: boolean;
  conflicted: boolean;
  recording: boolean;
  onRecord: () => void;
  onStop: () => void;
  overrides: KeybindingOverrides;
}) => {
  const apple = useModifierKey() === "⌘";
  const reset = useKeybindingStore((state) => state.reset);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const wasRecording = useRef(recording);

  // Back on the row after recording, so keyboard users don't lose their place.
  useEffect(() => {
    if (wasRecording.current && !recording) buttonRef.current?.focus();
    wasRecording.current = recording;
  }, [recording]);

  const label = (
    <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-left">
      <span className="flex min-w-0 items-center gap-2">
        <span className="truncate text-[13px]">{command.label}</span>
        {modified && (
          <span className="text-muted-foreground bg-muted shrink-0 rounded-xs px-1.5 py-0.5 font-mono text-[10px] tracking-[0.06em] uppercase">
            Modified
          </span>
        )}
      </span>
      {(command.note || conflicted) && (
        <span className="text-faint-foreground truncate text-xs">
          {conflicted ? (
            <span className="text-warning">Same key as another command</span>
          ) : (
            command.note
          )}
        </span>
      )}
    </span>
  );

  const keys = binding ? (
    <KeybindingKbd binding={binding} className="pointer-coarse:inline-flex" />
  ) : (
    <span className="text-faint-foreground text-xs">No key</span>
  );

  if (command.fixed) {
    return (
      <div className="flex min-h-11 items-center gap-4 px-4 py-1.5">
        {label}
        <span
          className="text-faint-foreground flex shrink-0 items-center gap-2"
          title="Set by the code editor"
        >
          <LockIcon
            role="img"
            aria-label="Fixed"
            className="size-3 stroke-[1.5]"
          />
          {keys}
        </span>
      </div>
    );
  }

  return (
    <div>
      <div className="group/row hover:bg-muted/40 flex min-h-11 items-center transition-colors duration-(--duration-fast) pointer-coarse:min-h-12">
        <button
          ref={buttonRef}
          type="button"
          onClick={recording ? onStop : onRecord}
          aria-expanded={recording}
          aria-label={`${command.label}: ${binding ? describeKeybinding(binding, apple) : "no key"}. ${recording ? "Cancel recording" : "Change key"}`}
          className="focus-visible:outline-ring flex min-h-11 min-w-0 flex-1 items-center gap-4 self-stretch py-1.5 pr-2 pl-4 focus-visible:outline-2 focus-visible:-outline-offset-2"
        >
          {label}
          <span className="flex shrink-0 items-center gap-2">
            <span className="text-muted-foreground hidden text-xs opacity-0 transition-opacity duration-(--duration-fast) group-hover/row:opacity-100 pointer-fine:inline">
              {recording ? "" : "Change"}
            </span>
            {keys}
          </span>
        </button>
        <span className="flex w-10 shrink-0 justify-center pr-2">
          {modified && !recording && (
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={`Reset ${command.label} to default`}
              title="Reset to default"
              onClick={() => {
                reset(command.id);
                toast.success(`${command.label} is back to its default.`, {
                  id: "keybinding",
                });
              }}
              className="text-muted-foreground pointer-coarse:size-10"
            >
              <RotateCcwIcon className="stroke-[1.5]" />
            </Button>
          )}
        </span>
      </div>
      {recording && (
        <Recorder
          command={command}
          current={binding}
          overrides={overrides}
          onDone={onStop}
        />
      )}
    </div>
  );
};

/* ──────────────────────────────── Search ──────────────────────────────── */

const SearchBar = ({
  query,
  setQuery,
  keyFilter,
  setKeyFilter,
}: {
  query: string;
  setQuery: (value: string) => void;
  keyFilter: Keybinding | null;
  setKeyFilter: (value: Keybinding | null) => void;
}) => {
  const apple = useModifierKey() === "⌘";
  const [byKeys, setByKeys] = useState(false);
  const recorderRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const strokes = useRef<KeyStroke[]>([]);

  useKeyRecorder(recorderRef, (event) => {
    if (event.key === "Escape") {
      setByKeys(false);
      setKeyFilter(null);
      strokes.current = [];
      requestAnimationFrame(() => inputRef.current?.focus());
      return;
    }
    if (event.key === "Backspace" || event.key === "Delete") {
      strokes.current = [];
      return setKeyFilter(null);
    }
    const stroke = strokeFromEvent(event, apple);
    if (!stroke) return;
    strokes.current =
      strokes.current.length === 1 ? [strokes.current[0], stroke] : [stroke];
    setKeyFilter(toBinding(strokes.current));
  });

  useEffect(() => {
    if (byKeys) recorderRef.current?.focus();
  }, [byKeys]);

  return (
    <div className="flex items-center gap-1.5">
      <div className="relative min-w-0 flex-1">
        <SearchIcon
          aria-hidden
          className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 stroke-[1.5]"
        />
        {byKeys ? (
          <div
            ref={recorderRef}
            tabIndex={0}
            role="textbox"
            aria-readonly
            aria-live="polite"
            aria-label="Search by keys: press a shortcut"
            data-key-recorder=""
            className="border-ring bg-muted/40 focus-visible:outline-ring flex h-8 items-center gap-2 rounded-sm border pr-2 pl-8 text-[13px] outline-none focus-visible:outline-2 focus-visible:outline-offset-1 pointer-coarse:h-10"
          >
            {keyFilter ? (
              <KeybindingKbd
                binding={keyFilter}
                className="pointer-coarse:inline-flex"
              />
            ) : (
              <span className="text-muted-foreground">Press a shortcut…</span>
            )}
          </div>
        ) : (
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event: ReactKeyboardEvent) => {
              if (event.key === "Escape" && query) {
                event.stopPropagation();
                setQuery("");
              }
            }}
            placeholder="Search by command or key (⌘K, ctrl+b)"
            aria-label="Search shortcuts by command or key"
            className="bg-muted/40 border-input placeholder:text-muted-foreground focus-visible:border-ring focus-visible:bg-background h-8 w-full rounded-sm border pr-2 pl-8 text-[13px] outline-none pointer-coarse:h-10 [&::-webkit-search-cancel-button]:hidden"
          />
        )}
      </div>
      <Button
        variant={byKeys ? "secondary" : "ghost"}
        size="icon-sm"
        aria-pressed={byKeys}
        aria-label={
          byKeys ? "Stop searching by keys" : "Search by pressing keys"
        }
        title={byKeys ? "Stop searching by keys" : "Search by pressing keys"}
        onClick={() => {
          setByKeys((value) => !value);
          setKeyFilter(null);
          strokes.current = [];
        }}
        className="text-muted-foreground pointer-coarse:size-10"
      >
        {byKeys ? (
          <XIcon className="stroke-[1.5]" />
        ) : (
          <KeyboardIcon className="stroke-[1.5]" />
        )}
      </Button>
    </div>
  );
};

/* ──────────────────────────────── Section ──────────────────────────────── */

/** Every keyboard shortcut, editable like VS Code's Keyboard Shortcuts. */
export const ShortcutsSection = () => {
  const apple = useModifierKey() === "⌘";
  const overrides = useKeybindingStore((state) => state.overrides);
  const resetAll = useKeybindingStore((state) => state.resetAll);
  const [query, setQuery] = useState("");
  const [keyFilter, setKeyFilter] = useState<Keybinding | null>(null);
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const search = useDeferredValue(query.trim().toLowerCase());
  const modifiedCount = Object.keys(overrides).length;

  const bindingOf = (id: string) => resolveKeybinding(id, overrides);

  const conflicted = useMemo(() => {
    // Two bindings can only clash when their first keys match, so compare
    // within buckets of that key instead of every pair.
    const buckets = new Map<string, ShortcutCommand[]>();
    for (const command of COMMANDS) {
      const binding = resolveKeybinding(command.id, overrides);
      if (!binding) continue;
      const bucket = buckets.get(binding.key);
      if (bucket) bucket.push(command);
      else buckets.set(binding.key, [command]);
    }
    const ids = new Set<string>();
    for (const bucket of buckets.values()) {
      if (bucket.length < 2) continue;
      for (const command of bucket) {
        const found = findConflicts(
          bucket,
          (id) => resolveKeybinding(id, overrides),
          command.id,
          resolveKeybinding(command.id, overrides)!,
          apple,
        );
        if (found.some((conflict) => conflict.kind === "same")) {
          ids.add(command.id);
        }
      }
    }
    return ids;
  }, [apple, overrides]);

  const groups = useMemo(() => {
    const keyQuery = normalizeKeyQuery(search);
    const matches = (command: ShortcutCommand) => {
      const binding = resolveKeybinding(command.id, overrides);
      if (keyFilter) {
        if (!binding) return false;
        return (
          keybindingsEqual(binding, keyFilter, apple) ||
          (!keyFilter.then &&
            keybindingsEqual({ ...binding, then: undefined }, keyFilter, apple))
        );
      }
      if (!search) return true;
      return (
        includes(search, command.label) ||
        includes(search, command.category) ||
        includes(search, command.id) ||
        Boolean(command.keywords?.some((word) => includes(search, word))) ||
        (Boolean(binding) &&
          Boolean(keyQuery) &&
          keybindingSearchText(binding!, apple).includes(keyQuery))
      );
    };
    return COMMAND_CATEGORIES.map((category) => ({
      category,
      commands: COMMANDS.filter(
        (command) => command.category === category && matches(command),
      ),
    })).filter((group) => group.commands.length > 0);
  }, [apple, keyFilter, overrides, search]);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <SearchBar
          query={query}
          setQuery={setQuery}
          keyFilter={keyFilter}
          setKeyFilter={setKeyFilter}
        />
        <div className="flex min-h-8 items-center justify-between gap-2 px-1">
          <p className="text-faint-foreground text-xs">
            Click a shortcut to change it. Saved in this browser.
          </p>
          <div className="flex items-center gap-2">
            {modifiedCount > 0 && (
              <span className="text-muted-foreground text-xs tabular-nums">
                {modifiedCount} modified
              </span>
            )}
            <Button
              variant="outline"
              size="sm"
              disabled={modifiedCount === 0}
              onClick={() => setConfirmReset(true)}
              className="pointer-coarse:h-10"
            >
              Reset all
            </Button>
          </div>
        </div>
      </div>

      {groups.length === 0 ? (
        <p className="text-muted-foreground py-6 text-center text-[13px]">
          {keyFilter
            ? `No command uses ${formatKeybinding(keyFilter, apple)}.`
            : `No shortcut matches “${query}”.`}
        </p>
      ) : (
        groups.map(({ category, commands }) => (
          <SettingsGroup key={category} title={category}>
            {commands.map((command) => (
              <ShortcutRow
                key={command.id}
                command={command}
                binding={bindingOf(command.id)}
                modified={command.id in overrides}
                conflicted={conflicted.has(command.id)}
                recording={recordingId === command.id}
                onRecord={() => setRecordingId(command.id)}
                onStop={() => setRecordingId(null)}
                overrides={overrides}
              />
            ))}
          </SettingsGroup>
        ))
      )}

      <AlertDialog open={confirmReset} onOpenChange={setConfirmReset}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reset all shortcuts?</AlertDialogTitle>
            <AlertDialogDescription>
              {modifiedCount === 1
                ? "The one changed shortcut goes back to its default."
                : `All ${modifiedCount} changed shortcuts go back to their defaults.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                resetAll();
                setRecordingId(null);
                toast.success("Shortcuts reset to their defaults", {
                  id: "keybinding",
                });
              }}
            >
              Reset all
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};
