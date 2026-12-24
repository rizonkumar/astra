"use client";

import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  PinIcon,
  PinOffIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type RefObject,
} from "react";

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
import { isApplePlatform } from "@/features/keybindings/core";
import {
  useMarks,
  type Marks,
} from "@/features/projects/components/file-explorer/use-marks";
import { useLast } from "@/features/projects/components/file-explorer/use-last";
import { IconButton } from "@/features/projects/components/workspace/icon-button";

import type { Id } from "../../../../../convex/_generated/dataModel";
import { TRASH_DAYS } from "../../../../../convex/lib/trashLimits";
import type { GroupAction } from "../../hooks/use-thread-group-actions";
import { nextFocusIndex } from "../../lib/thread-focus";
import { groupActionsFor, type SelectedThread } from "../../lib/thread-group";
import { MENU_PARTS, type MenuKind } from "../thread-actions";
import { THREAD_LINK } from "./primitives";

type ThreadId = Id<"conversations">;
type State = Pick<SelectedThread, "pinned" | "archived">;

/** On the rows of threads the reader may manage; only those can be picked. */
const ROW = "data-thread-row";

export const rowAttributes = (thread: SelectedThread, canManage: boolean) =>
  canManage
    ? {
        [ROW]: thread._id,
        "data-title": thread.title,
        "data-pinned": thread.pinned,
        "data-archived": thread.archived,
      }
    : {};

const rowsIn = (region: HTMLElement | null) =>
  region ? [...region.querySelectorAll<HTMLElement>(`[${ROW}]`)] : [];

const idOf = (row: HTMLElement) => row.getAttribute(ROW) as ThreadId;

const threadOf = (row: HTMLElement): SelectedThread => ({
  _id: idOf(row),
  title: row.dataset.title ?? "",
  pinned: row.dataset.pinned === "true",
  archived: row.dataset.archived === "true",
});

/** The thread's row around a link that has focus, if it can be picked. */
const rowOf = (element: Element | null | undefined) =>
  element?.matches(`[${THREAD_LINK}]`)
    ? element.closest<HTMLElement>(`[${ROW}]`)
    : null;

interface ThreadSelection {
  marks: Marks<ThreadId>;
  /** While rows are selected together, only those show as selected. */
  isSelecting: boolean;
  pick: (event: MouseEvent, id: ThreadId, canManage: boolean) => boolean;
  startPicking: (id: ThreadId) => void;
  clear: () => void;
  drop: (id: ThreadId) => void;
  /** The rows selected along with `id`, top to bottom; null when it's alone. */
  groupOf: (id: ThreadId) => SelectedThread[] | null;
  /** A selected row says how its thread is, for what the bar offers. */
  report: (id: ThreadId, state: State) => void;
  run: (action: GroupAction, threads: readonly SelectedThread[]) => void;
}

const SelectionContext = createContext<ThreadSelection | null>(null);
export const ThreadSelectionProvider = SelectionContext.Provider;

export const useThreadSelection = () => {
  const selection = useContext(SelectionContext);
  if (!selection) throw new Error("Thread rows need a ThreadSelectionProvider");
  return selection;
};

/** Whether a thread's row is filled: selected, or the open one. */
export const useRowFill = (id: ThreadId, active: boolean) => {
  const { marks, isSelecting } = useThreadSelection();
  const isMarked = marks.ids.has(id);
  return { isMarked, isFilled: isSelecting ? isMarked : active };
};

/**
 * Selecting several threads in the sidebar, as in the file tree: only rows on
 * screen can be selected, and one that goes out of sight no longer is.
 */
export const useThreadSelectionState = ({
  regionRef,
  activeThreadId,
  onAction,
}: {
  regionRef: RefObject<HTMLElement | null>;
  activeThreadId: ThreadId | null;
  onAction: (action: GroupAction, ids: ThreadId[]) => void;
}) => {
  const getRowIds = useCallback(
    () => [...new Set(rowsIn(regionRef.current).map(idOf))],
    [regionRef],
  );
  const {
    marks,
    marksRef,
    clear,
    toggle,
    extendTo,
    markAll,
    startPicking,
    drop,
  } = useMarks<ThreadId>(getRowIds);
  const [states, setStates] = useState<ReadonlyMap<ThreadId, State>>(new Map());
  const [toDelete, setToDelete] = useState<readonly SelectedThread[] | null>(
    null,
  );

  const report = useCallback((id: ThreadId, state: State) => {
    setStates((current) => {
      const known = current.get(id);
      return known?.pinned === state.pinned && known.archived === state.archived
        ? current
        : new Map(current).set(id, state);
    });
  }, []);

  const getMarked = useCallback(() => {
    const { ids } = marksRef.current;
    const threads = new Map(
      rowsIn(regionRef.current)
        .map(threadOf)
        .filter(({ _id }) => ids.has(_id))
        .map((thread) => [thread._id, thread]),
    );
    return [...threads.values()];
  }, [marksRef, regionRef]);

  const groupOf = useCallback(
    (id: ThreadId) => {
      if (!marksRef.current.ids.has(id)) return null;
      const threads = getMarked();
      return threads.length > 1 ? threads : null;
    },
    [marksRef, getMarked],
  );

  const pick = useCallback(
    (event: MouseEvent, id: ThreadId, canManage: boolean) => {
      const apple = isApplePlatform();
      const withModifier = apple ? event.metaKey : event.ctrlKey;
      // Opens the context menu there; some browsers send a click as well.
      if (apple && event.ctrlKey) return true;
      if (!canManage) return marksRef.current.picking;
      if (event.shiftKey) extendTo(id, activeThreadId);
      else if (withModifier) toggle(id, activeThreadId);
      else if (marksRef.current.picking) toggle(id, null);
      else {
        clear();
        return false;
      }
      return true;
    },
    [marksRef, extendTo, toggle, clear, activeThreadId],
  );

  const run = useCallback(
    (action: GroupAction, threads: readonly SelectedThread[]) => {
      if (threads.length === 0) return;
      if (action === "delete") {
        setToDelete(threads);
        return;
      }
      clear();
      onAction(
        action,
        threads.map(({ _id }) => _id),
      );
    },
    [clear, onAction],
  );

  const isSelecting = marks.picking || marks.ids.size > 0;
  const selection = useMemo<ThreadSelection>(
    () => ({
      marks,
      isSelecting,
      pick,
      startPicking,
      clear,
      drop,
      groupOf,
      report,
      run,
    }),
    [marks, isSelecting, pick, startPicking, clear, drop, groupOf, report, run],
  );

  /** ↑/↓ and Home/End move between threads; the rest is as in the file tree. */
  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const region = event.currentTarget;
    const target = event.target as HTMLElement;
    if (target instanceof HTMLInputElement) return;
    // A row's menu or dialog is drawn elsewhere on the page but its keys still
    // bubble here through React; they are its own.
    if (!region.contains(target)) return;
    const { ids, picking } = marksRef.current;
    const mod = isApplePlatform() ? event.metaKey : event.ctrlKey;
    const row = rowOf(target);

    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      const links = [
        ...region.querySelectorAll<HTMLElement>(`[${THREAD_LINK}]`),
      ];
      if (links.length === 0) return;
      event.preventDefault();
      const current = links.indexOf(target);
      const link = links[nextFocusIndex(event.key, current, links.length)];
      const next = rowOf(link);
      if (event.shiftKey) {
        if (next) extendTo(idOf(next), row && idOf(row));
      } else if (!mod && !picking) clear();
      link?.focus();
      link?.scrollIntoView({ block: "nearest" });
      return;
    }
    if (event.key === "Escape") {
      if (ids.size === 0) return;
      clear();
    } else if (!row) return;
    else if (event.key === " ") toggle(idOf(row), null);
    else if (mod && !event.shiftKey && !event.altKey && event.key === "a") {
      markAll(idOf(row));
    } else if (
      (event.key === "Delete" || (event.key === "Backspace" && mod)) &&
      ids.has(idOf(row))
    ) {
      run("delete", getMarked());
    } else return;
    event.preventDefault();
  };

  const focusList = () =>
    (
      regionRef.current?.querySelector<HTMLElement>(
        `[${THREAD_LINK}][aria-current]`,
      ) ?? regionRef.current?.querySelector<HTMLElement>(`[${THREAD_LINK}]`)
    )?.focus();

  return {
    selection,
    handleKeyDown,
    /** Rows selected together: the bar with their actions shows. */
    showsBar: marks.picking || marks.ids.size > 1,
    bar: {
      count: marks.ids.size,
      actions: groupActionsFor(
        [...marks.ids].map(
          (id) => states.get(id) ?? { pinned: false, archived: false },
        ),
      ),
      onAction: (action: GroupAction) => {
        run(action, getMarked());
        // The bar goes away with its buttons.
        if (action !== "delete") focusList();
      },
      onClear: () => {
        clear();
        focusList();
      },
    },
    dialog: {
      threads: toDelete,
      onClose: () => setToDelete(null),
      onConfirm: (threads: readonly SelectedThread[]) => {
        clear();
        onAction(
          "delete",
          threads.map(({ _id }) => _id),
        );
      },
      onCloseAutoFocus: (event: Event) => {
        event.preventDefault();
        focusList();
      },
    },
  };
};

/** Keeps a row's selection true to what is on screen. */
export const useSelectableRow = (thread: SelectedThread) => {
  const { marks, drop, report } = useThreadSelection();
  const { _id, pinned, archived } = thread;
  const isMarked = marks.ids.has(_id);
  useEffect(() => () => drop(_id), [drop, _id]);
  useEffect(() => {
    if (isMarked) report(_id, { pinned, archived });
  }, [isMarked, report, _id, pinned, archived]);
};

const ACTION: Record<
  Exclude<GroupAction, "delete">,
  { label: string; icon: typeof PinIcon }
> = {
  pin: { label: "Pin to top", icon: PinIcon },
  unpin: { label: "Unpin", icon: PinOffIcon },
  archive: { label: "Archive", icon: ArchiveIcon },
  restore: { label: "Restore", icon: ArchiveRestoreIcon },
};

/** The menu of a row that is selected along with others. */
export const ThreadGroupMenuItems = ({
  kind,
  threads,
}: {
  kind: MenuKind;
  threads: readonly SelectedThread[];
}) => {
  const { run, clear } = useThreadSelection();
  const { Item, Separator } = MENU_PARTS[kind];
  const { pin, archive } = groupActionsFor(threads);
  return (
    <>
      {[pin, archive].map((action) => {
        if (!action || action === "delete") return null;
        const { label, icon: Icon } = ACTION[action];
        return (
          <Item key={action} onSelect={() => run(action, threads)}>
            <Icon />
            {label}
          </Item>
        );
      })}
      <Item onSelect={clear}>
        <XIcon />
        Clear selection
      </Item>
      <Separator />
      <Item variant="destructive" onSelect={() => run("delete", threads)}>
        <Trash2Icon />
        Delete {threads.length} threads…
      </Item>
    </>
  );
};

/** Takes the list heading's place while threads are selected together. */
export const ThreadSelectionBar = ({
  count,
  actions: { pin, archive },
  onAction,
  onClear,
}: ReturnType<typeof useThreadSelectionState>["bar"]) => {
  const size = "size-6 pointer-coarse:size-10 [&_svg]:size-3.5!";
  return (
    <div
      role="group"
      aria-label="Selected threads"
      className="flex min-w-0 flex-1 items-center"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        onClear();
      }}
    >
      <span className="text-foreground/85 min-w-0 flex-1 truncate text-xs tabular-nums">
        {count} selected
      </span>
      {[pin, archive].map((action) => {
        if (!action || action === "delete") return null;
        const { label, icon: Icon } = ACTION[action];
        return (
          <IconButton
            key={action}
            label={label}
            className={size}
            onClick={() => onAction(action)}
          >
            <Icon />
          </IconButton>
        );
      })}
      <IconButton
        label="Delete"
        className={size}
        onClick={() => onAction("delete")}
      >
        <Trash2Icon />
      </IconButton>
      <IconButton
        label="Clear selection"
        shortcut="Esc"
        className={size}
        onClick={onClear}
      >
        <XIcon />
      </IconButton>
    </div>
  );
};

/** Titles named in the confirmation; the rest are counted. */
const MAX_NAMED = 5;

/** One confirmation for all of them. */
export const DeleteThreadsDialog = ({
  threads,
  onClose,
  onConfirm,
  onCloseAutoFocus,
}: ReturnType<typeof useThreadSelectionState>["dialog"]) => {
  const shown = useLast(threads) ?? [];
  const more = shown.length - MAX_NAMED;
  return (
    <AlertDialog
      open={threads !== null}
      onOpenChange={(open) => !open && onClose()}
    >
      <AlertDialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>
            Delete {shown.length} thread{shown.length === 1 ? "" : "s"}?
          </AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="flex min-w-0 flex-col gap-2">
              <ul className="text-foreground text-[13px] leading-5">
                {shown.slice(0, MAX_NAMED).map(({ _id, title }) => (
                  <li key={_id} className="truncate" title={title}>
                    {title}
                  </li>
                ))}
                {more > 0 && (
                  <li className="text-muted-foreground">and {more} more</li>
                )}
              </ul>
              <p>
                Files the agent changed stay as they are. You can restore the
                threads from Recently deleted for {TRASH_DAYS} days.
              </p>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() => {
              if (threads) onConfirm(threads);
              onClose();
            }}
          >
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};
