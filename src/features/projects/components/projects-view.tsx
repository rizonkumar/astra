"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { UserButton } from "@clerk/nextjs";
import { FilePlus2Icon, SearchIcon, SparklesIcon } from "lucide-react";
import { FaGithub } from "react-icons/fa";
import { toast } from "sonner";

import { Wordmark } from "@/components/brand/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { Spinner } from "@/components/ui/spinner";
import { SettingsButton } from "@/features/settings/components/settings-button";
import { useModifierKey } from "@/hooks/use-modifier-key";

import { useCreateProject } from "../hooks/use-projects";
import { randomProjectName } from "../utils/random-project-name";
import { ImportGithubDialog } from "./import-github-dialog";
import { NewProjectDialog } from "./new-project-dialog";
import { ProjectsCommandDialog } from "./projects-command-dialog";
import { ProjectsList } from "./projects-list";

type DialogName = "command" | "generate" | "import";

const Shortcut = ({ keys }: { keys: string[] }) => (
  <KbdGroup className="ml-1 hidden pointer-fine:inline-flex">
    {keys.map((key) => (
      <Kbd
        key={key}
        className="in-data-[variant=default]:border-primary-foreground/20 in-data-[variant=default]:bg-primary-foreground/10 in-data-[variant=default]:text-primary-foreground"
      >
        {key}
      </Kbd>
    ))}
  </KbdGroup>
);

export const ProjectsView = () => {
  const router = useRouter();
  const modifier = useModifierKey();
  const createProject = useCreateProject();
  const [openDialog, setOpenDialog] = useState<DialogName | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  const dialogProps = (name: DialogName) => ({
    open: openDialog === name,
    onOpenChange: (open: boolean) => setOpenDialog(open ? name : null),
  });

  const handleNewProject = useCallback(async () => {
    if (isCreating) return;
    setIsCreating(true);
    try {
      const projectId = await createProject({ name: randomProjectName() });
      router.push(`/projects/${projectId}`);
    } catch {
      toast.error("Couldn't create a project. Try again.");
      setIsCreating(false);
    }
  }, [createProject, isCreating, router]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
      const key = event.key.toLowerCase();

      if (key === "k") {
        event.preventDefault();
        setOpenDialog((current) => (current === "command" ? null : "command"));
      } else if (key === "j" && event.shiftKey) {
        event.preventDefault();
        setOpenDialog("generate");
      } else if (key === "j") {
        event.preventDefault();
        void handleNewProject();
      } else if (key === "i") {
        event.preventDefault();
        setOpenDialog("import");
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [handleNewProject]);

  return (
    <div className="bg-background min-h-dvh">
      <header className="bg-sidebar sticky top-0 z-20 border-b">
        <div className="mx-auto flex h-12 max-w-5xl items-center gap-2 px-4 sm:px-6">
          <Wordmark className="text-lg" />
          <div className="ml-auto flex items-center gap-1">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setOpenDialog("command")}
              className="text-muted-foreground hidden w-56 justify-start sm:inline-flex"
            >
              <SearchIcon />
              Search projects
              <span className="ml-auto">
                <Shortcut keys={[modifier, "K"]} />
              </span>
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Search projects"
              onClick={() => setOpenDialog("command")}
              className="sm:hidden"
            >
              <SearchIcon />
            </Button>
            <ThemeToggle />
            <SettingsButton />
            <div className="flex size-8 items-center justify-center pointer-coarse:size-10">
              <UserButton />
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-5xl flex-col gap-8 px-4 pt-10 pb-16 sm:px-6 sm:pt-14">
        <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
          <div className="flex flex-col gap-2">
            <h1 className="font-display text-[27px] leading-none font-semibold tracking-[-0.02em] sm:text-[32px]">
              Projects
            </h1>
            <p className="text-muted-foreground text-[15px]">
              Open one to keep going, or start something new.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap">
            <Button
              onClick={() => void handleNewProject()}
              disabled={isCreating}
            >
              {isCreating ? <Spinner /> : <FilePlus2Icon />}
              New project
              <Shortcut keys={[modifier, "J"]} />
            </Button>
            <Button variant="outline" onClick={() => setOpenDialog("generate")}>
              <SparklesIcon />
              Generate from prompt
              <Shortcut keys={[modifier, "⇧", "J"]} />
            </Button>
            <Button variant="outline" onClick={() => setOpenDialog("import")}>
              <FaGithub />
              Import from GitHub
              <Shortcut keys={[modifier, "I"]} />
            </Button>
          </div>
        </div>

        <ProjectsList onNewProject={() => void handleNewProject()} />
      </main>

      <ProjectsCommandDialog
        {...dialogProps("command")}
        onNewProject={() => void handleNewProject()}
        onGenerate={() => setOpenDialog("generate")}
        onImport={() => setOpenDialog("import")}
      />
      <NewProjectDialog {...dialogProps("generate")} />
      <ImportGithubDialog {...dialogProps("import")} />
    </div>
  );
};
