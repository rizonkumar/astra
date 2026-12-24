"use client";

import { ExternalLinkIcon } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { ProviderMark } from "@/features/settings/components/provider-mark";
import { useAiSettings } from "@/features/settings/hooks/use-ai-settings";
import { useAvailableModels } from "@/features/settings/hooks/use-available-models";
import { openSettings } from "@/features/settings/store/use-settings-dialog";
import {
  formatModelRef,
  getModelLabel,
  PROVIDER_LIST,
  type ProviderId,
  type ProviderInfo,
} from "@/lib/ai/model-ref";
import { cn } from "@/lib/utils";
import { errorText } from "@/lib/error-text";

import { finishConnecting, useConnectModel } from "../store/use-connect-model";

const isFree = (provider: ProviderInfo) =>
  provider.note?.startsWith("Free") ?? false;

/** Every provider that takes a key, those with a free tier first. */
const PROVIDERS = PROVIDER_LIST.filter(({ id }) => id !== "ollama").sort(
  (a, b) => Number(isFree(b)) - Number(isFree(a)),
);

/** The provider's model an agent run starts with. */
const agentModel = (provider: ProviderInfo) =>
  formatModelRef(
    provider.id,
    (provider.models.find(({ tier }) => tier === "smart") ?? provider.models[0])
      .id,
  );

const ProviderChoice = ({
  value,
  disabled,
  onChange,
}: {
  value: ProviderId;
  disabled: boolean;
  onChange: (id: ProviderId) => void;
}) => {
  const name = useId();
  return (
    <fieldset disabled={disabled} className="flex min-w-0 flex-col gap-2">
      <legend className="label-micro mb-2">Provider</legend>
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        {PROVIDERS.map((provider) => (
          <label
            key={provider.id}
            className={cn(
              "has-focus-visible:outline-ring flex h-11 min-w-0 cursor-pointer items-center gap-2.5 rounded-md border px-3 text-[13px] transition-colors duration-(--duration-fast) has-focus-visible:outline-2 has-disabled:opacity-60",
              provider.id === value
                ? "border-foreground/60 bg-muted text-foreground"
                : "text-muted-foreground hover:bg-muted/50 hover:text-foreground",
            )}
          >
            <input
              type="radio"
              name={name}
              value={provider.id}
              checked={provider.id === value}
              onChange={() => onChange(provider.id)}
              className="sr-only"
            />
            <ProviderMark provider={provider.id} className="size-4 shrink-0" />
            <span className="truncate font-medium">{provider.label}</span>
            {isFree(provider) && (
              <span className="text-faint-foreground ml-auto text-xs">
                Free
              </span>
            )}
          </label>
        ))}
        <button
          type="button"
          onClick={() => {
            finishConnecting(null);
            openSettings("local");
          }}
          className="text-muted-foreground hover:bg-muted/50 hover:text-foreground focus-visible:outline-ring flex h-11 min-w-0 items-center gap-2.5 rounded-md border border-dashed px-3 text-[13px] transition-colors duration-(--duration-fast) focus-visible:outline-2 disabled:opacity-60"
        >
          <ProviderMark provider="ollama" className="size-4 shrink-0" />
          <span className="truncate font-medium">Local…</span>
        </button>
      </div>
    </fieldset>
  );
};

const ConnectForm = () => {
  const { saveKey, setChatModel } = useAiSettings();
  const { data } = useAvailableModels();
  const [providerId, setProviderId] = useState<ProviderId>("google");
  const [apiKey, setApiKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const inputId = useId();
  const provider = PROVIDERS.find(({ id }) => id === providerId)!;
  const canStoreKeys = data?.canStoreKeys ?? true;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (pending || !apiKey.trim()) return;
    setPending(true);
    setError(null);
    const modelRef = agentModel(provider);
    try {
      await saveKey(provider.id, apiKey);
      await setChatModel(modelRef);
    } catch (cause) {
      setError(errorText(cause, "Couldn't save the key. Try again."));
      setPending(false);
      return;
    }
    toast.success(
      `${provider.label} connected. The agent uses ${getModelLabel(modelRef)}.`,
    );
    finishConnecting(modelRef);
  };

  return (
    <form onSubmit={submit} className="flex min-w-0 flex-col gap-5">
      <ProviderChoice
        value={providerId}
        disabled={pending}
        onChange={(id) => {
          setProviderId(id);
          setError(null);
        }}
      />
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-3">
          <label htmlFor={inputId} className="label-micro">
            {provider.label} API key
          </label>
          <a
            href={provider.keyUrl}
            target="_blank"
            rel="noreferrer noopener"
            className="text-foreground hover:bg-muted focus-visible:outline-ring -mr-2 inline-flex h-7 items-center gap-1 rounded-sm px-2 text-xs font-medium focus-visible:outline-2 pointer-coarse:h-10"
          >
            {isFree(provider) ? "Get a free key" : "Get a key"}
            <ExternalLinkIcon aria-hidden className="size-3.5 stroke-[1.5]" />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        </div>
        <Input
          id={inputId}
          type="password"
          autoComplete="off"
          spellCheck={false}
          placeholder={provider.keyPlaceholder}
          value={apiKey}
          disabled={pending || !canStoreKeys}
          onChange={(event) => setApiKey(event.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={`${inputId}-note`}
          className="font-mono"
        />
        <p
          id={`${inputId}-note`}
          role={error ? "alert" : undefined}
          className={cn(
            "text-xs leading-relaxed",
            error || !canStoreKeys
              ? "text-destructive"
              : "text-muted-foreground",
          )}
        >
          {error ??
            (canStoreKeys
              ? "We check it, encrypt it and use it only for your own runs. You can remove it in Settings at any time."
              : "This server can't store keys yet: it has no FLINT_ENCRYPTION_KEY.")}
        </p>
      </div>
      <DialogFooter>
        <Button
          type="submit"
          disabled={!apiKey.trim() || pending || !canStoreKeys}
        >
          {pending && <Spinner className="size-3.5" />}
          {pending ? "Checking the key…" : "Connect"}
        </Button>
      </DialogFooter>
    </form>
  );
};

/** Asks for a provider key where one is needed; opened by `connectModel()`. */
export const ConnectModelDialog = () => {
  const isOpen = useConnectModel((state) => state.isOpen);
  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => !open && finishConnecting(null)}
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Connect a model</DialogTitle>
          <DialogDescription>
            Flint runs on your own key, so you pay the provider directly, or
            nothing on a free tier.
          </DialogDescription>
        </DialogHeader>
        <ConnectForm />
      </DialogContent>
    </Dialog>
  );
};
