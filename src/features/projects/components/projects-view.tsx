"use client";

import { useEffect, useState } from "react";
import {
  ChevronDownIcon,
  PlusIcon,
  SearchIcon,
  SparklesIcon,
} from "lucide-react";
import { FaGithub } from "react-icons/fa";

import { Wordmark } from "@/components/brand/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { UserMenu } from "@/features/auth/components/user-menu";
import { SettingsButton } from "@/features/settings/components/settings-button";
import type { TemplateId } from "@/features/templates/catalog";
import { StartProjectDialog } from "@/features/templates/components/start-project-dialog";
import { StarterGallery } from "@/features/templates/components/starter-gallery";
import { useModifierKey } from "@/hooks/use-modifier-key";

import { DashboardPrompt } from "./dashboard-prompt";
import { ImportGithubDialog } from "./import-github-dialog";
import { NewProjectDialog } from "./new-project-dialog";
import { ProjectsCommandDialog } from "./projects-command-dialog";
import { ProjectsList } from "./projects-list";

type DialogName = "command" | "new" | "generate" | "import";

const Shortcut = ({ keys }: { keys: string[] }) => (
  <KbdGroup className="ml-1 hidden sm:pointer-fine:inline-flex">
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
  const modifier = useModifierKey();
  const [openDialog, setOpenDialog] = useState<DialogName | null>(null);
  const [starter, setStarter] = useState<TemplateId | "blank">("blank");

  const dialogProps = (name: DialogName) => ({
    open: openDialog === name,
    onOpenChange: (open: boolean) => {
      setOpenDialog(open ? name : null);
      if (!open) setStarter("blank");
    },
  });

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
        setOpenDialog("new");
      } else if (key === "i") {
        event.preventDefault();
        setOpenDialog("import");
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, []);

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
              <UserMenu />
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-5xl flex-col gap-12 px-4 pt-10 pb-20 sm:px-6 sm:pt-14">
        <section
          aria-labelledby="start-heading"
          className="flex flex-col gap-6"
        >
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
            <div className="flex min-w-0 flex-col gap-2">
              <h1
                id="start-heading"
                className="font-display text-[27px] leading-none font-semibold tracking-[-0.02em] sm:text-[32px]"
              >
                What are we building?
              </h1>
              <p className="text-muted-foreground text-[15px]">
                Describe it, start from a starter, or bring a repository.
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Button
                variant="outline"
                onClick={() => setOpenDialog("import")}
                className="max-sm:px-2.5"
              >
                <FaGithub />
                <span className="max-sm:sr-only">Import</span>
                <Shortcut keys={[modifier, "I"]} />
              </Button>
              <div className="flex">
                <Button
                  onClick={() => setOpenDialog("new")}
                  className="rounded-r-none"
                >
                  <PlusIcon />
                  New project
                  <Shortcut keys={[modifier, "J"]} />
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      size="icon"
                      aria-label="More ways to start"
                      className="border-primary-foreground/15 rounded-l-none border-l"
                    >
                      <ChevronDownIcon />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-60">
                    <DropdownMenuItem onSelect={() => setOpenDialog("new")}>
                      <PlusIcon />
                      Blank or starter
                      <DropdownMenuShortcut>{modifier}J</DropdownMenuShortcut>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onSelect={() => setOpenDialog("generate")}
                    >
                      <SparklesIcon />
                      Generate from prompt
                      <DropdownMenuShortcut>{modifier}⇧J</DropdownMenuShortcut>
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setOpenDialog("import")}>
                      <FaGithub />
                      Import from GitHub
                      <DropdownMenuShortcut>{modifier}I</DropdownMenuShortcut>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
          </div>

          <DashboardPrompt />
        </section>

        <ProjectsList />

        <section
          aria-labelledby="starters-heading"
          className="flex flex-col gap-3"
        >
          <h2 id="starters-heading" className="label-micro">
            Start from a starter
          </h2>
          <StarterGallery
            onPick={(template) => {
              setStarter(template);
              setOpenDialog("new");
            }}
          />
        </section>
      </main>

      <ProjectsCommandDialog
        {...dialogProps("command")}
        onNewProject={() => setOpenDialog("new")}
        onGenerate={() => setOpenDialog("generate")}
        onImport={() => setOpenDialog("import")}
      />
      <StartProjectDialog
        {...dialogProps("new")}
        initialChoice={starter}
        onGenerate={() => setOpenDialog("generate")}
        onImport={() => setOpenDialog("import")}
      />
      <NewProjectDialog {...dialogProps("generate")} />
      <ImportGithubDialog {...dialogProps("import")} />
    </div>
  );
};
