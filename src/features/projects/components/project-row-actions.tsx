"use client";

import {
  BotIcon,
  CodeXmlIcon,
  CopyIcon,
  DownloadIcon,
  ImageIcon,
  ImageOffIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PinIcon,
  PinOffIcon,
  Trash2Icon,
  UsersIcon,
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
  /** Kept at the top of the reader's own list. */
  pinned: boolean;
  onTogglePin: () => void;
  /** Rename, People and Delete are the owner's; others can leave. */
  isOwner: boolean;
  onRename: () => void;
  onDuplicate: () => void;
  onPeople: () => void;
  onDownload: () => void;
  onDelete: () => void;
  /** Omitted when there is no picture, or for people who can't change things. */
  onRemovePicture?: () => void;
  /** Whether previews take a picture for the card. Unset until it is known. */
  picturesOff?: boolean;
  /** For the owner. */
  onPicturesOff: (off: boolean) => void;
  className?: string;
}

export const ProjectRowActions = ({
  projectName,
  onOpenEditor,
  onOpenAgent,
  pinned,
  onTogglePin,
  isOwner,
  onRename,
  onDuplicate,
  onPeople,
  onDownload,
  onDelete,
  onRemovePicture,
  picturesOff,
  onPicturesOff,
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
      <DropdownMenuItem onSelect={onTogglePin}>
        {pinned ? <PinOffIcon /> : <PinIcon />}
        {pinned ? "Unpin" : "Pin to top"}
      </DropdownMenuItem>
      {isOwner && (
        <DropdownMenuItem onSelect={onRename}>
          <PencilIcon />
          Rename…
        </DropdownMenuItem>
      )}
      <DropdownMenuItem onSelect={onDuplicate}>
        <CopyIcon />
        Duplicate
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={onPeople}>
        <UsersIcon />
        People…
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={onDownload}>
        <DownloadIcon />
        Download as zip
      </DropdownMenuItem>
      {(onRemovePicture || (isOwner && picturesOff !== undefined)) && (
        <DropdownMenuSeparator />
      )}
      {onRemovePicture && (
        <DropdownMenuItem onSelect={onRemovePicture}>
          <ImageOffIcon />
          Remove picture
        </DropdownMenuItem>
      )}
      {isOwner && picturesOff !== undefined && (
        <DropdownMenuItem onSelect={() => onPicturesOff(!picturesOff)}>
          <ImageIcon />
          {picturesOff ? "Turn pictures on" : "Turn pictures off"}
        </DropdownMenuItem>
      )}
      {isOwner && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={onDelete}>
            <Trash2Icon />
            Delete project…
          </DropdownMenuItem>
        </>
      )}
    </DropdownMenuContent>
  </DropdownMenu>
);
