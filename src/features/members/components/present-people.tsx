"use client";

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

import type { Id } from "../../../../convex/_generated/dataModel";
import { usePresent } from "../hooks/use-presence";
import { openPeopleDialog } from "../store/use-people-dialog";
import { PersonAvatar } from "./person-avatar";

/** Faces shown before "+2". */
const MAX_FACES = 3;

/** Who else has the project open, in the top bar. Opens the list of people. */
export const PresentPeople = ({
  projectId,
  className,
}: {
  projectId: Id<"projects">;
  className?: string;
}) => {
  const present = usePresent(projectId);
  if (present.length === 0) return null;
  const more = present.length - MAX_FACES;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={`Here now: ${present.map(({ name }) => name).join(", ")}`}
          onClick={() => openPeopleDialog(projectId)}
          className={cn(
            "focus-visible:outline-ring flex h-7 shrink-0 items-center rounded-full px-1 focus-visible:outline-2 pointer-coarse:h-10",
            className,
          )}
        >
          {present.slice(0, MAX_FACES).map(({ userId, name, imageUrl }) => (
            <PersonAvatar
              key={userId}
              name={name}
              imageUrl={imageUrl}
              className="ring-sidebar size-5.5 ring-2 not-first:-ml-1.5 [&_[data-slot=avatar-fallback]]:text-[9px]"
            />
          ))}
          {more > 0 && (
            <span className="text-muted-foreground ml-1 text-[11px] tabular-nums">
              +{more}
            </span>
          )}
        </button>
      </TooltipTrigger>
      <TooltipContent className="flex flex-col items-start gap-0.5">
        {present.map(({ userId, name, fileName }) => (
          <span key={userId}>
            {name}
            {fileName && <span className="opacity-70"> in {fileName}</span>}
          </span>
        ))}
      </TooltipContent>
    </Tooltip>
  );
};
