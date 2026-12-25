"use client";

import { MoreHorizontalIcon } from "lucide-react";
import { useConvex } from "convex/react";
import { useRef } from "react";
import { useShallow } from "zustand/react/shallow";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useEditorBranch } from "@/features/branches/store/use-editor-branch";
import { useProjectAccess } from "@/features/members/hooks/use-project-access";
import { useFile } from "@/features/projects/hooks/use-files";
import {
  askForTests,
  canWriteTestsFor,
} from "@/features/test-runner/lib/write-tests";
import { useShortcutText } from "@/features/workbench/components/keybinding-kbd";
import {
  goToPlace,
  isDesktopViewport,
} from "@/features/workbench/lib/workspace";
import { useWorkbenchStore } from "@/features/workbench/store/use-workbench-store";

import type { Id } from "../../../../convex/_generated/dataModel";
import {
  useAiFeatures,
  useEditorPreferences,
} from "../store/use-editor-preferences";
import { canStepPlace } from "../store/use-place-history";

/** Back and forward through the places the cursor has been. */
const PlaceItems = ({
  projectId,
  onGo,
}: {
  projectId: Id<"projects">;
  onGo: () => void;
}) => {
  const backShortcut = useShortcutText("editor.goBack");
  const forwardShortcut = useShortcutText("editor.goForward");
  return (
    [
      { direction: -1, label: "Go back", shortcut: backShortcut },
      { direction: 1, label: "Go forward", shortcut: forwardShortcut },
    ] as const
  ).map(({ direction, label, shortcut }) => (
    <DropdownMenuItem
      key={direction}
      disabled={!canStepPlace(projectId, direction)}
      onSelect={() => {
        onGo();
        goToPlace(projectId, isDesktopViewport(), direction);
      }}
    >
      {label}
      {shortcut && <DropdownMenuShortcut>{shortcut}</DropdownMenuShortcut>}
    </DropdownMenuItem>
  ));
};

interface EditorMoreMenuProps {
  projectId: Id<"projects">;
  /** The file on screen, if any. */
  fileId: Id<"files"> | null;
  onCloseAll: () => void;
}

/** The editor's "…" menu: view toggles and tab housekeeping. */
export const EditorMoreMenu = ({
  projectId,
  fileId,
  onCloseAll,
}: EditorMoreMenuProps) => {
  const convex = useConvex();
  const { canEdit } = useProjectAccess(projectId);
  const aiFeatures = useAiFeatures();
  const onMain = useEditorBranch(projectId) === null;
  const file = useFile(onMain ? fileId : null);
  const canWriteTests =
    aiFeatures && canEdit && !!file && canWriteTestsFor(file.name);
  /** The composer or the editor takes the focus then, not this button. */
  const movesFocus = useRef(false);
  const prefs = useEditorPreferences(
    useShallow(
      ({ minimap, wordWrap, lineNumbers, stickyScroll, blame, coverage }) => ({
        minimap,
        wordWrap,
        lineNumbers,
        stickyScroll,
        blame,
        coverage,
      }),
    ),
  );
  const { togglePreference } = useEditorPreferences.getState();
  const minimapShortcut = useShortcutText("editor.toggleMinimap");
  const bookmarksShortcut = useShortcutText("editor.showBookmarks");
  const wrapShortcut = useShortcutText("editor.toggleWordWrap");

  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label="More editor actions"
              className="text-muted-foreground hover:text-foreground data-[state=open]:bg-muted data-[state=open]:text-foreground size-7 rounded-sm [&_svg:not([class*='size-'])]:size-4"
            >
              <MoreHorizontalIcon className="stroke-[1.5]" />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>More actions</TooltipContent>
      </Tooltip>
      <DropdownMenuContent
        align="end"
        className="w-52"
        onCloseAutoFocus={(event) => {
          if (movesFocus.current) event.preventDefault();
          movesFocus.current = false;
        }}
      >
        <PlaceItems
          projectId={projectId}
          onGo={() => {
            movesFocus.current = true;
          }}
        />
        <DropdownMenuSeparator />
        {canWriteTests && (
          <>
            <DropdownMenuItem
              onSelect={() => {
                movesFocus.current = true;
                void askForTests(convex, projectId, file._id);
              }}
            >
              Write tests for this file
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuCheckboxItem
          checked={prefs.minimap}
          onCheckedChange={() => togglePreference("minimap")}
        >
          Minimap
          {minimapShortcut && (
            <DropdownMenuShortcut>{minimapShortcut}</DropdownMenuShortcut>
          )}
        </DropdownMenuCheckboxItem>
        <DropdownMenuCheckboxItem
          checked={prefs.wordWrap}
          onCheckedChange={() => togglePreference("wordWrap")}
        >
          Word wrap
          {wrapShortcut && (
            <DropdownMenuShortcut>{wrapShortcut}</DropdownMenuShortcut>
          )}
        </DropdownMenuCheckboxItem>
        <DropdownMenuCheckboxItem
          checked={prefs.lineNumbers}
          onCheckedChange={() => togglePreference("lineNumbers")}
        >
          Line numbers
        </DropdownMenuCheckboxItem>
        <DropdownMenuCheckboxItem
          checked={prefs.stickyScroll}
          onCheckedChange={() => togglePreference("stickyScroll")}
        >
          Sticky scroll
        </DropdownMenuCheckboxItem>
        <DropdownMenuCheckboxItem
          checked={prefs.blame}
          onCheckedChange={() => togglePreference("blame")}
        >
          Who changed each line
        </DropdownMenuCheckboxItem>
        <DropdownMenuCheckboxItem
          checked={prefs.coverage}
          onCheckedChange={() => togglePreference("coverage")}
        >
          Test coverage
        </DropdownMenuCheckboxItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() => useWorkbenchStore.getState().openOverlay("bookmarks")}
        >
          Bookmarks…
          {bookmarksShortcut && (
            <DropdownMenuShortcut>{bookmarksShortcut}</DropdownMenuShortcut>
          )}
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() =>
            useWorkbenchStore.getState().openOverlay("editorPreferences")
          }
        >
          Editor preferences…
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onCloseAll}>Close all</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
