"use client";

import { useMutation, useQuery } from "convex/react";
import { CircleAlertIcon, PlugIcon, Settings2Icon } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { IconButton } from "@/features/projects/components/workspace/icon-button";
import { openSettings } from "@/features/settings/store/use-settings-dialog";
import { plural } from "@/lib/format";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { usePendingMcpOff } from "../store/use-pending-mcp-off";
import { McpServerIcon } from "./mcp-server-icon";

/**
 * The composer's plug button: the MCP servers active in this project, each
 * with a switch that turns it on or off for this thread only. Hidden when no
 * server applies to the project.
 */
const OPEN_MCP_EVENT = "flint:open-mcp";

/**
 * Opens the composer's MCP popover (the /mcp command). Returns false when no
 * popover is mounted (no servers yet), so the caller can open Settings.
 */
export const requestMcpPopover = () =>
  !window.dispatchEvent(new Event(OPEN_MCP_EVENT, { cancelable: true }));

export const McpIndicator = ({
  projectId,
  threadId,
  localModel,
}: {
  projectId: Id<"projects">;
  threadId: Id<"conversations"> | null;
  /** The composer's model runs on Ollama: only servers allowed with local models apply. */
  localModel: boolean;
}) => {
  const servers = useQuery(api.mcp.forThread, {
    projectId,
    ...(threadId && { conversationId: threadId }),
  });
  const setThreadServer = useMutation(api.mcp.setThreadServer);
  const pending = usePendingMcpOff((state) => state.off[projectId]);
  const setPending = usePendingMcpOff((state) => state.set);
  const [open, setOpen] = useState(false);
  const hasServers = Boolean(servers && servers.length > 0);

  useEffect(() => {
    if (!hasServers) return;
    const handle = (event: Event) => {
      event.preventDefault();
      setOpen(true);
    };
    window.addEventListener(OPEN_MCP_EVENT, handle);
    return () => window.removeEventListener(OPEN_MCP_EVENT, handle);
  }, [hasServers]);

  if (!servers || servers.length === 0) return null;

  type Server = (typeof servers)[number];
  // Paused servers and, for a local model, servers not allowed with local
  // models are skipped by runs whatever the thread's switch says.
  const unusable = (server: Server) =>
    server.paused
      ? "Paused, not reachable"
      : localModel && !server.useWithLocalModels
        ? "Off for local models"
        : null;
  const isOn = (server: Server) =>
    !unusable(server) &&
    (threadId ? server.on : !pending?.includes(server._id));
  const onCount = servers.filter(isOn).length;
  // A dot on the plug when a server the agent would use can't be reached.
  const trouble = servers.some(
    (server) => server.paused || (isOn(server) && server.lastError),
  );

  const toggle = (serverId: Id<"mcpServers">, on: boolean) => {
    if (!threadId) {
      const current = pending ?? [];
      setPending(
        projectId,
        on ? current.filter((id) => id !== serverId) : [...current, serverId],
      );
      return;
    }
    setThreadServer({ conversationId: threadId, serverId, on }).catch(() =>
      toast.error("Couldn't change the server for this thread. Try again."),
    );
  };

  const label =
    (onCount === 0 ? "MCP servers: all off" : `MCP servers: ${onCount} on`) +
    (trouble ? ", one can't be reached" : "");

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <IconButton
          type="button"
          label={label}
          className={cn(
            "relative size-7 shrink-0 rounded-full pointer-coarse:size-10 [&_svg]:size-3.5!",
            onCount > 0
              ? "text-muted-foreground hover:text-foreground"
              : "text-faint-foreground/70 hover:text-foreground",
            open && "bg-muted text-foreground",
          )}
        >
          <PlugIcon />
          {(onCount > 0 || trouble) && (
            <span
              aria-hidden
              className={cn(
                trouble ? "bg-warning" : "bg-foreground/80",
                "ring-card absolute top-1 right-1 size-1.5 rounded-full ring-2 pointer-coarse:top-2 pointer-coarse:right-2",
              )}
            />
          )}
        </IconButton>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="end"
        collisionPadding={8}
        aria-label="MCP servers"
        className="flex max-h-[min(28rem,70dvh)] w-[min(20rem,calc(100vw-1rem))] flex-col gap-2 overflow-y-auto p-2"
      >
        <div className="flex flex-col gap-0.5 px-1.5 pt-1">
          <h3 className="text-[13px] font-medium">MCP servers</h3>
          <p className="text-muted-foreground text-xs leading-relaxed">
            Tools the agent can use in this thread.
          </p>
        </div>
        <ul className="flex flex-col">
          {servers.map((server) => {
            const on = isOn(server);
            const blocked = unusable(server);
            const switchId = `mcp-thread-${server._id}`;
            return (
              <li key={server._id}>
                <label
                  htmlFor={switchId}
                  className={cn(
                    "flex min-h-10 items-center gap-2.5 rounded-md px-1.5 py-1.5 pointer-coarse:min-h-11",
                    blocked
                      ? "cursor-default"
                      : "hover:bg-muted/50 cursor-pointer",
                  )}
                >
                  <McpServerIcon
                    preset={server.preset}
                    className={cn(
                      "size-3.5",
                      on ? "text-foreground" : "text-faint-foreground",
                    )}
                  />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span
                      className={cn(
                        "truncate text-[13px]",
                        !on && "text-muted-foreground",
                      )}
                    >
                      {server.name}
                    </span>
                    <span className="text-faint-foreground flex min-w-0 items-center gap-1 text-[11px] tabular-nums">
                      {blocked === "Off for local models" ? (
                        <span className="truncate">{blocked}</span>
                      ) : server.paused || server.lastError ? (
                        <>
                          <CircleAlertIcon
                            aria-hidden
                            className="text-warning size-3 shrink-0"
                          />
                          <span className="truncate">
                            {blocked ?? "Can't connect"}
                          </span>
                        </>
                      ) : (
                        plural(server.toolCount, "tool")
                      )}
                    </span>
                  </span>
                  <Switch
                    id={switchId}
                    checked={on}
                    disabled={blocked !== null}
                    onCheckedChange={(next) => toggle(server._id, next)}
                  />
                </label>
              </li>
            );
          })}
        </ul>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="text-muted-foreground hover:text-foreground self-start"
          onClick={() => {
            setOpen(false);
            openSettings("mcp");
          }}
        >
          <Settings2Icon />
          Manage servers
        </Button>
      </PopoverContent>
    </Popover>
  );
};
