"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ChevronDownIcon,
  FolderOpenIcon,
  PlusIcon,
  SearchIcon,
  SparklesIcon,
} from "lucide-react";
import { FaGithub } from "react-icons/fa";
import { toast } from "sonner";

import { Wordmark } from "@/components/brand/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { UserMenu } from "@/features/auth/components/user-menu";
import {
  GettingStarted,
  useGettingStarted,
} from "@/features/onboarding/components/getting-started";
import { SettingsButton } from "@/features/settings/components/settings-button";
import {
  TEMPLATE_CATALOG,
  type TemplateId,
} from "@/features/templates/catalog";
import { StackMark } from "@/features/templates/components/stack-mark";
import { StartProjectDialog } from "@/features/templates/components/start-project-dialog";
import { StarterStrip } from "@/features/templates/components/starter-gallery";
import { useModifierKey } from "@/hooks/use-modifier-key";

import { useLocalImport } from "../hooks/use-local-import";
import { useProjects } from "../hooks/use-projects";
import { scanEntry } from "../lib/local-folder/scan";
import { DashboardPrompt } from "./dashboard-prompt";
import { ImportGithubDialog } from "./import-github-dialog";
import { ImportLocalDialog } from "./import-local-dialog";
import { NewProjectDialog } from "./new-project-dialog";
import { ProjectsCommandDialog } from "./projects-command-dialog";
import { ProjectsList } from "./projects-list";

type DialogName = "command" | "new" | "generate" | "import" | "local";

/** A button whose shortcut lives in its tooltip, not on its face. */
const WithShortcut = ({
  label,
  keys,
  children,
}: {
  label: string;
  keys: string[];
  children: ReactNode;
}) => (
  <Tooltip>
    <TooltipTrigger asChild>{children}</TooltipTrigger>
    <TooltipContent>
      {label}
      <KbdGroup className="pointer-coarse:hidden">
        {keys.map((key) => (
          <Kbd key={key}>{key}</Kbd>
        ))}
      </KbdGroup>
    </TooltipContent>
  </Tooltip>
);

const hasFiles = (event: React.DragEvent) =>
  event.dataTransfer.types.includes("Files");

export const ProjectsView = () => {
  const modifier = useModifierKey();
  const [openDialog, setOpenDialog] = useState<DialogName | null>(null);
  const [starter, setStarter] = useState<TemplateId | "blank">("blank");
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  const importer = useLocalImport();
  const projects = useProjects();
  const gettingStarted = useGettingStarted(projects?.length);

  const dialogProps = (name: DialogName) => ({
    open: openDialog === name,
    onOpenChange: (open: boolean) => {
      setOpenDialog(open ? name : null);
      if (!open) setStarter("blank");
    },
  });

  const openStarter = (template: TemplateId) => {
    setStarter(template);
    setOpenDialog("new");
  };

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
      } else if (key === "i" && event.shiftKey) {
        event.preventDefault();
        setOpenDialog("local");
      } else if (key === "i") {
        event.preventDefault();
        setOpenDialog("import");
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, []);

  const handleDrop = (event: React.DragEvent) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    const entry = [...event.dataTransfer.items]
      .map((item) => item.webkitGetAsEntry?.())
      .find((candidate) => candidate?.isDirectory);
    if (!entry) {
      toast.error("Drop a folder to import it as a project.");
      return;
    }
    setOpenDialog("local");
    void importer.run((signal) =>
      scanEntry(entry as FileSystemDirectoryEntry, signal),
    );
  };

  return (
    <div
      className="bg-background relative min-h-dvh"
      onDragEnter={(event) => {
        if (!hasFiles(event) || openDialog) return;
        dragDepth.current += 1;
        setDragging(true);
      }}
      onDragOver={(event) => {
        if (hasFiles(event) && !openDialog) event.preventDefault();
      }}
      onDragLeave={() => {
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setDragging(false);
      }}
      onDrop={handleDrop}
    >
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
              <KbdGroup className="ml-auto hidden pointer-fine:inline-flex">
                <Kbd>{modifier}</Kbd>
                <Kbd>K</Kbd>
              </KbdGroup>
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

      <main className="mx-auto flex max-w-5xl flex-col gap-10 px-4 pt-10 pb-20 sm:px-6 sm:pt-14">
        {gettingStarted.visible && (
          <GettingStarted
            onDismiss={gettingStarted.dismiss}
            projectCount={projects?.length ?? 0}
            onPrompt={() => {
              // One flow: step 3 hands off to the main prompt below.
              const prompt = document.querySelector<HTMLTextAreaElement>(
                "#start-section textarea",
              );
              prompt?.scrollIntoView({
                block: "center",
                behavior: window.matchMedia("(prefers-reduced-motion: reduce)")
                  .matches
                  ? "auto"
                  : "smooth",
              });
              prompt?.focus({ preventScroll: true });
            }}
            onTemplate={() => setOpenDialog("new")}
            onOpenLocal={() => setOpenDialog("local")}
            onImport={() => setOpenDialog("import")}
          />
        )}
        <section
          id="start-section"
          aria-labelledby="start-heading"
          className="flex flex-col gap-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
            <h1
              id="start-heading"
              className="font-display text-[27px] leading-none font-semibold tracking-[-0.02em] sm:text-[32px]"
            >
              What are we building?
            </h1>
            <div className="flex shrink-0 items-center gap-2">
              <WithShortcut
                label="Open local folder"
                keys={[modifier, "⇧", "I"]}
              >
                <Button
                  variant="ghost"
                  onClick={() => setOpenDialog("local")}
                  aria-label="Open local folder"
                  className="text-muted-foreground hover:text-foreground max-sm:w-10 max-sm:px-0"
                >
                  <FolderOpenIcon />
                  <span className="max-sm:sr-only">Open folder</span>
                </Button>
              </WithShortcut>
              <WithShortcut label="Import from GitHub" keys={[modifier, "I"]}>
                <Button
                  variant="outline"
                  onClick={() => setOpenDialog("import")}
                  aria-label="Import from GitHub"
                  className="max-sm:w-10 max-sm:px-0"
                >
                  <FaGithub />
                  <span className="max-sm:sr-only">Import</span>
                </Button>
              </WithShortcut>
              <div className="flex">
                <WithShortcut label="New project" keys={[modifier, "J"]}>
                  <Button
                    onClick={() => setOpenDialog("new")}
                    className="rounded-r-none"
                  >
                    <PlusIcon />
                    New project
                  </Button>
                </WithShortcut>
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
                  <DropdownMenuContent align="end" className="w-64">
                    <DropdownMenuItem onSelect={() => setOpenDialog("new")}>
                      <PlusIcon />
                      Blank project
                      <DropdownMenuShortcut>{modifier}J</DropdownMenuShortcut>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onSelect={() => setOpenDialog("generate")}
                    >
                      <SparklesIcon />
                      Generate from prompt
                      <DropdownMenuShortcut>{modifier}⇧J</DropdownMenuShortcut>
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={() => setOpenDialog("local")}>
                      <FolderOpenIcon />
                      Open local folder
                      <DropdownMenuShortcut>{modifier}⇧I</DropdownMenuShortcut>
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setOpenDialog("import")}>
                      <FaGithub />
                      Import from GitHub
                      <DropdownMenuShortcut>{modifier}I</DropdownMenuShortcut>
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuLabel className="label-micro py-1">
                      Starters
                    </DropdownMenuLabel>
                    {TEMPLATE_CATALOG.map((template) => (
                      <DropdownMenuItem
                        key={template.id}
                        onSelect={() => openStarter(template.id)}
                      >
                        <StackMark template={template.id} />
                        {template.name}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
          </div>

          <DashboardPrompt
            onOpenLocal={() => setOpenDialog("local")}
            onImport={() => setOpenDialog("import")}
            onStarter={openStarter}
          />
        </section>

        <section
          aria-labelledby="starters-heading"
          className="-mt-2 flex flex-col gap-2.5"
        >
          <h2 id="starters-heading" className="label-micro">
            Or start from
          </h2>
          <StarterStrip onPick={openStarter} />
        </section>

        <ProjectsList
          onOpenLocal={() => setOpenDialog("local")}
          onboarding={gettingStarted.visible !== false}
        />
      </main>

      {dragging ? (
        <div
          aria-hidden
          className="bg-background/85 pointer-events-none fixed inset-0 z-40 flex items-center justify-center p-6"
        >
          <div className="bg-popover shadow-overlay flex flex-col items-center gap-2 rounded-lg border px-10 py-8 text-center">
            <FolderOpenIcon className="text-muted-foreground size-6 stroke-[1.5]" />
            <p className="font-display text-lg font-semibold tracking-[-0.02em]">
              Drop a folder to import it
            </p>
            <p className="text-muted-foreground text-sm">
              It becomes a new project. node_modules and .git are skipped.
            </p>
          </div>
        </div>
      ) : null}

      <ProjectsCommandDialog
        {...dialogProps("command")}
        onNewProject={() => setOpenDialog("new")}
        onGenerate={() => setOpenDialog("generate")}
        onImport={() => setOpenDialog("import")}
        onOpenLocal={() => setOpenDialog("local")}
      />
      <StartProjectDialog
        {...dialogProps("new")}
        initialChoice={starter}
        onGenerate={() => setOpenDialog("generate")}
        onImport={() => setOpenDialog("import")}
        onOpenLocal={() => setOpenDialog("local")}
      />
      <NewProjectDialog {...dialogProps("generate")} />
      <ImportGithubDialog
        {...dialogProps("import")}
        onOpenLocal={() => setOpenDialog("local")}
      />
      <ImportLocalDialog {...dialogProps("local")} importer={importer} />
    </div>
  );
};
