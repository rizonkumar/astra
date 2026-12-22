"use client";

import { formatDistanceToNowStrict } from "date-fns";
import { useMutation, useQuery } from "convex/react";
import {
  CheckIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PlusIcon,
  Trash2Icon,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { AiOffNotice } from "@/features/settings/components/ai-off-notice";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Doc, Id } from "../../../../convex/_generated/dataModel";
import {
  MAX_AGENT_TOOLS,
  MAX_MCP_TOOLS,
  MCP_PAUSE_AFTER_FAILED_RUNS,
} from "../../../../convex/lib/mcp";
import type { PublicMcpServer } from "../../../../convex/mcp";
import { MCP_PRESETS, type McpPresetId } from "../lib/presets";
import { busiestProject } from "../lib/cap";
import { McpServerForm, ScopeField } from "./mcp-server-form";
import { McpServerIcon } from "./mcp-server-icon";

type TestResult =
  | {
      ok: true;
      ms: number;
      tools: { name: string }[];
    }
  | { ok: false; error: string };

/** Runs "Test connection"; the tool list itself arrives through Convex. */
const testServer = async (serverId: Id<"mcpServers">): Promise<TestResult> => {
  try {
    const response = await fetch("/api/settings/mcp/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ serverId }),
    });
    const body = (await response.json().catch(() => null)) as
      (TestResult & { error?: string }) | null;
    if (!response.ok || !body) {
      return { ok: false, error: body?.error ?? "The test didn't finish." };
    }
    return body;
  } catch {
    return {
      ok: false,
      error: "The test didn't finish. Check your connection and retry.",
    };
  }
};

const activeTools = (server: PublicMcpServer) =>
  (server.tools ?? []).filter(
    (tool) => !server.disabledTools.includes(tool.name),
  );

const Status = ({ server }: { server: PublicMcpServer }) => {
  if (!server.enabled) {
    return <span className="text-faint-foreground">Off</span>;
  }
  if (server.paused || server.lastError) {
    return (
      <span className="flex min-w-0 items-center gap-1">
        <CircleAlertIcon aria-hidden className="text-warning size-3 shrink-0" />
        <span className="truncate">
          {server.paused ? "Paused, not reachable" : "Can’t connect"}
        </span>
      </span>
    );
  }
  if (!server.tools) {
    return <span className="text-faint-foreground">Not tested yet</span>;
  }
  const on = activeTools(server).length;
  const total = server.tools.length;
  return (
    <span className="tabular-nums">
      {on === total ? `${total} tools` : `${on} of ${total} tools on`}
      {server.lastCheckedAt && (
        <span className="text-faint-foreground">
          {" "}
          · checked{" "}
          {formatDistanceToNowStrict(server.lastCheckedAt, {
            addSuffix: true,
          })}
        </span>
      )}
    </span>
  );
};

const ServerCard = ({
  server,
  projects,
  testing,
  result,
  onTest,
  onEdit,
}: {
  server: PublicMcpServer;
  projects: Doc<"projects">[] | undefined;
  testing: boolean;
  result: TestResult | undefined;
  onTest: () => void;
  onEdit: () => void;
}) => {
  const [open, setOpen] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const setEnabled = useMutation(api.mcp.setEnabled);
  const setAsk = useMutation(api.mcp.setAskBeforeRunning);
  const setTool = useMutation(api.mcp.setToolEnabled);
  const setScope = useMutation(api.mcp.setScope);
  /** The projects as ticked here, ahead of what is saved. */
  const [scopeDraft, setScopeDraft] = useState<Pick<
    PublicMcpServer,
    "scope" | "projectIds"
  > | null>(null);
  const { scope, projectIds } = scopeDraft ?? server;
  const setUseLocal = useMutation(api.mcp.setUseWithLocalModels);
  const remove = useMutation(api.mcp.remove);

  const fail = (message: string) => () => toast.error(message);

  const tools = server.tools ?? [];
  const bodyId = `mcp-server-${server._id}`;

  let resultTone = "bg-warning/10 text-foreground"; // From an agent run: worth knowing, not an alarm.
  if (result?.ok) resultTone = "bg-muted/50 text-muted-foreground";
  else if (result) resultTone = "bg-destructive/10 text-foreground";

  return (
    <li className="bg-card edge-paper flex min-w-0 flex-col rounded-lg">
      <div className="flex min-h-14 min-w-0 items-center gap-3 py-2 pr-3 pl-2">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setOpen(!open)}
          className="group/row hover:bg-muted/50 focus-visible:outline-ring flex min-w-0 flex-1 items-center gap-3 rounded-md px-2 py-1.5 text-left transition-colors duration-(--duration-fast) focus-visible:outline-2"
        >
          <span
            className={cn(
              "bg-muted/70 flex size-8 shrink-0 items-center justify-center rounded-md",
              !server.enabled && "opacity-50",
            )}
          >
            <McpServerIcon preset={server.preset} />
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="flex min-w-0 items-center gap-2">
              <span className="truncate text-[13px] font-medium">
                {server.name}
              </span>
              {server.scope === "projects" && (
                <span className="label-micro text-faint-foreground shrink-0">
                  {server.projectIds.length}{" "}
                  {server.projectIds.length === 1 ? "project" : "projects"}
                </span>
              )}
            </span>
            <span
              className="text-muted-foreground flex min-w-0 items-center gap-1.5 text-xs"
              title={server.url}
            >
              <Status server={server} />
            </span>
          </span>
          <ChevronRightIcon
            aria-hidden
            className={cn(
              "text-faint-foreground size-4 shrink-0 stroke-[1.5] transition-transform duration-(--duration-fast)",
              open && "rotate-90",
            )}
          />
        </button>
        {server.paused && server.enabled && (
          <Button
            variant="ghost"
            size="sm"
            onClick={onTest}
            disabled={testing}
            aria-label={`Retry ${server.name}`}
            className="text-muted-foreground hover:text-foreground shrink-0"
          >
            {testing && <Spinner className="size-3.5" />}
            Retry
          </Button>
        )}
        <Switch
          checked={server.enabled}
          aria-label={`Use ${server.name}`}
          onCheckedChange={(enabled) =>
            setEnabled({ serverId: server._id, enabled }).catch(
              fail("Couldn't change the server."),
            )
          }
        />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`More for ${server.name}`}
            >
              <MoreHorizontalIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={onEdit}>
              <PencilIcon />
              Edit
            </DropdownMenuItem>
            <DropdownMenuItem
              variant="destructive"
              onSelect={() => setConfirmRemove(true)}
            >
              <Trash2Icon />
              Remove
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {open && (
        <div
          id={bodyId}
          className="border-border/70 flex min-w-0 flex-col gap-4 border-t px-4 py-3"
        >
          <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <code
              className="text-muted-foreground min-w-0 truncate font-mono text-xs"
              title={server.url}
            >
              {server.transport === "sse" ? "SSE · " : ""}
              {server.url}
            </code>
            <Button
              variant="outline"
              size="sm"
              onClick={onTest}
              disabled={testing}
              className="self-start"
            >
              {testing && <Spinner className="size-3.5" />}
              {testing ? "Testing…" : "Test connection"}
            </Button>
          </div>

          {(result || server.lastError) && !testing && (
            <p
              role="status"
              className={cn(
                "flex items-start gap-1.5 rounded-md px-2.5 py-2 text-xs leading-relaxed",
                resultTone,
              )}
            >
              {result?.ok ? (
                <>
                  <CheckIcon
                    aria-hidden
                    className="text-success mt-px size-3.5 shrink-0"
                  />
                  <span>
                    Connected · {result.tools.length}{" "}
                    {result.tools.length === 1 ? "tool" : "tools"}
                    <span className="text-faint-foreground tabular-nums">
                      {" "}
                      · {result.ms}ms
                    </span>
                  </span>
                </>
              ) : (
                <>
                  <CircleAlertIcon
                    aria-hidden
                    className={cn(
                      "mt-px size-3.5 shrink-0",
                      result ? "text-destructive" : "text-warning",
                    )}
                  />
                  <span className="min-w-0 break-words">
                    {result && !result.ok ? result.error : server.lastError}
                    {server.paused && (
                      <span className="text-muted-foreground block">
                        Paused after {MCP_PAUSE_AFTER_FAILED_RUNS} runs in a row
                        couldn’t reach it. Runs skip it until a test connects.
                      </span>
                    )}
                  </span>
                </>
              )}
            </p>
          )}

          <div className="flex items-start justify-between gap-4">
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="text-[13px] font-medium">
                Ask before running
              </span>
              <span className="text-muted-foreground text-xs leading-relaxed">
                Approve each call to a tool that can change things. Tools the
                server marks read-only run without asking.
              </span>
            </div>
            <Switch
              checked={server.askBeforeRunning}
              aria-label={`Ask before running tools from ${server.name}`}
              onCheckedChange={(ask) =>
                setAsk({ serverId: server._id, ask }).catch(
                  fail("Couldn't change approvals."),
                )
              }
            />
          </div>

          <div className="flex items-start justify-between gap-4">
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="text-[13px] font-medium">
                Use with local models
              </span>
              <span className="text-muted-foreground text-xs leading-relaxed">
                Small local models like Llama 3.2 get confused by many tools, so
                they skip this server unless you turn this on.
              </span>
            </div>
            <Switch
              checked={server.useWithLocalModels}
              aria-label={`Use ${server.name} with local models`}
              onCheckedChange={(use) =>
                setUseLocal({ serverId: server._id, use }).catch(
                  fail("Couldn't change the setting."),
                )
              }
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium">Use in</span>
            <ScopeField
              scope={scope}
              projectIds={projectIds}
              projects={projects}
              onChange={(nextScope, nextIds) => {
                const next = { scope: nextScope, projectIds: nextIds };
                setScopeDraft(next);
                // Nowhere isn't a choice: it waits for the first project.
                if (nextScope === "projects" && nextIds.length === 0) return;
                setScope({ serverId: server._id, ...next })
                  .catch(fail("Couldn't change the projects."))
                  // Ticked on meanwhile: a later save settles that.
                  .finally(() =>
                    setScopeDraft((current) =>
                      current === next ? null : current,
                    ),
                  );
              }}
            />
            {scope === "projects" && projectIds.length === 0 && (
              <p className="text-muted-foreground text-xs">
                Choose at least one project. Until then nothing changes.
              </p>
            )}
          </div>

          <div className="flex min-w-0 flex-col gap-1.5">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-[13px] font-medium">Tools</span>
              {tools.length > 0 && (
                <span className="text-faint-foreground text-xs tabular-nums">
                  {activeTools(server).length} of {tools.length} on
                </span>
              )}
            </div>
            {tools.length === 0 ? (
              <p className="text-faint-foreground text-xs leading-relaxed">
                {server.tools
                  ? "This server has no tools."
                  : "Test the connection to list its tools."}
              </p>
            ) : (
              <ul className="divide-border/60 bg-background/40 flex flex-col divide-y rounded-md">
                {tools.map((tool) => {
                  const on = !server.disabledTools.includes(tool.name);
                  return (
                    <li
                      key={tool.name}
                      className="flex min-w-0 items-start gap-3 px-3 py-2"
                    >
                      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="flex min-w-0 items-center gap-2">
                          <span
                            className={cn(
                              "truncate font-mono text-xs",
                              !on && "text-faint-foreground",
                            )}
                          >
                            {tool.name}
                          </span>
                          {tool.readOnly && (
                            <span className="label-micro text-faint-foreground shrink-0">
                              read-only
                            </span>
                          )}
                        </span>
                        {tool.description && (
                          <span
                            className="text-muted-foreground line-clamp-2 text-xs leading-relaxed"
                            title={tool.description}
                          >
                            {tool.description}
                          </span>
                        )}
                      </div>
                      <Switch
                        checked={on}
                        aria-label={`Use ${tool.name} from ${server.name}`}
                        className="mt-0.5"
                        onCheckedChange={(enabled) =>
                          setTool({
                            serverId: server._id,
                            tool: tool.name,
                            enabled,
                          }).catch(fail("Couldn't change the tool."))
                        }
                      />
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}

      <AlertDialog open={confirmRemove} onOpenChange={setConfirmRemove}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {server.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              The agent stops using its tools, and its saved token and headers
              are deleted.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() =>
                remove({ serverId: server._id })
                  .then(() => toast.success(`${server.name} removed`))
                  .catch(fail("Couldn't remove the server."))
              }
            >
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  );
};

/**
 * Settings → MCP servers: connect outside tools (GitHub, Linear, docs, your
 * own servers) for the agent. Each server has a switch, a scope, approvals
 * and per-tool switches; "Test connection" lists its tools.
 */
export const McpSection = () => {
  const servers = useQuery(api.mcp.list);
  const projects = useQuery(api.projects.get);
  const [editing, setEditing] = useState<
    | { kind: "new"; preset?: McpPresetId | null }
    | { kind: "edit"; id: string }
    | null
  >(null);
  const [testing, setTesting] = useState<Record<string, boolean>>({});
  const [results, setResults] = useState<Record<string, TestResult>>({});

  const runTest = async (serverId: Id<"mcpServers">) => {
    setTesting((state) => ({ ...state, [serverId]: true }));
    const result = await testServer(serverId);
    setResults((state) => ({ ...state, [serverId]: result }));
    setTesting((state) => ({ ...state, [serverId]: false }));
  };

  // A run only sees the servers for its project, so the cap is per project.
  const busiest = busiestProject(
    servers ?? [],
    (server) => activeTools(server).length,
    (projects ?? []).map((project) => project._id),
  );
  const busiestName = projects?.find(
    (project) => project._id === busiest.projectId,
  )?.name;
  const overCap = busiest.count > MAX_MCP_TOOLS;
  const editingServer =
    editing?.kind === "edit"
      ? servers?.find((server) => server._id === editing.id)
      : undefined;

  const form = editing && (editing.kind === "new" || editingServer) && (
    <McpServerForm
      key={editing.kind === "edit" ? editing.id : "new"}
      server={editingServer}
      initialPreset={editing.kind === "new" ? editing.preset : undefined}
      projects={projects}
      onDone={() => setEditing(null)}
      onSaved={(serverId) => {
        if (editing.kind === "new") void runTest(serverId);
      }}
    />
  );

  let list: ReactNode = null;
  if (servers === undefined) {
    list = (
      <div className="flex flex-col gap-2" aria-busy aria-label="Loading">
        <Skeleton className="h-14 w-full rounded-lg" />
        <Skeleton className="h-14 w-full rounded-lg" />
      </div>
    );
  } else if (servers.length === 0) {
    list = !editing && (
      <div className="bg-card edge-paper flex flex-col items-start gap-3 rounded-lg p-5">
        <div className="flex flex-col gap-1">
          <h3 className="text-[13px] font-medium">No MCP servers yet</h3>
          <p className="text-muted-foreground text-xs leading-relaxed">
            Start from a popular server or add any Streamable HTTP or SSE URL.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {MCP_PRESETS.map((preset) => (
            <Button
              key={preset.id}
              variant="outline"
              size="sm"
              onClick={() => setEditing({ kind: "new", preset: preset.id })}
            >
              <McpServerIcon preset={preset.id} className="size-3.5" />
              {preset.label}
            </Button>
          ))}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setEditing({ kind: "new", preset: null })}
          >
            <PlusIcon />
            Custom
          </Button>
        </div>
      </div>
    );
  } else {
    list = (
      <ul className="flex flex-col gap-2">
        {servers.map((server) =>
          editing?.kind === "edit" && editing.id === server._id ? (
            <li key={server._id}>{form}</li>
          ) : (
            <ServerCard
              key={server._id}
              server={server}
              projects={projects}
              testing={testing[server._id] ?? false}
              result={results[server._id]}
              onTest={() => void runTest(server._id)}
              onEdit={() => setEditing({ kind: "edit", id: server._id })}
            />
          ),
        )}
      </ul>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <AiOffNotice />
      <div className="flex min-h-8 items-center justify-between gap-3">
        <p className="text-muted-foreground text-[13px] leading-relaxed">
          Flint connects to them from its server, never from your browser.
        </p>
        {servers && servers.length > 0 && !editing && (
          <Button
            size="sm"
            className="shrink-0"
            onClick={() => setEditing({ kind: "new" })}
          >
            <PlusIcon />
            Add server
          </Button>
        )}
      </div>

      {overCap && (
        <p
          role="status"
          className="bg-warning/10 flex items-start gap-2 rounded-md px-3 py-2 text-xs leading-relaxed"
        >
          <CircleAlertIcon
            aria-hidden
            className="text-warning mt-px size-3.5 shrink-0"
          />
          <span>
            <span className="tabular-nums">{busiest.count}</span> MCP tools are
            on{busiestName ? ` in ${busiestName}` : ""}, but a run gets at most{" "}
            {MAX_MCP_TOOLS} ({MAX_AGENT_TOOLS} tools with Flint’s own), so the
            last ones are left out. Turn off tools you don’t need or limit
            servers to some projects.
          </span>
        </p>
      )}

      {editing?.kind === "new" && form}

      {list}
    </div>
  );
};
