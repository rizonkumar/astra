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

const KEYED_PROVIDERS = PROVIDER_LIST.filter(
  (provider) => provider.requiresKey,
);

const KeyStatus = ({
  availability,
}: {
  availability?: ProviderAvailability;
}) => {
  if (availability?.keySource === "user") {
    return (
      <span className="text-success font-mono text-[11px]">
        Connected ••••{availability.hint}
      </span>
    );
  }
  if (availability?.keySource === "server") {
    return (
      <span className="text-muted-foreground font-mono text-[11px]">
        Server key
      </span>
    );
  }
  return (
    <span className="text-muted-foreground font-mono text-[11px]">Not set</span>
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
    <li className="flex flex-col gap-3 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex items-baseline gap-2">
            <span className="text-[13px] font-medium">{provider.label}</span>
            {provider.note && (
              <span className="text-muted-foreground text-[11px]">
                {provider.note}
              </span>
            )}
          </div>
          <KeyStatus availability={availability} />
        </div>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm" asChild>
            <a href={provider.keyUrl} target="_blank" rel="noreferrer noopener">
              Get a key
              <ExternalLinkIcon className="size-3 stroke-[1.5]" />
            </a>
          </Button>
          {hasUserKey && !editing && (
            <Button
              variant="ghost"
              size="sm"
              onClick={remove}
              disabled={pending !== null}
              aria-label={`Remove ${provider.label} key`}
            >
              {pending === "remove" && <Spinner className="size-3.5" />}
              Remove
            </Button>
          )}
          {!editing && (
            <Button
              variant="outline"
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

  return (
    <div className="flex flex-col gap-3">
      <p className="text-muted-foreground text-[13px]">
        Keys are encrypted on the server (AES-256-GCM) and never sent back to
        your browser. Your key always takes priority over a server key.
      </p>
      {!canStoreKeys && (
        <p className="border-warning/40 text-warning rounded-sm border px-3 py-2 text-[12px]">
          This server has no FLINT_ENCRYPTION_KEY, so personal keys can’t be
          saved.
        </p>
      )}
      {error && <p className="text-destructive text-[12px]">{error}</p>}
      <ul className={cn("divide-y", !data && "opacity-60")}>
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
    </div>
  );
};
