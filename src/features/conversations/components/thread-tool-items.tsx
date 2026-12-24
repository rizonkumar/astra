"use client";

import { ListIcon, SearchIcon } from "lucide-react";
import { useRef } from "react";

import {
  DropdownMenuItem,
  DropdownMenuShortcut,
} from "@/components/ui/dropdown-menu";
import { CommandKbd } from "@/features/workbench/components/keybinding-kbd";

import { requestThreadTool, type ThreadTool } from "../lib/thread-tools";

/**
 * "Find in thread" and "Jump to a prompt" for a thread's menu. The tool opens
 * once the menu is gone, or the menu would take the focus back from it.
 */
export const useThreadToolItems = (tools: {
  find: boolean;
  prompts: boolean;
}) => {
  const picked = useRef<ThreadTool | null>(null);
  return {
    items: (
      <>
        {tools.find && (
          <DropdownMenuItem
            onSelect={() => {
              picked.current = "find";
            }}
          >
            <SearchIcon />
            Find in thread
            <DropdownMenuShortcut>
              <CommandKbd id="thread.find" />
            </DropdownMenuShortcut>
          </DropdownMenuItem>
        )}
        {tools.prompts && (
          <DropdownMenuItem
            onSelect={() => {
              picked.current = "prompts";
            }}
          >
            <ListIcon />
            Jump to a prompt…
          </DropdownMenuItem>
        )}
      </>
    ),
    onCloseAutoFocus: (event: Event) => {
      const tool = picked.current;
      if (!tool) return;
      picked.current = null;
      event.preventDefault();
      requestThreadTool(tool);
    },
  };
};
