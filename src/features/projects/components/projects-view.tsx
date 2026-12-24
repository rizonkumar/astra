"use client";

import Link from "next/link";
import { useRef, useState, type ReactNode } from "react";
import {
  ChevronDownIcon,
  FolderOpenIcon,
  PlusIcon,
  SearchIcon,
  SparklesIcon,
} from "lucide-react";
import { FaFigma, FaGithub } from "react-icons/fa";
import { toast } from "sonner";

import { Wordmark } from "@/components/brand/logo";
import { lazyDialog } from "@/components/lazy-dialog";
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
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { ActivityButton } from "@/features/activity/components/activity-button";
import { UserMenu } from "@/features/auth/components/user-menu";
import { useShortcuts } from "@/features/keybindings/use-shortcuts";
import {
  GettingStartedSlot,
  useGettingStarted,
} from "@/features/onboarding/components/getting-started";
import { IconButton } from "@/features/projects/components/workspace/icon-button";
import { SettingsButton } from "@/features/settings/components/settings-button";
import {
  TEMPLATE_CATALOG,
  type TemplateId,
} from "@/features/templates/catalog";
import { StackMark } from "@/features/templates/components/stack-mark";
import { StartProjectDialog } from "@/features/templates/components/start-project-dialog";
import { StarterStrip } from "@/features/templates/components/starter-gallery";
import { RecentlyDeletedButton } from "@/features/trash/components/recently-deleted";
import { useAiFeatures } from "@/features/editor/store/use-editor-preferences";
import {
  CommandKbd,
  useShortcutText,
} from "@/features/workbench/components/keybinding-kbd";

import { HOME_HREF } from "@/lib/routes";

import { useLocalImport } from "../hooks/use-local-import";
import { useProjects } from "../hooks/use-projects";
import { scanEntry } from "../lib/local-folder/scan";
import { DashboardPrompt } from "./dashboard-prompt";
import { ImportGithubDialog } from "./import-github-dialog";
import { NewProjectDialog } from "./new-project-dialog";
import { ProjectsCommandDialog } from "./projects-command-dialog";
import { ProjectsList } from "./projects-list";

const StartFromFigmaDialog = lazyDialog(
  () =>
    import("@/features/figma/components/start-from-figma-dialog").then(
      (module) => module.StartFromFigmaDialog,
    ),
  ({ open }) => open,
);

const ImportLocalDialog = lazyDialog(
  () =>
    import("./import-local-dialog").then((module) => module.ImportLocalDialog),
  ({ open }) => open,
);

type DialogName = "command" | "new" | "generate" | "figma" | "import" | "local";

/** A button whose shortcut lives in its tooltip, not on its face. */
const WithShortcut = ({
  label,
  command,
  children,
}: {
  label: string;
  /** Registry command whose key (custom or default) the tooltip shows. */
  command: string;
  children: ReactNode;
}) => (
  <Tooltip>
    <TooltipTrigger asChild>{children}</TooltipTrigger>
    <TooltipContent>
      {label}
      <CommandKbd id={command} className="pointer-fine:inline-flex" />
    </TooltipContent>
  </Tooltip>
);

const hasFiles = (event: React.DragEvent) =>
  event.dataTransfer.types.includes("Files");

export const ProjectsView = () => {
  const shortcuts = {
    "dashboard.newProject": useShortcutText("dashboard.newProject"),
    "dashboard.generate": useShortcutText("dashboard.generate"),
    "dashboard.openFolder": useShortcutText("dashboard.openFolder"),
    "dashboard.import": useShortcutText("dashboard.import"),
  };
  const [openDialog, setOpenDialog] = useState<DialogName | null>(null);
  const [starter, setStarter] = useState<TemplateId | "blank">("blank");
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  const importer = useLocalImport();
  const projects = useProjects();
  // With AI off: no prompt, no "Generate", no model and layout onboarding.
  const aiFeatures = useAiFeatures();
  /** A link from the prompt box, put in the Figma dialog. */
  const [figmaLink, setFigmaLink] = useState("");
  const openFigma = aiFeatures
    ? (link = "") => {
        setFigmaLink(link);
        setOpenDialog("figma");
      }
    : undefined;
  const openGenerate = aiFeatures ? () => setOpenDialog("generate") : undefined;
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

  useShortcuts([
    {
      id: "dashboard.commandPalette",
      run: () =>
        setOpenDialog((current) => (current === "command" ? null : "command")),
    },
    {
      id: "dashboard.generate",
      run: () => openGenerate?.(),
    },
    { id: "dashboard.newProject", run: () => setOpenDialog("new") },
    { id: "dashboard.openFolder", run: () => setOpenDialog("local") },
    { id: "dashboard.import", run: () => setOpenDialog("import") },
  ]);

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
          <Link
            href={HOME_HREF}
            aria-label="Flint home"
            className="focus-visible:outline-ring -mx-1.5 rounded-sm px-1.5 py-1 focus-visible:outline-2"
          >
            <Wordmark className="text-lg" />
          </Link>
          <div className="ml-auto flex items-center gap-1">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setOpenDialog("command")}
              className="text-muted-foreground hidden w-56 justify-start sm:inline-flex"
            >
              <SearchIcon />
              Search projects
              <CommandKbd id="dashboard.commandPalette" className="ml-auto" />
            </Button>
            <IconButton
              label="Search projects"
              onClick={() => setOpenDialog("command")}
              className="sm:hidden"
            >
              <SearchIcon />
            </IconButton>
            {aiFeatures && <ActivityButton />}
            <ThemeToggle />
            <SettingsButton />
            <div className="flex size-8 items-center justify-center pointer-coarse:size-10">
              <UserMenu />
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-5xl flex-col gap-10 px-4 pt-10 pb-20 sm:px-6 sm:pt-14">
        {aiFeatures && (
          <GettingStartedSlot
            visible={gettingStarted.visible}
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
            <div className="flex shrink-0 items-center gap-2 max-sm:w-full">
              <WithShortcut
                label="Open local folder"
                command="dashboard.openFolder"
              >
                <Button
                  variant="ghost"
                  onClick={() => setOpenDialog("local")}
                  aria-label="Open local folder"
                  className="text-muted-foreground hover:text-foreground max-sm:bg-card max-sm:w-10 max-sm:border max-sm:px-0"
                >
                  <FolderOpenIcon />
                  <span className="max-sm:sr-only">Open folder</span>
                </Button>
              </WithShortcut>
              <WithShortcut
                label="Import from GitHub"
                command="dashboard.import"
              >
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
              <div className="flex max-sm:ml-auto">
                <WithShortcut
                  label="New project"
                  command="dashboard.newProject"
                >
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
                    <IconButton
                      variant="default"
                      size="icon"
                      label="More ways to start"
                      className="border-primary-foreground/15 rounded-l-none border-l"
                    >
                      <ChevronDownIcon />
                    </IconButton>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-64">
                    <DropdownMenuItem onSelect={() => setOpenDialog("new")}>
                      <PlusIcon />
                      Blank project…
                      <DropdownMenuShortcut>
                        {shortcuts["dashboard.newProject"]}
                      </DropdownMenuShortcut>
                    </DropdownMenuItem>
                    {aiFeatures && (
                      <DropdownMenuItem
                        onSelect={() => setOpenDialog("generate")}
                      >
                        <SparklesIcon />
                        Generate from prompt…
                        <DropdownMenuShortcut>
                          {shortcuts["dashboard.generate"]}
                        </DropdownMenuShortcut>
                      </DropdownMenuItem>
                    )}
                    {openFigma && (
                      <DropdownMenuItem onSelect={() => openFigma()}>
                        <FaFigma />
                        Start from Figma…
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={() => setOpenDialog("local")}>
                      <FolderOpenIcon />
                      Open local folder…
                      <DropdownMenuShortcut>
                        {shortcuts["dashboard.openFolder"]}
                      </DropdownMenuShortcut>
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setOpenDialog("import")}>
                      <FaGithub />
                      Import from GitHub…
                      <DropdownMenuShortcut>
                        {shortcuts["dashboard.import"]}
                      </DropdownMenuShortcut>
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

          {openFigma && (
            <DashboardPrompt
              onFigma={openFigma}
              onOpenLocal={() => setOpenDialog("local")}
              onImport={() => setOpenDialog("import")}
              onStarter={openStarter}
            />
          )}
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
          onboarding={aiFeatures && gettingStarted.visible !== false}
        />
        <RecentlyDeletedButton />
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
        onFigma={() => openFigma?.()}
        onImport={() => setOpenDialog("import")}
        onOpenLocal={() => setOpenDialog("local")}
      />
      <StartProjectDialog
        {...dialogProps("new")}
        initialChoice={starter}
        onGenerate={openGenerate}
        onFigma={openFigma}
        onImport={() => setOpenDialog("import")}
        onOpenLocal={() => setOpenDialog("local")}
      />
      {aiFeatures && <NewProjectDialog {...dialogProps("generate")} />}
      {aiFeatures && (
        <StartFromFigmaDialog
          {...dialogProps("figma")}
          initialLink={figmaLink}
        />
      )}
      <ImportGithubDialog
        {...dialogProps("import")}
        onOpenLocal={() => setOpenDialog("local")}
      />
      <ImportLocalDialog {...dialogProps("local")} importer={importer} />
    </div>
  );
};
