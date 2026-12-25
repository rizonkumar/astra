"use client";

import { useConvex, usePaginatedQuery } from "convex/react";
import {
  CalendarClockIcon,
  CodeXmlIcon,
  DatabaseIcon,
  DownloadIcon,
  FileDiffIcon,
  FolderIcon,
  GitPullRequestIcon,
  KeyRoundIcon,
  PackageIcon,
  LayoutGridIcon,
  MessageSquareTextIcon,
  MessagesSquareIcon,
  PaletteIcon,
  PanelLeftIcon,
  PanelRightIcon,
  RocketIcon,
  SettingsIcon,
  SquarePenIcon,
  SquareStackIcon,
  UsersIcon,
  type LucideIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "@/components/ui/command";
import { openDatabaseDialog } from "@/features/database/store/use-database-dialog";
import { openDeployDialog } from "@/features/deploy/store/use-deploy-dialog";
import { openEnvDialog } from "@/features/env/store/use-env-dialog";
import { openPackagesDialog } from "@/features/packages/store/use-packages-dialog";
import { downloadZipWithToast } from "@/features/folder-sync/lib/download-zip";
import { useProjectAccess } from "@/features/members/hooks/use-project-access";
import { openPeopleDialog } from "@/features/members/store/use-people-dialog";
import { openSchedulesDialog } from "@/features/schedules/store/use-schedules-dialog";
import { requestPullPicker } from "@/features/pull-review/store/use-pull-picker";
import { openThemePicker } from "@/features/settings/store/use-appearance";
import { openSettings } from "@/features/settings/store/use-settings-dialog";
import { CommandKbd } from "@/features/workbench/components/keybinding-kbd";
import {
  rankCommands,
  splitRecent,
} from "@/features/workbench/lib/recent-first";
import {
  getRecentCommands,
  rememberCommand,
} from "@/features/workbench/store/use-recent-commands";
import { useProjectPins } from "@/features/projects/hooks/use-project-pins";
import { pinnedFirst } from "@/features/projects/lib/pinned-first";
import { keepMovedFocus } from "@/lib/keep-moved-focus";
import { DASHBOARD_HREF } from "@/lib/routes";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { useNavSummary } from "../hooks/use-nav-summary";
import { useThreadDetails } from "../hooks/use-thread-details";
import { useThreadSearch } from "../hooks/use-thread-search";
import { noMatchText, PARTIAL_MATCHES_TEXT } from "../lib/search-text";
import { matchesQuery, startsWithQuery } from "../lib/palette";
import { focusNewThread } from "../lib/focus-new-thread";
import { agentHref, editorHref } from "../lib/routes";
import { openOverview, useAgentUiStore } from "../store/use-agent-ui-store";
import { SearchSnippetText } from "./search-snippet";
import { RowTitle } from "./sidebar/primitives";

/** Rows per group before anything is typed, and while searching. */
const RECENT = 5;
const FOUND = 8;

interface PaletteAction {
  /** Also what a recently used command is remembered by. */
  label: string;
  icon: LucideIcon;
  run: () => void;
  /** A keybinding command whose keys show beside it. */
  command?: string;
  keywords?: string;
}

const labelOf = (action: PaletteAction) => action.label;

interface AgentPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: Id<"projects"> | null;
  threadId: Id<"conversations"> | null;
  isDesktop: boolean;
}

const PaletteBody = ({
  close,
  projectId,
  threadId,
  isDesktop,
}: Omit<AgentPaletteProps, "open" | "onOpenChange"> & {
  close: (then: () => void) => void;
}) => {
  const router = useRouter();
  const convex = useConvex();
  const [query, setQuery] = useState("");
  const typed = query.trim();
  const [recent] = useState(() => getRecentCommands("agent"));
  const { pins } = useProjectPins();
  const { projects, board, newThreadProject, newThreadHref } =
    useNavSummary(projectId);
  const { isOwner, canReviewPulls } = useProjectAccess(projectId);
  const project = projects?.find(({ _id }) => _id === projectId);
  const threads = usePaginatedQuery(
    api.conversations.listMine,
    {},
    { initialNumItems: 100 },
  );
  const said = useThreadSearch(query);

  const actions = useMemo(() => {
    const go = (href: string) => () => router.push(href);
    const list: PaletteAction[] = [];
    if (newThreadProject) {
      list.push({
        label: "New thread",
        icon: SquarePenIcon,
        command: "agentLayout.newThread",
        run: () => {
          router.push(newThreadHref);
          focusNewThread(newThreadHref);
        },
      });
    }
    list.push(
      {
        label: "Board",
        icon: LayoutGridIcon,
        keywords: "all threads list",
        run: go("/agent"),
      },
      {
        label: "Review changes",
        icon: FileDiffIcon,
        keywords: "diff waiting",
        run: () =>
          threadId
            ? openOverview("changes", isDesktop)
            : router.push("/agent?status=review"),
      },
      {
        label: "Toggle sidebar",
        icon: PanelLeftIcon,
        command: "agentLayout.toggleSidebar",
        run: () => {
          const store = useAgentUiStore.getState();
          if (isDesktop) store.setSidebarOpen(!store.sidebarOpen);
          else store.setMobileSidebarOpen(!store.mobileSidebarOpen);
        },
      },
    );
    if (project) {
      const { _id, name } = project;
      list.push(
        {
          label: "Toggle Overview panel",
          icon: PanelRightIcon,
          command: "agentLayout.toggleOverview",
          run: () => {
            const store = useAgentUiStore.getState();
            if (isDesktop) store.setOverviewOpen(!store.overviewOpen);
            else store.setMobileOverviewOpen(!store.mobileOverviewOpen);
          },
        },
        {
          label: "Open in Editor",
          icon: CodeXmlIcon,
          run: go(editorHref(_id, { thread: threadId ?? undefined })),
        },
        {
          label: "People…",
          icon: UsersIcon,
          keywords: "share invite members",
          run: () => openPeopleDialog(_id),
        },
      );
      if (canReviewPulls) {
        list.push({
          label: "Review a pull request…",
          icon: GitPullRequestIcon,
          keywords: "github pr comments code review",
          run: () => {
            requestPullPicker(_id);
            router.push(agentHref(_id));
          },
        });
      }
      list.push({
        label: "Packages…",
        icon: PackageIcon,
        keywords: "npm dependencies package.json install update",
        run: () => openPackagesDialog(_id),
      });
      if (isOwner) {
        list.push(
          {
            label: "Deploy…",
            icon: RocketIcon,
            keywords: "publish hosting",
            run: () => openDeployDialog(_id),
          },
          {
            label: "Environment variables…",
            icon: KeyRoundIcon,
            keywords: "env secrets",
            run: () => openEnvDialog(_id),
          },
          {
            label: "Database…",
            icon: DatabaseIcon,
            run: () => openDatabaseDialog(_id),
          },
          {
            label: "Scheduled tasks…",
            icon: CalendarClockIcon,
            keywords: "schedules cron",
            run: () => openSchedulesDialog(_id),
          },
        );
      }
      list.push({
        label: "Download as zip",
        icon: DownloadIcon,
        keywords: "export",
        run: () => void downloadZipWithToast(convex, _id, name),
      });
    }
    list.push(
      {
        label: "Settings",
        icon: SettingsIcon,
        command: "workbench.settings",
        keywords: "preferences models keys",
        run: () => openSettings(),
      },
      {
        label: "Colour theme…",
        icon: PaletteIcon,
        keywords: "color dark light appearance",
        run: openThemePicker,
      },
      {
        label: "All projects",
        icon: SquareStackIcon,
        keywords: "dashboard home",
        run: go(DASHBOARD_HREF),
      },
    );
    return list;
  }, [
    router,
    convex,
    newThreadProject,
    newThreadHref,
    threadId,
    isDesktop,
    project,
    isOwner,
    canReviewPulls,
  ]);

  const names = new Map((projects ?? []).map((p) => [p._id, p.name]));
  const limit = typed ? FOUND : RECENT;
  const { used, others } = splitRecent(actions, labelOf, recent);
  // A name that begins with what was typed, then the ones used last.
  const foundActions = rankCommands(
    actions,
    ({ label, keywords = "" }) =>
      startsWithQuery(typed, label)
        ? 2
        : Number(matchesQuery(typed, label, keywords)),
    labelOf,
    recent,
  );
  const shownThreads = threads.results
    .filter(
      (thread) =>
        thread.archivedAt === null &&
        matchesQuery(typed, thread.title, names.get(thread.projectId) ?? ""),
    )
    .slice(0, limit);
  const boardById = useMemo(
    () => new Map((board ?? []).map((thread) => [thread._id, thread])),
    [board],
  );
  const details = useThreadDetails(shownThreads, boardById);
  const shownProjects = pinnedFirst(projects ?? [], pins)
    .filter(({ name }) => matchesQuery(typed, name))
    .slice(0, limit);
  // "board" means the Board more than a thread about a dashboard.
  const commandsFirst =
    foundActions.some(({ label }) => startsWithQuery(typed, label)) &&
    ![
      ...shownThreads.map(({ title }) => title),
      ...shownProjects.map(({ name }) => name),
    ].some((name) => startsWithQuery(typed, name));
  const foundCommands = typed && (
    <ActionGroup heading="Commands" actions={foundActions} close={close} />
  );
  const nothing =
    foundActions.length +
      shownThreads.length +
      shownProjects.length +
      said.results.length ===
    0;

  return (
    <>
      <CommandInput
        value={query}
        onValueChange={setQuery}
        placeholder="Search threads, projects and commands…"
        aria-label="Search threads, projects and commands"
      />
      <CommandList className="max-h-[min(26rem,60dvh)]">
        {nothing && !said.loading && (
          <CommandEmpty className="text-muted-foreground px-4 py-8 text-center text-[13px]">
            {noMatchText(typed, said.partial)}
          </CommandEmpty>
        )}
        {/* Commands first until something is typed, then what was found. */}
        {!typed && (
          <>
            <ActionGroup heading="Recently used" actions={used} close={close} />
            <ActionGroup heading="Commands" actions={others} close={close} />
          </>
        )}
        {commandsFirst && foundCommands}
        {shownThreads.length > 0 && (
          <CommandGroup heading={typed ? "Threads" : "Recent threads"}>
            {shownThreads.map((thread) => (
              <CommandItem
                key={thread._id}
                value={`thread ${thread._id}`}
                onSelect={() =>
                  close(() =>
                    router.push(
                      agentHref(thread.projectId, { thread: thread._id }),
                    ),
                  )
                }
              >
                <MessagesSquareIcon />
                <RowTitle detail={details.get(thread._id)} className="flex-1">
                  {thread.title}
                </RowTitle>
                <span className="text-faint-foreground max-w-[35%] truncate text-[11.5px]">
                  {names.get(thread.projectId)}
                </span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {shownProjects.length > 0 && (
          <CommandGroup heading="Projects">
            {shownProjects.map((item) => (
              <CommandItem
                key={item._id}
                value={`project ${item._id}`}
                onSelect={() => close(() => router.push(agentHref(item._id)))}
              >
                <FolderIcon />
                <span className="min-w-0 flex-1 truncate">{item.name}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {!commandsFirst && foundCommands}
        {said.results.length > 0 && (
          <CommandGroup heading="In messages">
            {said.results.map((match) => (
              <CommandItem
                key={match.messageId}
                value={`message ${match.messageId}`}
                className="h-auto! items-start py-1.5"
                onSelect={() =>
                  close(() =>
                    router.push(
                      agentHref(match.projectId, {
                        thread: match.conversationId,
                        message: match.messageId,
                      }),
                    ),
                  )
                }
              >
                <MessageSquareTextIcon className="mt-0.5" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate">
                    {match.title}
                    <span className="text-faint-foreground">
                      {" "}
                      · {match.projectName}
                    </span>
                  </span>
                  <span className="text-muted-foreground line-clamp-2 text-[11.5px] break-words">
                    <SearchSnippetText {...match.snippet} />
                  </span>
                </span>
              </CommandItem>
            ))}
            {said.partial && (
              <p className="text-faint-foreground px-2 py-1 text-[11.5px]">
                {PARTIAL_MATCHES_TEXT}
              </p>
            )}
          </CommandGroup>
        )}
        {typed && threads.status !== "Exhausted" && (
          <CommandGroup>
            <CommandItem
              value="older threads"
              disabled={threads.status !== "CanLoadMore"}
              onSelect={() => threads.loadMore(100)}
            >
              <MessagesSquareIcon />
              {threads.status === "CanLoadMore"
                ? "Search older thread titles"
                : "Loading…"}
            </CommandItem>
          </CommandGroup>
        )}
        {said.loading && (
          <p
            role="status"
            className="text-faint-foreground px-3.5 py-2 text-xs"
          >
            Searching messages…
          </p>
        )}
      </CommandList>
    </>
  );
};

const ActionGroup = ({
  heading,
  actions,
  close,
}: {
  heading: string;
  actions: PaletteAction[];
  close: (then: () => void) => void;
}) =>
  actions.length > 0 && (
    <CommandGroup heading={heading}>
      {actions.map(({ label, icon: Icon, run, command }) => (
        <CommandItem
          key={label}
          value={`command ${label}`}
          onSelect={() =>
            close(() => {
              rememberCommand("agent", label);
              run();
            })
          }
        >
          <Icon />
          <span className="truncate">{label}</span>
          {command && (
            <CommandShortcut className="hidden pointer-fine:inline">
              <CommandKbd id={command} />
            </CommandShortcut>
          )}
        </CommandItem>
      ))}
    </CommandGroup>
  );

/**
 * ⌘K in the Agent layout: find a thread, project or something that was said,
 * or run a command.
 */
export const AgentPalette = ({
  open,
  onOpenChange,
  ...props
}: AgentPaletteProps) => (
  <CommandDialog
    open={open}
    onOpenChange={onOpenChange}
    shouldFilter={false}
    title="Command palette"
    description="Search threads and projects, or run a command"
    onCloseAutoFocus={keepMovedFocus}
  >
    <PaletteBody
      {...props}
      close={(then) => {
        onOpenChange(false);
        // After the dialog is gone, so what opens next keeps the focus.
        setTimeout(then, 0);
      }}
    />
  </CommandDialog>
);
