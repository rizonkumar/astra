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
import { ErrorState } from "@/components/error-state";
import { ListSkeleton } from "@/components/skeletons";

import type { Id } from "../../../../convex/_generated/dataModel";
import { useGitRequest } from "../hooks/use-git-request";
import { BRANCH_NAME, toBranchName } from "../lib/types";
import { errorMessage, postGit } from "../lib/client";
import { beginSync, endSync } from "../store/use-started-syncs";

interface BranchPickerProps {
  projectId: Id<"projects">;
  owner: string;
  repo: string;
  branch: string;
  headSha: string | null;
  changedCount: number;
  busy: boolean;
}

/** Lists, switches and creates branches (switching needs a clean working tree). */
export const BranchPicker = ({
  projectId,
  owner,
  repo,
  branch,
  headSha,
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

  const name = toBranchName(search);
  const canCreate =
    BRANCH_NAME.test(name) && !branches.data?.branches.includes(name);

  const run = async (action: "switch" | "create", target: string) => {
    if (action === "switch" && changedCount > 0) {
      toast.error("Commit or discard your changes before switching branches.");
      return;
    }
    setPending(true);
    // `SyncNotifier` tells how the pull of a switch goes.
    const syncId =
      action === "switch"
        ? beginSync({
            projectId,
            operation: "pull",
            owner,
            repo,
            branch: target,
            files: null,
            headSha,
            switching: true,
          })
        : undefined;
    try {
      const { syncing } = await postGit<{ syncing: boolean }>("branches", {
        projectId,
        action,
        name: target,
        syncId,
      });
      if (!syncId) toast.success(`Created and switched to ${target}`);
      else if (!syncing && endSync(syncId)) {
        toast.success(`Already on ${target}`, { id: syncId });
      }
      setOpen(false);
      setSearch("");
    } catch (error) {
      if (!syncId) toast.error(errorMessage(error));
      else if (endSync(syncId)) {
        toast.error(errorMessage(error), { id: syncId });
      }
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
          className="text-foreground max-w-40 min-w-0 font-mono pointer-coarse:h-10"
          aria-label={`Branch ${branch}. Switch or create a branch`}
        >
          <GitBranchIcon className="size-3.5" />
          <span className="truncate">{branch}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        aria-label="Git branches"
        className="w-72 p-0"
        align="start"
      >
        <Command>
          <CommandInput
            value={search}
            onValueChange={setSearch}
            placeholder="Find or create a branch"
          />
          <CommandList>
            {branches.loading ? (
              <ListSkeleton
                rows={4}
                icon
                className="px-3 py-1.5"
                label="Loading branches"
              />
            ) : branches.error ? (
              <ErrorState
                size="inline"
                title="Couldn't load branches"
                onRetry={branches.refresh}
                className="px-3 py-2.5"
              >
                {branches.error}
              </ErrorState>
            ) : (
              <>
                <CommandEmpty>
                  {BRANCH_NAME.test(name)
                    ? "No branch matches."
                    : "No branch matches, and a new one can't have this name. Use letters, numbers, dashes and slashes."}
                </CommandEmpty>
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
                  value={`create ${name} ${search}`}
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
