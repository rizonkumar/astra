"use client";

import { ConvexError } from "convex/values";
import { RefreshCwIcon } from "lucide-react";
import { useState, useSyncExternalStore, type FormEvent } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import type { OllamaConnection } from "@/lib/ai/model-ref";
import { cn } from "@/lib/utils";

import { useAiSettings, useAvailableModels } from "../hooks/use-ai-settings";
import { CopyCommand } from "./copy-command";

const STATUS: Record<OllamaConnection, { label: string; className: string }> = {
  running: { label: "Running", className: "text-success" },
  unreachable: { label: "Not running", className: "text-muted-foreground" },
  blocked: {
    label: "URL not allowed on this server",
    className: "text-warning",
  },
};

const TUNNEL_COMMANDS = [
  "ollama serve",
  "cloudflared tunnel --url http://localhost:11434 --http-host-header localhost:11434",
];
const NGROK_COMMAND = "ngrok http 11434 --host-header=localhost:11434";

/**
 * Loopback, private-network and `.local`-style hosts, checked by name only.
 * Good enough to tell "this server can't reach your laptop" apart; the
 * server does the real (DNS-resolving) check.
 */
const isLocalHost = (hostname: string) => {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  return (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "::1" ||
    host === "0.0.0.0" ||
    /^f[cd]/.test(host) ||
    /^fe[89ab]/.test(host) ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host)
  );
};

const urlHost = (url: string) => {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
};

const subscribeNoop = () => () => {};

/** True when this Flint is served from a public host (null during SSR). */
const useIsHostedApp = () =>
  useSyncExternalStore(
    subscribeNoop,
    () => !isLocalHost(window.location.hostname),
    () => null,
  );

/** Hosted Flint + a localhost/private Ollama URL: the server can't reach it. */
const TunnelHint = ({ baseUrl }: { baseUrl: string }) => (
  <section
    aria-labelledby="settings-ollama-tunnel"
    className="border-warning/40 bg-warning/5 flex flex-col gap-2 rounded-md border p-3"
  >
    <h3 id="settings-ollama-tunnel" className="text-[13px] font-medium">
      This Flint can&apos;t reach Ollama on your computer
    </h3>
    <p className="text-muted-foreground text-[13px]">
      Flint runs on a server, and{" "}
      <code className="font-mono text-[12px]">{baseUrl}</code> points to a local
      or private address that server can&apos;t see. Expose Ollama through a
      tunnel, then paste the public HTTPS URL it prints as the Ollama URL above:
    </p>
    {TUNNEL_COMMANDS.map((command) => (
      <CopyCommand key={command} command={command} />
    ))}
    <p className="text-muted-foreground text-[13px]">Or with ngrok:</p>
    <CopyCommand command={NGROK_COMMAND} />
    <p className="text-muted-foreground text-[12px]">
      Anyone with the tunnel URL can use your Ollama, so stop the tunnel when
      you&apos;re done.
    </p>
  </section>
);

const OllamaUrlForm = ({
  current,
  placeholder,
}: {
  current: string | null;
  placeholder: string;
}) => {
  const { update } = useAiSettings();
  const [value, setValue] = useState(current ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const dirty = value.trim() !== (current ?? "");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await update({ ollamaBaseUrl: value.trim() || null });
      toast.success("Ollama URL saved");
    } catch (cause) {
      setError(
        cause instanceof ConvexError && typeof cause.data === "string"
          ? cause.data
          : "Couldn't save the URL",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit}>
      <Field>
        <FieldLabel htmlFor="settings-ollama-url">Ollama URL</FieldLabel>
        <div className="flex gap-2">
          <Input
            id="settings-ollama-url"
            type="url"
            inputMode="url"
            spellCheck={false}
            placeholder={placeholder}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "settings-ollama-url-error" : undefined}
            className="font-mono"
          />
          <Button
            type="submit"
            size="sm"
            variant="outline"
            disabled={!dirty || saving}
          >
            {saving && <Spinner className="size-3.5" />}
            Save
          </Button>
        </div>
        {error ? (
          <p
            id="settings-ollama-url-error"
            className="text-destructive text-[12px]"
          >
            {error}
          </p>
        ) : (
          <FieldDescription>
            Leave empty to use the server default.
          </FieldDescription>
        )}
      </Field>
    </form>
  );
};

export const LocalModelsSection = () => {
  const { ollamaBaseUrl, isLoading: settingsLoading } = useAiSettings();
  const { data, isLoading, refresh } = useAvailableModels();
  const status = data?.ollama.status;
  const localModels =
    data?.models.filter((model) => model.provider === "ollama") ?? [];
  const isHosted = useIsHostedApp();
  const baseUrl = data?.ollama.baseUrl;
  const baseHost = baseUrl ? urlHost(baseUrl) : null;
  const needsTunnel =
    isHosted === true &&
    baseUrl !== undefined &&
    baseHost !== null &&
    isLocalHost(baseHost) &&
    status !== "running";

  return (
    <div className="flex flex-col gap-6">
      {!settingsLoading && (
        <OllamaUrlForm
          key={ollamaBaseUrl ?? ""}
          current={ollamaBaseUrl}
          placeholder={data?.ollama.baseUrl ?? "http://localhost:11434"}
        />
      )}

      {needsTunnel && <TunnelHint baseUrl={baseUrl} />}

      <section
        aria-labelledby="settings-ollama-models"
        className="flex flex-col gap-2"
      >
        <div className="flex items-center gap-2">
          <h3 id="settings-ollama-models" className="label-micro">
            Detected models
          </h3>
          {status && (
            <span className={cn("text-[11px]", STATUS[status].className)}>
              · {STATUS[status].label}
            </span>
          )}
          <Button
            variant="ghost"
            size="icon-sm"
            className="ml-auto"
            onClick={() => void refresh()}
            disabled={isLoading}
            aria-label="Refresh local models"
          >
            {isLoading ? (
              <Spinner className="size-3.5" />
            ) : (
              <RefreshCwIcon className="size-3.5 stroke-[1.5]" />
            )}
          </Button>
        </div>
        {localModels.length > 0 ? (
          <ul className="divide-y rounded-md border">
            {localModels.map((model) => (
              <li
                key={model.ref}
                className="flex h-8 items-center px-3 font-mono text-[12px]"
              >
                {model.label}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground text-[13px]">
            {status === "running"
              ? "Ollama is running but has no models yet."
              : "No local models found."}
          </p>
        )}
      </section>

      <section
        aria-labelledby="settings-ollama-setup"
        className="flex flex-col gap-2"
      >
        <h3 id="settings-ollama-setup" className="label-micro">
          Set up
        </h3>
        <p className="text-muted-foreground text-[13px]">
          Install Ollama, then pull a coding model:
        </p>
        <CopyCommand command="ollama pull qwen2.5-coder:7b" />
        <p className="text-muted-foreground text-[13px]">
          Requests to Ollama come from the Flint server, not your browser. When
          Flint runs on your machine, start{" "}
          <code className="font-mono text-[12px]">ollama serve</code> and it
          just works.
          {needsTunnel
            ? " On a hosted Flint, use a tunnel as shown above."
            : " On a hosted Flint, expose Ollama through a tunnel and paste its public HTTPS URL above:"}
        </p>
        {!needsTunnel && (
          <>
            <CopyCommand command={TUNNEL_COMMANDS[1]} />
            <p className="text-muted-foreground text-[13px]">Or with ngrok:</p>
            <CopyCommand command={NGROK_COMMAND} />
          </>
        )}
      </section>
    </div>
  );
};
