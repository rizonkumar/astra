"use client";

import { ExternalLinkIcon, PlusIcon, XIcon } from "lucide-react";
import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { leaveUnsaved, useUnsavedChanges } from "@/components/unsaved-changes";
import { handleRadiogroupKeyDown } from "@/lib/tablist";
import { cn } from "@/lib/utils";

import type { Doc, Id } from "../../../../convex/_generated/dataModel";
import {
  MAX_MCP_HEADERS,
  MAX_MCP_NAME,
  MAX_MCP_URL,
} from "../../../../convex/lib/mcp";
import type { PublicMcpServer } from "../../../../convex/mcp";
import { MCP_PRESETS, findPreset, type McpPresetId } from "../lib/presets";
import { McpServerIcon } from "./mcp-server-icon";

type Transport = "http" | "sse";
type Scope = "all" | "projects";

interface HeaderDraft {
  id: number;
  name: string;
  value: string;
}

const fieldLabel = "text-muted-foreground text-xs font-medium";

/** Two or three options as one quiet pill row (the Flint segmented control). */
export const Segmented = <T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) => (
  <div
    role="radiogroup"
    aria-label={label}
    onKeyDown={handleRadiogroupKeyDown}
    className="bg-muted/60 inline-flex w-fit rounded-md p-0.5"
  >
    {options.map((option) => {
      const selected = option.value === value;
      return (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={selected}
          tabIndex={selected ? 0 : -1}
          onClick={() => onChange(option.value)}
          className={cn(
            "focus-visible:outline-ring h-6 rounded-[5px] px-2.5 text-xs transition-colors duration-(--duration-fast) focus-visible:outline-2 pointer-coarse:h-10",
            selected
              ? "bg-card text-foreground shadow-[0_1px_2px_oklch(0_0_0/0.2)]"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {option.label}
        </button>
      );
    })}
  </div>
);

/** Which projects a server applies to: all, or a checked list. */
export const ScopeField = ({
  scope,
  projectIds,
  projects,
  onChange,
}: {
  scope: Scope;
  projectIds: Id<"projects">[];
  projects: Doc<"projects">[] | undefined;
  onChange: (scope: Scope, projectIds: Id<"projects">[]) => void;
}) => {
  let projectList: ReactNode = null;
  if (scope === "projects") {
    if (projects === undefined) {
      projectList = (
        <p className="text-faint-foreground text-xs">Loading projects…</p>
      );
    } else if (projects.length === 0) {
      projectList = (
        <p className="text-faint-foreground text-xs">No projects yet.</p>
      );
    } else {
      projectList = (
        <ul className="bg-background/50 flex max-h-40 flex-col overflow-y-auto rounded-md p-1">
          {projects.map((project) => {
            const checked = projectIds.includes(project._id);
            return (
              <li key={project._id}>
                <label className="hover:bg-muted/60 flex min-h-8 cursor-pointer items-center gap-2 rounded-sm px-2 text-[13px] pointer-coarse:min-h-10">
                  <Checkbox
                    checked={checked}
                    onCheckedChange={(value) =>
                      onChange(
                        scope,
                        value === true
                          ? [...projectIds, project._id]
                          : projectIds.filter((id) => id !== project._id),
                      )
                    }
                  />
                  <span className="min-w-0 truncate">{project.name}</span>
                </label>
              </li>
            );
          })}
        </ul>
      );
    }
  }
  return (
    <div className="flex flex-col gap-2">
      <Segmented
        label="Projects"
        value={scope}
        options={[
          { value: "all", label: "All projects" },
          { value: "projects", label: "Chosen projects" },
        ]}
        onChange={(next) => onChange(next, projectIds)}
      />
      {projectList}
    </div>
  );
};

/**
 * Add or edit a server: a preset (GitHub, Linear, Context7) or Custom, name,
 * URL, transport, a token and extra headers, and which projects it serves.
 * Saved header values never come back; editing shows their names and last
 * characters and replaces them only when asked.
 */
export const McpServerForm = ({
  server,
  initialPreset,
  projects,
  onDone,
  onSaved,
}: {
  server?: PublicMcpServer;
  /** A new server's starting preset; null starts Custom. */
  initialPreset?: McpPresetId | null;
  projects: Doc<"projects">[] | undefined;
  onDone: () => void;
  onSaved: (serverId: Id<"mcpServers">) => void;
}) => {
  const id = useId();
  const editing = Boolean(server);
  const start = server ? undefined : findPreset(initialPreset);
  const [preset, setPreset] = useState<McpPresetId | null>(
    (server?.preset as McpPresetId | null) ?? start?.id ?? null,
  );
  const [name, setName] = useState(server?.name ?? start?.label ?? "");
  const [url, setUrl] = useState(server?.url ?? start?.url ?? "");
  const [transport, setTransport] = useState<Transport>(
    server?.transport ?? start?.transport ?? "http",
  );
  const [token, setToken] = useState("");
  const [headers, setHeaders] = useState<HeaderDraft[]>([]);
  const nextHeaderId = useRef(0);
  // Editing keeps the saved headers until the user chooses to replace them.
  const [replaceHeaders, setReplaceHeaders] = useState(!editing);
  const [clearHeaders, setClearHeaders] = useState(false);
  const [scope, setScope] = useState<Scope>(server?.scope ?? "all");
  const [projectIds, setProjectIds] = useState<Id<"projects">[]>(
    server?.projectIds ?? [],
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const chosen = findPreset(preset);
  const savedHints = server?.headerHints ?? [];

  // A chosen preset fills these in by itself; that alone isn't worth asking.
  const filled = server ?? chosen;
  useUnsavedChanges(
    "settings",
    name !== (server?.name ?? chosen?.label ?? "") ||
      url !== (filled?.url ?? "") ||
      transport !== (filled?.transport ?? "http") ||
      token !== "" ||
      headers.length > 0 ||
      clearHeaders ||
      scope !== (server?.scope ?? "all") ||
      projectIds.join() !== (server?.projectIds ?? []).join(),
    "This server hasn't been saved.",
  );
  const cancel = () => leaveUnsaved("settings", onDone);

  const pickPreset = (next: McpPresetId | null) => {
    setPreset(next);
    setError(null);
    // They were for the other server.
    setToken("");
    setHeaders([]);
    const info = findPreset(next);
    if (info) {
      setName(info.label);
      setUrl(info.url);
      setTransport(info.transport);
    } else if (preset) {
      setName("");
      setUrl("");
    }
  };

  const collectHeaders = () => {
    const list = headers
      .filter((header) => header.name.trim() || header.value.trim())
      .map(({ name: headerName, value }) => ({
        name: headerName.trim(),
        value: value.trim(),
      }));
    if (token.trim()) {
      list.unshift({ name: "Authorization", value: `Bearer ${token.trim()}` });
    }
    return list;
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!name.trim() || !url.trim()) {
      setError("Add a name and a URL.");
      return;
    }
    const sent = !clearHeaders && replaceHeaders ? collectHeaders() : [];
    if (sent.length > MAX_MCP_HEADERS) {
      setError(`Use at most ${MAX_MCP_HEADERS} headers.`);
      return;
    }
    const names = sent.map((header) => header.name.toLowerCase());
    if (new Set(names).size !== names.length) {
      setError(
        "Two headers share a name. The access token already sets Authorization.",
      );
      return;
    }
    if (scope === "projects" && projectIds.length === 0) {
      setError("Choose at least one project, or use it in all projects.");
      return;
    }
    setSaving(true);
    try {
      let sendHeaders: ReturnType<typeof collectHeaders> | null | undefined;
      if (clearHeaders) sendHeaders = null;
      else if (replaceHeaders) sendHeaders = collectHeaders();
      const response = await fetch("/api/settings/mcp", {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(server && { serverId: server._id }),
          name: name.trim(),
          url: url.trim(),
          transport,
          ...(preset && { preset }),
          ...(sendHeaders !== undefined && { headers: sendHeaders }),
          scope,
          projectIds: scope === "projects" ? projectIds : [],
        }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        serverId?: Id<"mcpServers">;
        error?: string;
      };
      if (!response.ok || !body.serverId) {
        throw new Error(body.error ?? "Couldn't save the server.");
      }
      toast.success(editing ? `${name.trim()} saved` : `${name.trim()} added`);
      onSaved(body.serverId);
      onDone();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Couldn't save the server.",
      );
    } finally {
      setSaving(false);
    }
  };

  let savedBody: ReactNode = null;
  if (savedHints.length === 0) {
    savedBody = (
      <span className="text-faint-foreground text-xs">
        No token or headers saved.
      </span>
    );
  } else if (clearHeaders) {
    savedBody = (
      <span className="text-faint-foreground text-xs">
        Saved headers will be removed.
      </span>
    );
  } else {
    savedBody = savedHints.map((hint) => (
      <span
        key={hint.name}
        className="bg-muted/60 text-muted-foreground rounded-sm px-2 py-1 font-mono text-[11px]"
      >
        {hint.name} ••{hint.hint}
      </span>
    ));
  }
  return (
    <form
      data-own-escape
      onSubmit={submit}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !saving) {
          event.stopPropagation();
          cancel();
        }
      }}
      aria-label={editing ? `Edit ${server?.name}` : "Add an MCP server"}
      className="bg-card edge-paper flex flex-col gap-4 rounded-lg p-4"
    >
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-[13px] font-medium">
          {editing ? `Edit ${server?.name}` : "Add an MCP server"}
        </h3>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Cancel"
          onClick={cancel}
          className="-mr-1.5"
        >
          <XIcon />
        </Button>
      </div>

      {!editing && (
        <div className="flex flex-col gap-1.5">
          <span className={fieldLabel} id={`${id}-preset`}>
            Start from
          </span>
          <div
            role="radiogroup"
            onKeyDown={handleRadiogroupKeyDown}
            aria-labelledby={`${id}-preset`}
            className="grid grid-cols-2 gap-1.5 sm:grid-cols-4"
          >
            {[...MCP_PRESETS, null].map((entry) => {
              const value = entry?.id ?? null;
              const selected = preset === value;
              return (
                <button
                  key={value ?? "custom"}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => pickPreset(value)}
                  className={cn(
                    "focus-visible:outline-ring flex h-9 min-w-0 items-center gap-2 rounded-md border px-2.5 text-[13px] transition-colors duration-(--duration-fast) focus-visible:outline-2 pointer-coarse:h-11",
                    selected
                      ? "bg-muted border-border text-foreground"
                      : "text-muted-foreground hover:bg-muted/50 hover:text-foreground border-transparent",
                  )}
                >
                  <McpServerIcon preset={value} className="size-3.5" />
                  <span className="truncate">{entry?.label ?? "Custom"}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)]">
        <label className="flex min-w-0 flex-col gap-1.5">
          <span className={fieldLabel}>Name</span>
          <Input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Docs"
            maxLength={MAX_MCP_NAME}
            autoFocus={editing || preset !== null}
            autoComplete="off"
          />
        </label>
        <label className="flex min-w-0 flex-col gap-1.5">
          <span className={fieldLabel}>URL</span>
          <Input
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            placeholder="https://example.com/mcp"
            maxLength={MAX_MCP_URL}
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            className="font-mono text-xs"
          />
        </label>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className={fieldLabel}>Transport</span>
        <Segmented
          label="Transport"
          value={transport}
          options={[
            { value: "http", label: "Streamable HTTP" },
            { value: "sse", label: "SSE" },
          ]}
          onChange={setTransport}
        />
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <span className={fieldLabel} id={`${id}-token`}>
            {chosen?.tokenLabel ?? "Bearer token"}
            {(chosen?.tokenOptional || !chosen) && (
              <span className="text-faint-foreground font-normal">
                {" "}
                · optional
              </span>
            )}
          </span>
          {chosen && (
            <a
              href={chosen.tokenUrl}
              target="_blank"
              rel="noreferrer"
              className="text-muted-foreground hover:text-foreground focus-visible:outline-ring inline-flex items-center gap-1 rounded-xs text-xs underline-offset-2 hover:underline focus-visible:outline-2"
            >
              Get a {chosen.tokenLabel.toLowerCase()}
              <ExternalLinkIcon aria-hidden className="size-3" />
            </a>
          )}
        </div>

        {!replaceHeaders ? (
          <div className="flex flex-wrap items-center gap-2">
            {savedBody}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setReplaceHeaders(true);
                setClearHeaders(false);
              }}
            >
              {savedHints.length ? "Replace" : "Add"}
            </Button>
            {savedHints.length > 0 && !clearHeaders && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setClearHeaders(true)}
              >
                Remove
              </Button>
            )}
          </div>
        ) : (
          <>
            <Input
              type="password"
              aria-labelledby={`${id}-token`}
              value={token}
              onChange={(event) => setToken(event.target.value)}
              placeholder={
                editing && savedHints.length
                  ? "New token (replaces the saved headers)"
                  : "Sent as Authorization: Bearer …"
              }
              autoComplete="off"
              spellCheck={false}
              className="font-mono text-xs"
              aria-describedby={chosen ? `${id}-token-hint` : undefined}
            />
            {chosen && (
              <p
                id={`${id}-token-hint`}
                className="text-faint-foreground text-xs leading-relaxed"
              >
                {chosen.tokenHint}
              </p>
            )}
            {headers.map((header) => (
              <div key={header.id} className="flex min-w-0 gap-1.5">
                <Input
                  aria-label="Header name"
                  value={header.name}
                  onChange={(event) =>
                    setHeaders((list) =>
                      list.map((entry) =>
                        entry.id === header.id
                          ? { ...entry, name: event.target.value }
                          : entry,
                      ),
                    )
                  }
                  placeholder="X-Api-Key"
                  autoComplete="off"
                  spellCheck={false}
                  className="w-32 shrink-0 font-mono text-xs sm:w-40"
                />
                <Input
                  aria-label="Header value"
                  type="password"
                  value={header.value}
                  onChange={(event) =>
                    setHeaders((list) =>
                      list.map((entry) =>
                        entry.id === header.id
                          ? { ...entry, value: event.target.value }
                          : entry,
                      ),
                    )
                  }
                  placeholder="Value"
                  autoComplete="off"
                  className="min-w-0 flex-1 font-mono text-xs"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={
                    header.name
                      ? `Remove header ${header.name}`
                      : "Remove header"
                  }
                  onClick={() =>
                    setHeaders((list) =>
                      list.filter((entry) => entry.id !== header.id),
                    )
                  }
                >
                  <XIcon />
                </Button>
              </div>
            ))}
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="-ml-2"
                onClick={() =>
                  setHeaders((list) => [
                    ...list,
                    { id: nextHeaderId.current++, name: "", value: "" },
                  ])
                }
              >
                <PlusIcon />
                Add header
              </Button>
              {editing && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setReplaceHeaders(false);
                    setToken("");
                    setHeaders([]);
                  }}
                >
                  Keep saved headers
                </Button>
              )}
            </div>
          </>
        )}
        <p className="text-faint-foreground text-xs leading-relaxed">
          Encrypted on the server. Flint never shows them again.
        </p>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className={fieldLabel}>Use in</span>
        <ScopeField
          scope={scope}
          projectIds={projectIds}
          projects={projects}
          onChange={(nextScope, nextIds) => {
            setScope(nextScope);
            setProjectIds(nextIds);
          }}
        />
      </div>

      {error && (
        <p role="alert" className="text-destructive text-xs leading-relaxed">
          {error}
        </p>
      )}

      <div className="flex items-center justify-end gap-1.5">
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={saving}>
          {saving && <Spinner className="size-3.5" />}
          {editing ? "Save" : "Add and test"}
        </Button>
      </div>
    </form>
  );
};
