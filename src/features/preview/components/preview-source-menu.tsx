"use client";

import { ChevronDownIcon, GitForkIcon } from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { OpenBranch } from "../store/use-preview-branch";

const MAIN = "main";
const shortName = (name: string) => name.replace(/^flint\//, "");

/** Whose app the preview runs: main's or a thread branch's. Nothing while there are no branches. */
export const PreviewSourceMenu = ({
  branch,
  branches,
  onShow,
}: {
  branch: Pick<OpenBranch, "_id" | "name"> | null;
  branches: Pick<OpenBranch, "_id" | "name">[];
  onShow: (branchId: Id<"branches"> | null) => void;
}) => {
  if (branches.length === 0) return null;
  const label = branch ? shortName(branch.name) : MAIN;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Preview of ${branch?.name ?? MAIN}. Switch branch`}
        title={branch?.name ?? MAIN}
        className="text-muted-foreground hover:text-foreground hover:bg-muted/60 data-[state=open]:bg-muted data-[state=open]:text-foreground focus-visible:outline-ring flex h-6 max-w-40 min-w-0 shrink-0 items-center gap-1 rounded-sm px-1.5 font-mono text-[11.5px] transition-colors duration-(--duration-fast) focus-visible:outline-2 @max-2xl:max-w-24 pointer-coarse:h-10"
      >
        <GitForkIcon aria-hidden className="size-3.5 shrink-0 stroke-[1.5]" />
        <span className="truncate @max-lg:sr-only">{label}</span>
        <ChevronDownIcon
          aria-hidden
          className="text-faint-foreground size-3 shrink-0"
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel className="label-micro py-1">
          Preview of
        </DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={branch?._id ?? MAIN}
          onValueChange={(value) =>
            onShow(value === MAIN ? null : (value as Id<"branches">))
          }
        >
          {[{ _id: MAIN, name: MAIN }, ...branches].map(({ _id, name }) => (
            <DropdownMenuRadioItem key={_id} value={_id}>
              <span
                className="min-w-0 flex-1 truncate font-mono text-xs"
                title={name}
              >
                {name}
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
