"use client";

import { ExternalLinkIcon } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import {
  PROVIDER_LIST,
  type ProviderAvailability,
  type ProviderInfo,
} from "@/lib/ai/model-ref";
import { cn } from "@/lib/utils";

import { useAiSettings, useAvailableModels } from "../hooks/use-ai-settings";
import { SettingsGroup } from "./settings-row";

const KEYED_PROVIDERS = PROVIDER_LIST.filter(
  (provider) => provider.requiresKey,
);

const KeyStatus = ({
  availability,
}: {
  availability?: ProviderAvailability;
}) => {
  const source = availability?.keySource;
  return (
    <span className="text-muted-foreground flex items-center gap-1.5 text-xs">
      <span
        aria-hidden
        className={cn(
          "size-1.5 shrink-0 rounded-full",
          source === "user"
            ? "bg-success"
            : source === "server"
              ? "bg-muted-foreground"
              : "border-faint-foreground border",
        )}
      />
      {source === "user" ? (
        <>
          Connected
          <span className="text-faint-foreground font-mono text-[11px]">
            ••••{availability?.hint}
          </span>
        </>
      ) : source === "server" ? (
        "Using the server's key"
      ) : (
        "Not connected"
      )}
    </span>
  );
};

const ProviderRow = ({
  provider,
  availability,
  canStoreKeys,
}: {
  provider: ProviderInfo;
  availability?: ProviderAvailability;
  canStoreKeys: boolean;
}) => {
  const { saveKey, removeKey } = useAiSettings();
  const [editing, setEditing] = useState(false);
  const [apiKey, setApiKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<"save" | "remove" | null>(null);
  const hasUserKey = availability?.keySource === "user";
  const inputId = `provider-key-${provider.id}`;

  const close = () => {
    setEditing(false);
    setApiKey("");
    setError(null);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setPending("save");
    setError(null);
    try {
      const { verified } = await saveKey(provider.id, apiKey);
      toast.success(
        verified
          ? `${provider.label} key saved`
          : `${provider.label} key saved (couldn't verify it right now)`,
      );
      close();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Couldn't save the key",
      );
    } finally {
      setPending(null);
    }
  };

  const remove = async () => {
    setPending("remove");
    try {
      await removeKey(provider.id);
      toast.success(`${provider.label} key removed`);
    } catch {
      toast.error("Couldn't remove the key");
    } finally {
      setPending(null);
    }
  };

  return (
    <li className="flex flex-col gap-3 px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex items-center gap-2">
            <span className="text-[13px] font-medium">{provider.label}</span>
            {provider.note && (
              <span className="text-faint-foreground bg-muted rounded-xs px-1.5 py-px text-[10.5px]">
                {provider.note}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-2">
            <KeyStatus availability={availability} />
            {!hasUserKey && (
              <a
                href={provider.keyUrl}
                target="_blank"
                rel="noreferrer noopener"
                className="text-faint-foreground hover:text-foreground focus-visible:outline-ring inline-flex items-center gap-0.5 rounded-xs text-xs underline-offset-2 transition-colors duration-(--duration-fast) hover:underline focus-visible:outline-2"
              >
                Get a key
                <ExternalLinkIcon aria-hidden className="size-3 stroke-[1.5]" />
                <span className="sr-only">
                  for {provider.label} (opens in a new tab)
                </span>
              </a>
            )}
          </div>
        </div>
        <div className="flex items-center gap-1">
          {hasUserKey && !editing && (
            <Button
              variant="ghost"
              size="sm"
              onClick={remove}
              disabled={pending !== null}
              aria-label={`Remove ${provider.label} key`}
              className="text-muted-foreground"
            >
              {pending === "remove" && <Spinner className="size-3.5" />}
              Remove
            </Button>
          )}
          {!editing && (
            <Button
              variant={hasUserKey ? "outline" : "secondary"}
              size="sm"
              onClick={() => setEditing(true)}
              disabled={!canStoreKeys || pending !== null}
            >
              {hasUserKey ? "Replace" : "Add key"}
            </Button>
          )}
        </div>
      </div>

      {editing && (
        <form onSubmit={submit} className="flex flex-col gap-1.5">
          <label htmlFor={inputId} className="sr-only">
            {provider.label} API key
          </label>
          <div className="flex gap-2">
            <Input
              id={inputId}
              type="password"
              autoComplete="off"
              spellCheck={false}
              autoFocus
              placeholder={provider.keyPlaceholder}
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${inputId}-error` : undefined}
              className="font-mono"
            />
            <Button
              type="submit"
              size="sm"
              disabled={!apiKey.trim() || pending !== null}
            >
              {pending === "save" && <Spinner className="size-3.5" />}
              Save
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={close}>
              Cancel
            </Button>
          </div>
          {error && (
            <p id={`${inputId}-error`} className="text-destructive text-[12px]">
              {error}
            </p>
          )}
        </form>
      )}
    </li>
  );
};

export const ProvidersSection = () => {
  const { data, error } = useAvailableModels();
  const canStoreKeys = data?.canStoreKeys ?? true;
  const connected =
    data?.providers.filter((entry) => entry.keySource === "user").length ?? 0;

  return (
    <div className="flex flex-col gap-4">
      {!canStoreKeys && (
        <p className="bg-warning/10 text-foreground rounded-md px-3 py-2 text-[12px]">
          This server has no FLINT_ENCRYPTION_KEY, so personal keys can’t be
          saved.
        </p>
      )}
      {error && <p className="text-destructive text-[12px]">{error}</p>}
      <SettingsGroup
        title={`Providers${data ? ` · ${connected} connected` : ""}`}
        description="Keys are encrypted on the server (AES-256-GCM) and never sent back to your browser. Your key always wins over a server key."
      >
        <ul
          className={cn(
            "divide-border/70 flex flex-col divide-y",
            !data && "opacity-60",
          )}
        >
          {KEYED_PROVIDERS.map((provider) => (
            <ProviderRow
              key={provider.id}
              provider={provider}
              availability={data?.providers.find(
                (entry) => entry.id === provider.id,
              )}
              canStoreKeys={canStoreKeys}
            />
          ))}
        </ul>
      </SettingsGroup>
    </div>
  );
};
