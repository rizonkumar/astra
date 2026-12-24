"use client";

import { toggleComment } from "@codemirror/commands";
import { openSearchPanel } from "@codemirror/search";
import type { EditorView } from "@codemirror/view";
import { useConvex } from "convex/react";
import { useRef, useState, type ReactNode, type RefObject } from "react";
import { toast } from "sonner";
import { useShallow } from "zustand/react/shallow";

import {
  ContextMenu,
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  isCursorLineMarked,
  toggleBookmark,
} from "@/features/bookmarks/extensions/bookmarks";
import {
  canNavigateCode,
  canRefactorCode,
  findReferences,
  goToDefinition,
  peekDefinition,
  peekReferences,
} from "@/features/intellisense/lib/navigation";
import {
  organizeImports,
  showQuickFixes,
  startRename,
} from "@/features/intellisense/lib/refactor";
import { useShortcutText } from "@/features/workbench/components/keybinding-kbd";
import { useWorkbenchStore } from "@/features/workbench/store/use-workbench-store";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useModifierKey } from "@/hooks/use-modifier-key";

import { formatDocument } from "../lib/format-document";
import { MINIMAP_CHOICES } from "../lib/minimap-options";
import {
  useAiFeatures,
  useEditorPreferences,
  type EditorPreferences,
} from "../store/use-editor-preferences";

type Target = "editor" | "minimap";

const selectedText = (view: EditorView) => {
  const { state } = view;
  return state.selection.ranges
    .filter((range) => !range.empty)
    .map((range) => state.sliceDoc(range.from, range.to))
    .join(state.lineBreak);
};

const copy = async (view: EditorView, cut: boolean) => {
  const text = selectedText(view);
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    toast.error("Couldn't reach the clipboard");
    return;
  }
  if (cut) {
    view.dispatch(view.state.replaceSelection(""), {
      userEvent: "delete.cut",
      scrollIntoView: true,
    });
  }
};

const paste = async (view: EditorView, modifier: string) => {
  try {
    const text = await navigator.clipboard.readText();
    view.dispatch(view.state.replaceSelection(text), {
      userEvent: "input.paste",
      scrollIntoView: true,
    });
  } catch {
    toast.message(
      `The browser blocked pasting from the menu. Press ${modifier}V instead.`,
    );
  }
};

/**
 * The menu acts on the place that was clicked: the cursor goes there, unless
 * the click is on the selection. (The menu keeps the browser from doing this.)
 */
const moveCursorToClick = (
  view: EditorView,
  { target, button, clientX: x, clientY: y }: MouseEvent,
) => {
  // The menu key opens the menu at the cursor, which is already in place.
  if (button !== 2) return;
  if (!(target as Element).closest(".cm-content, .cm-gutters")) return;
  if ((target as Element).closest(".cm-peek")) return;
  const position = view.posAtCoords({ x, y }, false);
  const { ranges } = view.state.selection;
  if (ranges.some(({ from, to }) => from <= position && position <= to)) return;
  view.dispatch({
    selection: { anchor: position },
    userEvent: "select.pointer",
  });
};

/** The minimap's own options: the right-click menu on the strip. */
const MinimapItems = () => {
  const prefs = useEditorPreferences(
    useShallow(({ minimapSlider, minimapRender, minimapSize }) => ({
      minimapSlider,
      minimapRender,
      minimapSize,
    })),
  );
  const { setPreference } = useEditorPreferences.getState();

  return (
    <>
      <ContextMenuItem onSelect={() => setPreference("minimap", false)}>
        Hide minimap
      </ContextMenuItem>
      {MINIMAP_CHOICES.map(({ key, label, options }) => (
        <div key={key}>
          <ContextMenuSeparator />
          <ContextMenuLabel className="text-muted-foreground text-xs font-normal">
            {label}
          </ContextMenuLabel>
          <ContextMenuRadioGroup
            value={prefs[key]}
            onValueChange={(value) =>
              setPreference(key, value as EditorPreferences[typeof key])
            }
          >
            {options.map((option) => (
              <ContextMenuRadioItem key={option.value} value={option.value}>
                {option.label}
              </ContextMenuRadioItem>
            ))}
          </ContextMenuRadioGroup>
        </div>
      ))}
    </>
  );
};

const EditorItems = ({
  view,
  hasSelection,
  afterClose,
  onWriteTests,
}: {
  view: EditorView;
  hasSelection: boolean;
  /** Runs once the menu is gone and the editor has the focus again. */
  afterClose: (run: () => void) => void;
  onWriteTests?: () => void;
}) => {
  const { readOnly } = view.state;
  const aiFeatures = useAiFeatures();
  const modifier = useModifierKey();
  const key = (letter: string) =>
    modifier === "⌘" ? `⌘${letter}` : `Ctrl+${letter}`;
  const minimap = useEditorPreferences((state) => state.minimap);
  const minimapShortcut = useShortcutText("editor.toggleMinimap");
  const convex = useConvex();
  const definitionShortcut = useShortcutText("editor.goToDefinition");
  const referencesShortcut = useShortcutText("editor.findReferences");
  const peekDefinitionShortcut = useShortcutText("editor.peekDefinition");
  const peekReferencesShortcut = useShortcutText("editor.peekReferences");
  const renameShortcut = useShortcutText("editor.renameSymbol");
  const fixShortcut = useShortcutText("editor.quickFix");
  const bookmarkShortcut = useShortcutText("editor.toggleBookmark");
  const formatShortcut = useShortcutText("editor.format");
  const paletteShortcut = useShortcutText("workbench.commandPalette");

  return (
    <>
      <ContextMenuItem
        disabled={!hasSelection || readOnly}
        onSelect={() => void copy(view, true)}
      >
        Cut
        <ContextMenuShortcut>{key("X")}</ContextMenuShortcut>
      </ContextMenuItem>
      <ContextMenuItem
        disabled={!hasSelection}
        onSelect={() => void copy(view, false)}
      >
        Copy
        <ContextMenuShortcut>{key("C")}</ContextMenuShortcut>
      </ContextMenuItem>
      <ContextMenuItem
        disabled={readOnly}
        onSelect={() => void paste(view, modifier === "⌘" ? "⌘" : "Ctrl+")}
      >
        Paste
        <ContextMenuShortcut>{key("V")}</ContextMenuShortcut>
      </ContextMenuItem>
      {canNavigateCode() && (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem onSelect={() => void goToDefinition()}>
            Go to definition
            {definitionShortcut && (
              <ContextMenuShortcut>{definitionShortcut}</ContextMenuShortcut>
            )}
          </ContextMenuItem>
          <ContextMenuItem
            onSelect={() => afterClose(() => void peekDefinition())}
          >
            Peek definition
            {peekDefinitionShortcut && (
              <ContextMenuShortcut>
                {peekDefinitionShortcut}
              </ContextMenuShortcut>
            )}
          </ContextMenuItem>
          <ContextMenuItem
            onSelect={() => afterClose(() => void peekReferences())}
          >
            Peek references
            {peekReferencesShortcut && (
              <ContextMenuShortcut>
                {peekReferencesShortcut}
              </ContextMenuShortcut>
            )}
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => void findReferences()}>
            Find references
            {referencesShortcut && (
              <ContextMenuShortcut>{referencesShortcut}</ContextMenuShortcut>
            )}
          </ContextMenuItem>
          {!readOnly && canRefactorCode() && (
            <>
              <ContextMenuSeparator />
              <ContextMenuItem onSelect={() => void startRename()}>
                Rename symbol…
                {renameShortcut && (
                  <ContextMenuShortcut>{renameShortcut}</ContextMenuShortcut>
                )}
              </ContextMenuItem>
              <ContextMenuItem onSelect={() => void showQuickFixes()}>
                Quick fix…
                {fixShortcut && (
                  <ContextMenuShortcut>{fixShortcut}</ContextMenuShortcut>
                )}
              </ContextMenuItem>
              <ContextMenuItem onSelect={() => void organizeImports()}>
                Tidy imports
              </ContextMenuItem>
            </>
          )}
        </>
      )}
      <ContextMenuSeparator />
      <ContextMenuItem
        onSelect={() =>
          view.dispatch({
            selection: { anchor: 0, head: view.state.doc.length },
          })
        }
      >
        Select all
        <ContextMenuShortcut>{key("A")}</ContextMenuShortcut>
      </ContextMenuItem>
      <ContextMenuItem onSelect={() => openSearchPanel(view)}>
        Find
        <ContextMenuShortcut>{key("F")}</ContextMenuShortcut>
      </ContextMenuItem>
      <ContextMenuItem onSelect={() => toggleBookmark(view)}>
        {isCursorLineMarked(view) ? "Remove bookmark" : "Add bookmark"}
        {bookmarkShortcut && (
          <ContextMenuShortcut>{bookmarkShortcut}</ContextMenuShortcut>
        )}
      </ContextMenuItem>
      {!readOnly && (
        <>
          <ContextMenuItem onSelect={() => toggleComment(view)}>
            Toggle line comment
            <ContextMenuShortcut>{key("/")}</ContextMenuShortcut>
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => void formatDocument(convex)}>
            Format document
            {formatShortcut && (
              <ContextMenuShortcut>{formatShortcut}</ContextMenuShortcut>
            )}
          </ContextMenuItem>
        </>
      )}
      {onWriteTests && aiFeatures && !readOnly && (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem onSelect={onWriteTests}>
            Write tests for this file
          </ContextMenuItem>
        </>
      )}
      <ContextMenuSeparator />
      <ContextMenuItem
        onSelect={() =>
          useWorkbenchStore.getState().openOverlay("commandPalette")
        }
      >
        Command palette
        {paletteShortcut && (
          <ContextMenuShortcut>{paletteShortcut}</ContextMenuShortcut>
        )}
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuCheckboxItem
        checked={minimap}
        onCheckedChange={() =>
          useEditorPreferences.getState().togglePreference("minimap")
        }
      >
        Minimap
        {minimapShortcut && (
          <ContextMenuShortcut>{minimapShortcut}</ContextMenuShortcut>
        )}
      </ContextMenuCheckboxItem>
    </>
  );
};

interface EditorContextMenuProps {
  viewRef: RefObject<EditorView | null>;
  /** Absent for files that can't have tests written. */
  onWriteTests?: () => void;
  children: ReactNode;
}

/**
 * The editor's right-click menu. Right-clicking the minimap opens the
 * minimap's options instead. Touch keeps the browser's own long-press
 * behaviour, which CodeMirror's selection handles rely on.
 */
export const EditorContextMenu = ({
  viewRef,
  onWriteTests,
  children,
}: EditorContextMenuProps) => {
  // Read when the menu opens: the view and its selection at that moment.
  const [menu, setMenu] = useState<{
    target: Target;
    view: EditorView | null;
    hasSelection: boolean;
  }>({ target: "editor", view: null, hasSelection: false });
  /** The agent's composer takes the focus then, not the editor. */
  const toAgent = useRef(false);
  const afterClose = useRef<(() => void) | null>(null);
  const coarse = useMediaQuery("(pointer: coarse)");

  let items: ReactNode = null;
  if (menu.target === "minimap") {
    items = <MinimapItems />;
  } else if (menu.view) {
    items = (
      <EditorItems
        view={menu.view}
        hasSelection={menu.hasSelection}
        afterClose={(run) => {
          afterClose.current = run;
        }}
        onWriteTests={
          onWriteTests &&
          (() => {
            toAgent.current = true;
            onWriteTests();
          })
        }
      />
    );
  }
  return (
    <ContextMenu>
      <ContextMenuTrigger
        asChild
        disabled={coarse}
        onContextMenuCapture={(event) => {
          const onMinimap = (event.target as Element).closest?.(
            ".cm-minimap-gutter",
          );
          const view = viewRef.current;
          if (view && !onMinimap) moveCursorToClick(view, event.nativeEvent);
          setMenu({
            target: onMinimap ? "minimap" : "editor",
            view,
            hasSelection:
              !!view &&
              view.state.selection.ranges.some((range) => !range.empty),
          });
        }}
      >
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent
        className="w-56"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (!toAgent.current) viewRef.current?.focus();
          toAgent.current = false;
          afterClose.current?.();
          afterClose.current = null;
        }}
      >
        {items}
      </ContextMenuContent>
    </ContextMenu>
  );
};
