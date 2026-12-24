"use client";

import { CheckIcon, LockIcon } from "lucide-react";
import {
  useEffect,
  useId,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { FaGithub } from "react-icons/fa";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useOpenAccountSettings } from "@/features/auth/hooks/use-account-settings";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { ListSkeleton } from "@/components/skeletons";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

import type { Id } from "../../../../convex/_generated/dataModel";
import { useGitRequest } from "../hooks/use-git-request";
import {
  errorMessage,
  GitRequestError,
  needsGithubAccount,
  postGit,
} from "../lib/client";
import {
  BRANCH_NAME,
  CHOOSE_STRATEGY,
  REPO_NAME,
  type ConnectStrategy,
  type FirstSync,
  type RepoSummary,
} from "../lib/types";
import { beginSync } from "../store/use-started-syncs";

const toSlug = (name: string) =>
  name
    .trim()
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100) || "flint-project";

/** Waits for typing to pause before searching. */
const useDebounced = (value: string, delay = 250) => {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
};

interface ConnectRepositoryDialogProps {
  projectId: Id<"projects">;
  projectName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Pick an existing repository and branch, or create a new repository. */
export const ConnectRepositoryDialog = ({
  projectId,
  projectName,
  open,
  onOpenChange,
}: ConnectRepositoryDialogProps) => {
  const openUserProfile = useOpenAccountSettings();
  const ids = useId();
  const [tab, setTab] = useState<"existing" | "create">("existing");
  const [search, setSearch] = useState("");
  const query = useDebounced(search.trim());
  const [selected, setSelected] = useState<RepoSummary | null>(null);
  const [branch, setBranch] = useState<string | null>(null);
  const [strategy, setStrategy] = useState<ConnectStrategy | null>(null);
  const [needsStrategy, setNeedsStrategy] = useState(false);
  const [newBranch, setNewBranch] = useState(
    () => `flint/${toSlug(projectName).toLowerCase()}`,
  );
  const [repoName, setRepoName] = useState(() => toSlug(projectName));
  const [isPrivate, setIsPrivate] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [needsGithub, setNeedsGithub] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const repos = useGitRequest<{ repos: RepoSummary[] }>(
    "repos",
    open && tab === "existing" ? { q: query } : null,
  );
  const branches = useGitRequest<{ branches: string[] }>(
    "branches",
    selected ? { owner: selected.owner, repo: selected.name } : null,
  );
  const chosenBranch = branch ?? selected?.defaultBranch ?? null;
  const listError = repos.error ?? branches.error;
  const showConnectGithub = needsGithub || needsGithubAccount(listError);

  const selectRepo = (repo: RepoSummary) => {
    setSelected(repo);
    setBranch(null);
    setNeedsStrategy(false);
    setStrategy(null);
    setError(null);
  };

  // Each visit starts from a clean form.
  const resetForm = () => {
    setTab("existing");
    setSearch("");
    setSelected(null);
    setBranch(null);
    setStrategy(null);
    setNeedsStrategy(false);
    setNewBranch(`flint/${toSlug(projectName).toLowerCase()}`);
    setRepoName(toSlug(projectName));
    setIsPrivate(true);
    setError(null);
    setNeedsGithub(false);
  };

  const close = (next: boolean) => {
    if (submitting) return;
    if (!next) resetForm();
    onOpenChange(next);
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    setNeedsGithub(false);

    let body: Record<string, unknown>;
    if (tab === "create") {
      if (!REPO_NAME.test(repoName)) {
        setError("Use letters, numbers, dots, dashes or underscores.");
        return;
      }
      body = { mode: "create", projectId, name: repoName, private: isPrivate };
    } else {
      if (!selected || !chosenBranch) {
        setError("Choose a repository and branch.");
        return;
      }
      if (needsStrategy && !strategy) {
        setError("Choose which files to keep.");
        return;
      }
      if (strategy === "push-branch" && !BRANCH_NAME.test(newBranch)) {
        setError("Enter a valid branch name, like flint/my-project.");
        return;
      }
      body = {
        mode: "existing",
        projectId,
        owner: selected.owner,
        repo: selected.name,
        branch: chosenBranch,
        strategy: strategy ?? undefined,
        newBranch: strategy === "push-branch" ? newBranch : undefined,
      };
    }

    setSubmitting(true);
    try {
      const syncId = crypto.randomUUID();
      const { sync } = await postGit<{ sync: FirstSync | null }>("connect", {
        ...body,
        syncId,
      });
      // Remembered only now: the server knows what there was to push or pull,
      // and errors show in this dialog.
      if (sync) {
        beginSync(
          { ...sync, projectId, files: null, headSha: null, linking: true },
          syncId,
        );
      } else toast.success("Repository connected");
      resetForm();
      onOpenChange(false);
    } catch (caught) {
      if (
        caught instanceof GitRequestError &&
        caught.code === CHOOSE_STRATEGY
      ) {
        setNeedsStrategy(true);
      }
      setNeedsGithub(needsGithubAccount(caught));
      setError(errorMessage(caught));
    } finally {
      setSubmitting(false);
    }
  };

  let repoList: ReactNode = null;
  if (repos.loading) {
    repoList = (
      <ListSkeleton
        rows={5}
        icon
        className="px-3 py-1.5"
        label="Loading repositories"
      />
    );
  } else if (repos.error) {
    repoList = (
      <ErrorState
        size="inline"
        title="Couldn't load your repositories"
        onRetry={repos.refresh}
        className="px-3 py-2.5"
      >
        {repos.error}
      </ErrorState>
    );
  } else if (repos.data?.repos.length === 0 && !query) {
    repoList = (
      <EmptyState size="inline" className="px-3 py-2.5">
        No repositories on this GitHub account yet. Create one under New
        repository.
      </EmptyState>
    );
  } else {
    repoList = (
      <>
        <CommandEmpty>No repositories match.</CommandEmpty>
        {repos.data?.repos.map((repo) => {
          const fullName = `${repo.owner}/${repo.name}`;
          const isSelected =
            selected?.owner === repo.owner && selected.name === repo.name;
          return (
            <CommandItem
              key={fullName}
              value={fullName}
              onSelect={() => selectRepo(repo)}
              aria-selected={isSelected}
              className="font-mono text-xs"
            >
              <CheckIcon
                aria-hidden
                className={isSelected ? "" : "invisible"}
              />
              <span className="truncate">{fullName}</span>
              {repo.private && (
                <LockIcon
                  aria-label="Private"
                  className="text-muted-foreground ml-auto size-3.5"
                />
              )}
            </CommandItem>
          );
        })}
      </>
    );
  }
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Connect a GitHub repository</DialogTitle>
          <DialogDescription>
            Commit, push, pull and switch branches from the Source Control
            panel.
          </DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={submit} className="flex flex-col gap-4">
          <Tabs
            value={tab}
            onValueChange={(value) => {
              setTab(value === "create" ? "create" : "existing");
              setError(null);
            }}
          >
            <TabsList className="w-full">
              <TabsTrigger value="existing">Existing repository</TabsTrigger>
              <TabsTrigger value="create">New repository</TabsTrigger>
            </TabsList>

            <TabsContent value="existing" className="flex flex-col gap-3 pt-2">
              <Command shouldFilter={false} className="rounded-sm border">
                <CommandInput
                  value={search}
                  onValueChange={setSearch}
                  placeholder="Search your repositories"
                  aria-label="Search your repositories"
                />
                <CommandList className="max-h-52">{repoList}</CommandList>
              </Command>

              {selected && (
                <div className="flex flex-col gap-2">
                  <Label htmlFor={`${ids}-branch`}>Branch</Label>
                  <Select
                    value={chosenBranch ?? undefined}
                    onValueChange={(value) => {
                      setBranch(value);
                      setNeedsStrategy(false);
                      setStrategy(null);
                    }}
                    disabled={branches.loading}
                  >
                    <SelectTrigger
                      id={`${ids}-branch`}
                      className="w-full font-mono text-xs"
                    >
                      <SelectValue placeholder="Loading branches…" />
                    </SelectTrigger>
                    <SelectContent>
                      {(
                        branches.data?.branches ?? [selected.defaultBranch]
                      ).map((item) => (
                        <SelectItem
                          key={item}
                          value={item}
                          className="font-mono text-xs"
                        >
                          {item}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              {needsStrategy && (
                <fieldset className="flex flex-col gap-2">
                  <legend className="mb-2 text-[13px] font-medium">
                    Both have files. Which should win?
                  </legend>
                  <RadioGroup
                    value={strategy ?? ""}
                    onValueChange={(value) =>
                      setStrategy(
                        value === "push-branch"
                          ? "push-branch"
                          : "replace-local",
                      )
                    }
                  >
                    <div className="flex items-start gap-2">
                      <RadioGroupItem
                        id={`${ids}-replace`}
                        value="replace-local"
                        className="mt-0.5"
                      />
                      <Label
                        htmlFor={`${ids}-replace`}
                        className="flex flex-col items-start gap-0.5"
                      >
                        Use the repository
                        <span className="text-muted-foreground text-xs font-normal">
                          Replaces this project&apos;s files with{" "}
                          <span className="font-mono">{chosenBranch}</span>.
                        </span>
                      </Label>
                    </div>
                    <div className="flex items-start gap-2">
                      <RadioGroupItem
                        id={`${ids}-push`}
                        value="push-branch"
                        className="mt-0.5"
                      />
                      <Label
                        htmlFor={`${ids}-push`}
                        className="flex flex-col items-start gap-0.5"
                      >
                        Push local files to a new branch
                        <span className="text-muted-foreground text-xs font-normal">
                          Leaves{" "}
                          <span className="font-mono">{chosenBranch}</span>{" "}
                          untouched.
                        </span>
                      </Label>
                    </div>
                  </RadioGroup>
                  {strategy === "push-branch" && (
                    <div className="flex flex-col gap-2 pl-6">
                      <Label htmlFor={`${ids}-new-branch`}>New branch</Label>
                      <Input
                        id={`${ids}-new-branch`}
                        value={newBranch}
                        onChange={(event) => setNewBranch(event.target.value)}
                        className="font-mono"
                        autoComplete="off"
                        spellCheck={false}
                      />
                    </div>
                  )}
                </fieldset>
              )}
            </TabsContent>

            <TabsContent value="create" className="flex flex-col gap-4 pt-2">
              <div className="flex flex-col gap-2">
                <Label htmlFor={`${ids}-name`}>Repository name</Label>
                <Input
                  id={`${ids}-name`}
                  value={repoName}
                  onChange={(event) => setRepoName(event.target.value)}
                  className="font-mono"
                  autoComplete="off"
                  spellCheck={false}
                />
              </div>
              <div className="flex items-center justify-between gap-3">
                <Label
                  htmlFor={`${ids}-private`}
                  className="flex-col items-start gap-0.5"
                >
                  Private
                  <span className="text-muted-foreground text-xs font-normal">
                    Only you and people you invite can see it.
                  </span>
                </Label>
                <Switch
                  id={`${ids}-private`}
                  checked={isPrivate}
                  onCheckedChange={setIsPrivate}
                />
              </div>
              <p className="text-muted-foreground text-xs">
                This project&apos;s files become the first commit.
              </p>
            </TabsContent>
          </Tabs>

          {error && (
            <p role="alert" className="text-destructive text-xs">
              {error}
            </p>
          )}

          {showConnectGithub && (
            <div className="bg-muted/50 flex flex-col gap-3 rounded-sm border p-3 sm:flex-row sm:items-center">
              <p className="text-muted-foreground flex-1 text-xs leading-relaxed">
                Connect GitHub under{" "}
                <span className="text-foreground">
                  Manage account → Connected accounts
                </span>
                , then try again.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => openUserProfile()}
              >
                <FaGithub />
                Connect GitHub
              </Button>
            </div>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              disabled={submitting}
              onClick={() => close(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={
                submitting ||
                (tab === "existing" && (!selected || !chosenBranch))
              }
            >
              {submitting && <Spinner />}
              {tab === "create" ? "Create repository" : "Connect"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
