"use client";

import { CheckIcon, GitBranchIcon, PlusIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";

import type { Id } from "../../../../convex/_generated/dataModel";
import { useGitRequest } from "../hooks/use-git-request";
import { BRANCH_NAME } from "../lib/types";
import { errorMessage, postGit } from "../lib/client";

interface BranchPickerProps {
  projectId: Id<"projects">;
  branch: string;
  changedCount: number;
  busy: boolean;
}

/** Lists, switches and creates branches (switching needs a clean working tree). */
export const BranchPicker = ({
  projectId,
  branch,
  changedCount,
  busy,
}: BranchPickerProps) => {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [pending, setPending] = useState(false);
  const branches = useGitRequest<{ branches: string[] }>(
    "branches",
    open ? { projectId } : null,
  );

  const name = search.trim();
  const canCreate =
    BRANCH_NAME.test(name) && !branches.data?.branches.includes(name);

  const run = async (action: "switch" | "create", target: string) => {
    if (action === "switch" && changedCount > 0) {
      toast.error("Commit or discard your changes before switching branches.");
      return;
    }
    setPending(true);
    try {
      await postGit("branches", { projectId, action, name: target });
      toast.success(
        action === "create"
          ? `Created and switched to ${target}`
          : `Switching to ${target}…`,
      );
      setOpen(false);
      setSearch("");
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setPending(false);
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          disabled={busy}
          className="text-foreground max-w-40 min-w-0 font-mono"
          aria-label={`Branch ${branch}. Switch or create a branch`}
        >
          <GitBranchIcon className="size-3.5" />
          <span className="truncate">{branch}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-72 p-0" align="start">
        <Command>
          <CommandInput
            value={search}
            onValueChange={setSearch}
            placeholder="Find or create a branch"
          />
          <CommandList>
            {branches.loading ? (
              <div className="flex justify-center py-4">
                <Spinner className="text-muted-foreground" />
              </div>
            ) : branches.error ? (
              <p className="text-destructive px-3 py-3 text-xs">
                {branches.error}
              </p>
            ) : (
              <>
                <CommandEmpty>No branch matches.</CommandEmpty>
                <CommandGroup heading="Branches">
                  {branches.data?.branches.map((item) => (
                    <CommandItem
                      key={item}
                      value={item}
                      disabled={pending}
                      onSelect={() =>
                        item === branch
                          ? setOpen(false)
                          : void run("switch", item)
                      }
                      className="font-mono text-xs"
                    >
                      <CheckIcon
                        aria-hidden
                        className={item === branch ? "" : "invisible"}
                      />
                      <span className="truncate">{item}</span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              </>
            )}
            {canCreate && !branches.loading && (
              <CommandGroup heading="New branch">
                <CommandItem
                  value={`create ${name}`}
                  disabled={pending}
                  onSelect={() => void run("create", name)}
                  className="text-xs"
                >
                  <PlusIcon aria-hidden />
                  <span className="truncate">
                    Create <span className="font-mono">{name}</span> from{" "}
                    <span className="font-mono">{branch}</span>
                  </span>
                </CommandItem>
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
};
