"use client";

import { MoreHorizontalIcon } from "lucide-react";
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
import { useShortcutText } from "@/features/workbench/components/keybinding-kbd";
import { useWorkbenchStore } from "@/features/workbench/store/use-workbench-store";

import { useEditorPreferences } from "../store/use-editor-preferences";

interface EditorMoreMenuProps {
  onCloseAll: () => void;
}

/** The editor's "…" menu: view toggles and tab housekeeping. */
export const EditorMoreMenu = ({ onCloseAll }: EditorMoreMenuProps) => {
  const prefs = useEditorPreferences(
    useShallow(({ minimap, wordWrap, lineNumbers, blame }) => ({
      minimap,
      wordWrap,
      lineNumbers,
      blame,
    })),
  );
  const { togglePreference } = useEditorPreferences.getState();
  const minimapShortcut = useShortcutText("editor.toggleMinimap");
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
      <DropdownMenuContent align="end" className="w-52">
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
          checked={prefs.blame}
          onCheckedChange={() => togglePreference("blame")}
        >
          Who changed each line
        </DropdownMenuCheckboxItem>
        <DropdownMenuSeparator />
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
