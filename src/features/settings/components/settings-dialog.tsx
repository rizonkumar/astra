"use client";

import {
  BotIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CircleUserIcon,
  ChartColumnIcon,
  CpuIcon,
  HardDriveIcon,
  InfoIcon,
  KeyboardIcon,
  KeyRoundIcon,
  PlugIcon,
  SearchIcon,
  SquareCodeIcon,
  SunMoonIcon,
  XIcon,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { isComposingKey } from "@/features/keybindings/use-shortcuts";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
} from "@/components/ui/drawer";
import { SectionErrorBoundary } from "@/components/section-error-boundary";
import { Kbd } from "@/components/ui/kbd";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { hasUnsavedChanges, leaveUnsaved } from "@/components/unsaved-changes";
import { IconButton } from "@/features/projects/components/workspace/icon-button";
import { UsageSection } from "@/features/usage/components/usage-section";
import { McpSection } from "@/features/mcp/components/mcp-section";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";

import { refreshAvailableModels } from "../hooks/use-ai-settings";
import { matchesSettingsQuery } from "../lib/settings-search";
import { useAppearance } from "../store/use-appearance";
import {
  useSettingsDialog,
  type SettingsSection,
} from "../store/use-settings-dialog";
import { AboutSection } from "./about-section";
import { AccountSection } from "./account-section";
import { AgentSection } from "./agent-section";
import { AppearanceSection } from "./appearance-section";
import { EditorSection } from "./editor-section";
import { LocalModelsSection } from "./local-models-section";
import { ModelsSection } from "./models-section";
import { ProvidersSection } from "./providers-section";
import { SettingsQueryContext } from "./settings-row";
import { ShortcutsSection } from "./shortcuts-section";

const DESCRIPTION =
  "Appearance, editor, shortcuts, providers, models, the agent, your account and usage.";

interface SectionInfo {
  id: SettingsSection;
  label: string;
  description: string;
  icon: LucideIcon;
  /** Extra words the nav search matches. */
  keywords: string;
  Component: () => React.ReactNode;
}

const GROUPS: { label: string; sections: SectionInfo[] }[] = [
  {
    label: "General",
    sections: [
      {
        id: "appearance",
        label: "Appearance",
        description: "Colour theme, contrast, file icons, fonts and motion.",
        icon: SunMoonIcon,
        keywords:
          "theme color colour dark light system sync os high contrast accessibility icons file icons font family interface editor terminal ligatures line height size zoom motion animation reduce",
        Component: AppearanceSection,
      },
      {
        id: "editor",
        label: "Editor",
        description: "Font, indentation and display, saved in this browser.",
        icon: SquareCodeIcon,
        keywords:
          "font size tab word wrap minimap line numbers delay ai off disable copilot agent autocomplete quick edit plain editor",
        Component: EditorSection,
      },
      {
        id: "shortcuts",
        label: "Keyboard shortcuts",
        description: "Every key binding. Click one to record new keys.",
        icon: KeyboardIcon,
        keywords: "keybindings keys hotkeys",
        Component: ShortcutsSection,
      },
    ],
  },
  {
    label: "Agents",
    sections: [
      {
        id: "providers",
        label: "Providers",
        description: "Keys, connection status and the models each enables.",
        icon: KeyRoundIcon,
        keywords:
          "api key keys openai anthropic claude gemini grok xai groq openrouter mistral ollama byok personal check figma design vercel netlify deploy token",
        Component: ProvidersSection,
      },
      {
        id: "models",
        label: "Models",
        description: "Which model the agent and autocomplete use.",
        icon: CpuIcon,
        keywords: "chat autocomplete completion default model picker favorites",
        Component: ModelsSection,
      },
      {
        id: "local",
        label: "Local models",
        description: "Run models on your machine with Ollama.",
        icon: HardDriveIcon,
        keywords: "ollama tunnel offline refresh free local",
        Component: LocalModelsSection,
      },
      {
        id: "agent",
        label: "Agent",
        description: "Default mode, commands, my rules and project rules.",
        icon: BotIcon,
        keywords:
          "mode ask plan rules my rules memory instructions agents.md max steps commands run ask before approval approve allow list auto notify notifications finished desktop slack discord webhook",
        Component: AgentSection,
      },
      {
        id: "mcp",
        label: "MCP servers",
        description:
          "Outside tools for the agent: GitHub, Linear, docs. Flint connects to them from its server, never from your browser.",
        icon: PlugIcon,
        keywords:
          "mcp model context protocol tools servers github linear context7 integrations connectors",
        Component: McpSection,
      },
    ],
  },
  {
    label: "Account",
    sections: [
      {
        id: "account",
        label: "Account",
        description: "Profile, limits and your data.",
        icon: CircleUserIcon,
        keywords:
          "profile export delete account projects data zip storage limit quota space erase",
        Component: AccountSection,
      },
      {
        id: "usage",
        label: "Usage",
        description: "Tokens, estimated cost and your monthly budget.",
        icon: ChartColumnIcon,
        keywords:
          "cost spend tokens billing budget monthly limit price runs expensive",
        Component: UsageSection,
      },
      {
        id: "about",
        label: "About",
        description: "Version, license and this server.",
        icon: InfoIcon,
        keywords: "version license mit github local mode server",
        Component: AboutSection,
      },
    ],
  },
];

/** "Providers" → "providers", but "MCP servers" stays as is. */
const inSentence = (label: string) =>
  /^[A-Z][a-z]/.test(label) ? label[0].toLowerCase() + label.slice(1) : label;

const SECTIONS = GROUPS.flatMap((group) => group.sections);

const useSection = () => {
  const section = useSettingsDialog((state) => state.section);
  const setSection = useSettingsDialog((state) => state.setSection);
  const current = SECTIONS.find(({ id }) => id === section) ?? SECTIONS[0];
  return { current, setSection };
};

const isEditableTarget = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

/** The nav's search box; "/" focuses it from anywhere in settings. */
const NavSearch = ({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) => {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "/" || isEditableTarget(event.target)) return;
      if (event.defaultPrevented || event.metaKey || event.ctrlKey) return;
      // A confirmation or dialog opened over settings owns the keyboard:
      // portals append in order, so the last one is the topmost.
      const open = document.querySelectorAll(
        '[role="dialog"], [role="alertdialog"]',
      );
      const top = open[open.length - 1];
      if (top && !(ref.current && top.contains(ref.current))) return;
      event.preventDefault();
      ref.current?.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div className="relative">
      <SearchIcon
        aria-hidden
        className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 stroke-[1.5]"
      />
      <input
        ref={ref}
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (isComposingKey(event.nativeEvent)) return;
          if (event.key === "Escape" && value) {
            event.stopPropagation();
            onChange("");
          }
        }}
        placeholder="Search"
        aria-label="Search settings"
        aria-keyshortcuts="/"
        className="bg-background placeholder:text-muted-foreground focus-visible:border-ring h-8 w-full rounded-md border pr-8 pl-8 text-[13px] outline-none pointer-coarse:h-10 [&::-webkit-search-cancel-button]:hidden"
      />
      {value ? (
        <button
          type="button"
          title="Clear search"
          aria-label="Clear search"
          onClick={() => {
            onChange("");
            ref.current?.focus();
          }}
          className="text-muted-foreground hover:text-foreground focus-visible:outline-ring absolute top-1/2 right-1 flex size-6 -translate-y-1/2 items-center justify-center rounded-sm focus-visible:outline-2 pointer-coarse:size-8"
        >
          <XIcon aria-hidden className="size-3.5 stroke-[1.5]" />
        </button>
      ) : (
        <Kbd className="pointer-events-none absolute top-1/2 right-1.5 -translate-y-1/2 pointer-coarse:hidden">
          /
        </Kbd>
      )}
    </div>
  );
};

/**
 * Esc first reverts a live theme preview, then clears a non-empty settings
 * search or leaves a form that handles it itself (`data-own-escape`), and
 * only then closes the dialog.
 */
const keepOpenWhileClearingSearch = (event: KeyboardEvent) => {
  const appearance = useAppearance.getState();
  if (appearance.previewTheme) {
    appearance.setPreviewTheme(null);
    event.preventDefault();
    // Only the preview goes on this press; the search box keeps its text.
    event.stopPropagation();
    return;
  }
  const target = document.activeElement;
  if (target?.closest("[data-own-escape]")) {
    event.preventDefault();
    return;
  }
  if (
    target instanceof HTMLInputElement &&
    target.type === "search" &&
    target.value
  ) {
    event.preventDefault();
  }
};

const filterGroups = (query: string) => {
  if (!query.trim()) return GROUPS;
  return GROUPS.map((group) => ({
    ...group,
    sections: group.sections.filter((section) =>
      matchesSettingsQuery(
        `${section.label} ${section.description} ${section.keywords} ${group.label}`,
        query,
      ),
    ),
  })).filter((group) => group.sections.length > 0);
};

const useFilteredGroups = (query: string) =>
  useMemo(() => filterGroups(query), [query]);

/**
 * While searching, opens the first matching section when the open one
 * doesn't match, so the result shows without a click.
 */
const useJumpToMatch = (query: string) => {
  const { current, setSection } = useSection();
  useEffect(() => {
    // Typing in the search never moves away from a form with edits.
    if (!query.trim() || hasUnsavedChanges("settings")) return;
    const matches = filterGroups(query).flatMap((group) => group.sections);
    if (matches.length > 0 && !matches.some(({ id }) => id === current.id)) {
      setSection(matches[0].id);
    }
  }, [query, current.id, setSection]);
};

/** Grouped section list. Desktop: the open one sits on a filled row. Mobile: rows with chevrons. */
const SectionNav = ({
  query,
  onPick,
  mobile = false,
}: {
  query: string;
  onPick?: () => void;
  mobile?: boolean;
}) => {
  const { current, setSection } = useSection();
  const groups = useFilteredGroups(query);

  if (groups.length === 0) {
    return (
      <p className="text-muted-foreground px-2.5 py-2 text-[13px]">
        Nothing matches “{query}”.
      </p>
    );
  }

  return (
    <nav aria-label="Settings sections" className="flex flex-col gap-4">
      {groups.map((group) => (
        <div key={group.label} className="flex flex-col gap-0.5">
          <h3 className="text-faint-foreground px-2.5 pb-1 text-xs font-medium">
            {group.label}
          </h3>
          {group.sections.map(({ id, label, icon: Icon }) => {
            const active = !mobile && id === current.id;
            return (
              <button
                key={id}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => {
                  if (active) return;
                  leaveUnsaved("settings", () => {
                    setSection(id);
                    onPick?.();
                  });
                }}
                className={cn(
                  "focus-visible:outline-ring group flex items-center gap-2.5 rounded-md px-2.5 text-left text-[13px] transition-colors duration-(--duration-fast) focus-visible:outline-2 focus-visible:-outline-offset-2",
                  mobile ? "h-11" : "h-8",
                  active
                    ? "bg-muted text-foreground"
                    : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                )}
              >
                <Icon
                  aria-hidden
                  className={cn(
                    "size-4 shrink-0 stroke-[1.5]",
                    active
                      ? "text-foreground"
                      : "text-muted-foreground group-hover:text-foreground",
                  )}
                />
                <span className="flex-1 truncate">{label}</span>
                {mobile && (
                  <ChevronRightIcon
                    aria-hidden
                    className="text-faint-foreground size-4 stroke-[1.5]"
                  />
                )}
              </button>
            );
          })}
        </div>
      ))}
    </nav>
  );
};

const JumpToMatch = ({ query }: { query: string }) => {
  useJumpToMatch(query);
  return null;
};

const CloseButton = () => (
  <Tooltip>
    <TooltipTrigger asChild>
      <DialogClose asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Close settings"
          className="text-muted-foreground hover:text-foreground"
        >
          <XIcon className="size-4 stroke-[1.5]" />
        </Button>
      </DialogClose>
    </TooltipTrigger>
    <TooltipContent className="flex items-center gap-2">
      Close <Kbd>Esc</Kbd>
    </TooltipContent>
  </Tooltip>
);

/** "Settings / Providers" with the section's one-line description under it. */
const SectionBody = ({
  header,
  query = "",
}: {
  header: React.ReactNode;
  query?: string;
}) => {
  const { current } = useSection();
  const { Component } = current;
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [current.id]);

  // Bring the first matching setting into view once the rows have rendered.
  useEffect(() => {
    if (!query.trim()) return;
    const frame = requestAnimationFrame(() => {
      scrollRef.current
        ?.querySelector("[data-search-match]")
        ?.scrollIntoView({ block: "nearest" });
    });
    return () => cancelAnimationFrame(frame);
  }, [query, current.id]);

  return (
    <SettingsQueryContext.Provider value={query}>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {header}
        <div
          ref={scrollRef}
          className="@container min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-4 pb-10 md:px-8 md:pt-5 xl:px-10"
        >
          <p className="text-muted-foreground mb-5 text-[13px]">
            {current.description}
          </p>
          <SectionErrorBoundary
            label={inSentence(current.label)}
            resetKey={current.id}
            className="py-16"
          >
            <Component key={current.id} />
          </SectionErrorBoundary>
        </div>
      </div>
    </SettingsQueryContext.Provider>
  );
};

const DesktopHeader = () => {
  const { current } = useSection();
  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b pr-2 pl-8">
      <nav aria-label="Breadcrumb" className="min-w-0 flex-1">
        <ol className="flex items-center gap-2 text-[13px]">
          <li className="text-muted-foreground">Settings</li>
          <li aria-hidden className="text-faint-foreground">
            /
          </li>
          <li aria-current="page" className="min-w-0">
            <h3 className="truncate font-medium">{current.label}</h3>
          </li>
        </ol>
      </nav>
      <CloseButton />
    </header>
  );
};

const MobileSettings = ({
  query,
  setQuery,
  onClose,
}: {
  query: string;
  setQuery: (query: string) => void;
  onClose: () => void;
}) => {
  const { current } = useSection();
  const view = useSettingsDialog((state) => state.mobileView);
  const setView = useSettingsDialog((state) => state.setMobileView);

  if (view === "list") {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <header className="flex h-12 shrink-0 items-center justify-between border-b pr-2 pl-4">
          <h2 className="font-display text-base font-semibold">Settings</h2>
          <IconButton
            size="icon"
            label="Close settings"
            onClick={onClose}
            className="size-10"
          >
            <XIcon className="size-4 stroke-[1.5]" />
          </IconButton>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pt-3 pb-8">
          <div className="mb-4 px-1">
            <NavSearch value={query} onChange={setQuery} />
          </div>
          <SectionNav query={query} mobile onPick={() => setView("detail")} />
        </div>
      </div>
    );
  }

  return (
    <SectionBody
      query={query}
      header={
        <header className="flex h-12 shrink-0 items-center gap-1 border-b pr-2 pl-1">
          <Button
            variant="ghost"
            onClick={() => leaveUnsaved("settings", () => setView("list"))}
            className="text-muted-foreground h-10 gap-1 px-2"
          >
            <ChevronLeftIcon className="size-4 stroke-[1.5]" />
            Settings
          </Button>
          <h2 className="min-w-0 flex-1 truncate text-center text-[13px] font-medium">
            {current.label}
          </h2>
          <IconButton
            size="icon"
            label="Close settings"
            onClick={onClose}
            className="size-10"
          >
            <XIcon className="size-4 stroke-[1.5]" />
          </IconButton>
        </header>
      }
    />
  );
};

/** Settings, controlled by `useSettingsDialog`. A two-pane dialog on desktop; a full-height sheet with back navigation on mobile. */
export const SettingsDialog = () => {
  const isOpen = useSettingsDialog((state) => state.isOpen);
  const setOpen = useSettingsDialog((state) => state.setOpen);
  const isMobile = useIsMobile();
  const [query, setQuery] = useState("");
  const sheet = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isOpen) void refreshAvailableModels();
    // Closing never keeps a theme that was only being previewed.
    else useAppearance.getState().setPreviewTheme(null);
  }, [isOpen]);

  // Each visit starts with an empty search; the query lives here so it also
  // survives the dialog/drawer swap when the window is resized.
  const close = () =>
    leaveUnsaved("settings", () => {
      setOpen(false);
      setQuery("");
    });
  const handleOpenChange = (open: boolean) => {
    if (open) setOpen(true);
    else close();
  };

  if (isMobile) {
    return (
      <Drawer
        open={isOpen}
        onOpenChange={(open) => {
          handleOpenChange(open);
          // Pulled down while a form has edits: back up, with the question.
          if (!open && useSettingsDialog.getState().isOpen) {
            sheet.current?.style.setProperty("transform", "none");
          }
        }}
      >
        <DrawerContent
          ref={sheet}
          onEscapeKeyDown={keepOpenWhileClearingSearch}
          className="bg-background h-[96dvh] max-h-[96dvh]!"
        >
          <DrawerTitle className="sr-only">Settings</DrawerTitle>
          <DrawerDescription className="sr-only">
            {DESCRIPTION}
          </DrawerDescription>
          {isOpen && (
            <MobileSettings query={query} setQuery={setQuery} onClose={close} />
          )}
        </DrawerContent>
      </Drawer>
    );
  }

  return (
    <Dialog open={isOpen} onOpenChange={handleOpenChange}>
      <DialogContent
        showCloseButton={false}
        onEscapeKeyDown={keepOpenWhileClearingSearch}
        className="bg-background flex h-[min(860px,calc(100dvh-4rem))] w-[calc(100vw-4rem)] max-w-300 gap-0 overflow-hidden p-0 sm:max-w-300"
      >
        <DialogTitle className="sr-only">Settings</DialogTitle>
        <DialogDescription className="sr-only">{DESCRIPTION}</DialogDescription>
        <aside className="bg-sidebar flex w-52 shrink-0 flex-col gap-4 overflow-y-auto border-r p-3 lg:w-60">
          <NavSearch value={query} onChange={setQuery} />
          <SectionNav query={query} />
          <JumpToMatch query={query} />
        </aside>
        <SectionBody query={query} header={<DesktopHeader />} />
      </DialogContent>
    </Dialog>
  );
};
