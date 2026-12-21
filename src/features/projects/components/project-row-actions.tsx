"use client";

import {
  BotIcon,
  CodeXmlIcon,
  CopyIcon,
  MoreHorizontalIcon,
  PencilIcon,
  Trash2Icon,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

interface ProjectRowActionsProps {
  projectName: string;
  onOpenEditor: () => void;
  /** Omitted while AI features are off (no Agent layout). */
  onOpenAgent?: () => void;
  onRename: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  className?: string;
}

export const ProjectRowActions = ({
  projectName,
  onOpenEditor,
  onOpenAgent,
  onRename,
  onDuplicate,
  onDelete,
  className,
}: ProjectRowActionsProps) => (
  <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Actions for ${projectName}`}
        title="More actions"
        className={cn("text-muted-foreground hover:text-foreground", className)}
      >
        <MoreHorizontalIcon />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="w-48">
      <DropdownMenuItem onSelect={onOpenEditor}>
        <CodeXmlIcon />
        Open in Editor
      </DropdownMenuItem>
      {onOpenAgent && (
        <DropdownMenuItem onSelect={onOpenAgent}>
          <BotIcon />
          Open in Agent
        </DropdownMenuItem>
      )}
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={onRename}>
        <PencilIcon />
        Rename
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={onDuplicate}>
        <CopyIcon />
        Duplicate
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem variant="destructive" onSelect={onDelete}>
        <Trash2Icon />
        Delete
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
);
