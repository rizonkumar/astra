"use client";

import { useMutation, useQuery } from "convex/react";
import { CircleAlertIcon, PlugIcon, Settings2Icon } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { create } from "zustand";

import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { openSettings } from "@/features/settings/store/use-settings-dialog";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { McpServerIcon } from "./mcp-server-icon";

/**
 * Servers switched off before a thread exists, per project. They are saved on
 * the thread as soon as it is created.
 */
const usePendingOff = create<{
  off: Record<string, Id<"mcpServers">[]>;
  set: (projectId: string, off: Id<"mcpServers">[]) => void;
}>((set) => ({
  off: {},
  set: (projectId, off) =>
    set((state) => ({ off: { ...state.off, [projectId]: off } })),
}));

/**
 * The composer's plug button: the MCP servers active in this project, each
 * with a switch that turns it on or off for this thread only. Hidden when no
 * server applies to the project.
 */
export const McpIndicator = ({
  projectId,
  threadId,
}: {
  projectId: Id<"projects">;
  threadId: Id<"conversations"> | null;
}) => {
  const servers = useQuery(api.mcp.forThread, {
    projectId,
    ...(threadId && { conversationId: threadId }),
  });
  const setThreadServer = useMutation(api.mcp.setThreadServer);
  const pending = usePendingOff((state) => state.off[projectId]);
  const setPending = usePendingOff((state) => state.set);
  const [open, setOpen] = useState(false);

  // A new thread picks up what was switched off before it existed.
  useEffect(() => {
    if (!threadId || !pending?.length) return;
    setPending(projectId, []);
    for (const serverId of pending) {
      void setThreadServer({
        conversationId: threadId,
        serverId,
        on: false,
      }).catch(() => {});
    }
  }, [threadId, pending, projectId, setPending, setThreadServer]);

  if (!servers || servers.length === 0) return null;

  const isOn = (server: (typeof servers)[number]) =>
    threadId ? server.on : !pending?.includes(server._id);
  const onCount = servers.filter(isOn).length;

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
      toast.error("Couldn't change the server for this thread."),
    );
  };

  const label =
    onCount === 0 ? "MCP servers: all off" : `MCP servers: ${onCount} on`;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={label}
          title={label}
          className={cn(
            "relative size-7 shrink-0 rounded-full pointer-coarse:size-10 [&_svg]:size-3.5!",
            onCount > 0
              ? "text-muted-foreground hover:text-foreground"
              : "text-faint-foreground/70 hover:text-foreground",
            open && "bg-muted text-foreground",
          )}
        >
          <PlugIcon />
          {onCount > 0 && (
            <span
              aria-hidden
              className="bg-foreground/80 ring-card absolute top-1 right-1 size-1.5 rounded-full ring-2 pointer-coarse:top-2 pointer-coarse:right-2"
            />
          )}
        </Button>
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
            const switchId = `mcp-thread-${server._id}`;
            return (
              <li key={server._id}>
                <label
                  htmlFor={switchId}
                  className="hover:bg-muted/50 flex min-h-10 cursor-pointer items-center gap-2.5 rounded-md px-1.5 py-1.5 pointer-coarse:min-h-11"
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
                      {server.lastError ? (
                        <>
                          <CircleAlertIcon
                            aria-hidden
                            className="text-destructive size-3 shrink-0"
                          />
                          <span className="truncate">Can’t connect</span>
                        </>
                      ) : (
                        `${server.toolCount} ${server.toolCount === 1 ? "tool" : "tools"}`
                      )}
                    </span>
                  </span>
                  <Switch
                    id={switchId}
                    checked={on}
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
