"use client";

import { formatDistanceToNowStrict } from "date-fns";
import {
  ArrowLeftIcon,
  CheckIcon,
  CircleAlertIcon,
  ExternalLinkIcon,
  RefreshCwIcon,
} from "lucide-react";
import { useEffect, useId, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  PROVIDER_LIST,
  type AvailableModel,
  type AvailableModelsResponse,
  type ProviderAvailability,
  type ProviderId,
  type ProviderInfo,
} from "@/lib/ai/model-ref";
import { cn } from "@/lib/utils";

import { useAiSettings, useAvailableModels } from "../hooks/use-ai-settings";
import { useModelPreferences } from "../store/use-model-preferences";
import { CopyCommand } from "./copy-command";
import {
  OllamaUrlForm,
  TunnelHint,
  useOllamaTunnelUrl,
} from "./local-models-section";
import { ProviderMark } from "./provider-mark";
import { SettingsRow } from "./settings-row";

type Tone = "ok" | "off" | "warn";

const DOT: Record<Tone, string> = {
  ok: "bg-success",
  off: "border-faint-foreground border",
  warn: "bg-warning",
};

const StatusDot = ({ tone }: { tone: Tone }) => (
  <span
    aria-hidden
    className={cn("size-1.5 shrink-0 rounded-full", DOT[tone])}
  />
);

/** One line describing whether a provider can be used, and why. */
const describe = (
  provider: ProviderInfo,
  data: AvailableModelsResponse | null,
): { text: string; tone: Tone } => {
  if (!data) return { text: "Checking…", tone: "off" };
  if (provider.id === "ollama") {
    const count = data.models.filter((m) => m.provider === "ollama").length;
    if (data.ollama.status === "running") {
      return {
        text: `Running · ${count} model${count === 1 ? "" : "s"}`,
        tone: "ok",
      };
    }
    return data.ollama.status === "blocked"
      ? { text: "URL not allowed on this server", tone: "warn" }
      : { text: "Not running", tone: "off" };
  }
  const availability = data.providers.find((p) => p.id === provider.id);
  if (availability?.keySource === "user") {
    return { text: `Connected · key ends ••${availability.hint}`, tone: "ok" };
  }
  if (availability?.keySource === "server") {
    return {
      text: provider.note?.startsWith("Free") ? "Free tier" : "Server key",
      tone: "ok",
    };
  }
  return { text: "Not connected", tone: "off" };
};

/** Relative time that re-renders every 15 seconds. */
const useRelativeTime = (time: number | null) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const update = () => setNow(Date.now());
    const frame = requestAnimationFrame(update);
    const interval = setInterval(update, 15_000);
    return () => {
      cancelAnimationFrame(frame);
      clearInterval(interval);
    };
  }, [time]);
  if (!time) return null;
  return now - time < 10_000
    ? "just now"
    : formatDistanceToNowStrict(time, { addSuffix: true });
};

const CheckedButton = () => {
  const { checkedAt, isLoading, refresh } = useAvailableModels();
  const checked = useRelativeTime(checkedAt);
  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={() => void refresh()}
      disabled={isLoading}
      aria-label="Check providers again"
      className="text-muted-foreground h-7 gap-1.5 px-2 text-xs font-normal"
    >
      <RefreshCwIcon
        aria-hidden
        className={cn("size-3.5 stroke-[1.5]", isLoading && "animate-spin")}
      />
      {isLoading ? "Checking…" : checked ? `Checked ${checked}` : "Check"}
    </Button>
  );
};

/* ───────────────────────────── list ───────────────────────────── */

const ProviderListRow = ({
  provider,
  data,
  selected,
  onSelect,
}: {
  provider: ProviderInfo;
  data: AvailableModelsResponse | null;
  selected: boolean;
  onSelect: () => void;
}) => {
  const enabled = useModelPreferences(
    (state) => !state.disabledProviders.includes(provider.id),
  );
  const setEnabled = useModelPreferences((state) => state.setProviderEnabled);
  const status = describe(provider, data);

  return (
    <li
      className={cn(
        "relative flex min-h-14 items-center gap-3 rounded-md px-3 transition-colors duration-(--duration-fast)",
        selected ? "bg-muted" : "hover:bg-muted/50",
      )}
    >
      <button
        type="button"
        onClick={onSelect}
        aria-current={selected || undefined}
        className="focus-visible:outline-ring flex min-w-0 flex-1 items-center gap-3 rounded-sm py-2 text-left outline-none before:absolute before:inset-0 before:rounded-md focus-visible:before:outline-2 focus-visible:before:-outline-offset-2 focus-visible:before:outline-current/40"
      >
        <span
          className={cn(
            "flex size-7 shrink-0 items-center justify-center rounded-md border",
            enabled ? "text-foreground" : "text-faint-foreground",
          )}
        >
          <ProviderMark provider={provider.id} />
        </span>
        <span className="flex min-w-0 flex-col">
          <span
            className={cn(
              "truncate text-[13px] font-medium",
              !enabled && "text-muted-foreground",
            )}
            title={provider.label}
          >
            {provider.label}
          </span>
          <span
            className="text-muted-foreground flex min-w-0 items-center gap-1.5 text-xs"
            title={status.text}
          >
            <StatusDot tone={enabled ? status.tone : "off"} />
            <span className="truncate tabular-nums">
              {enabled ? status.text : "Off · hidden from the picker"}
            </span>
          </span>
        </span>
      </button>
      <Switch
        checked={enabled}
        onCheckedChange={(value) => setEnabled(provider.id, value)}
        aria-label={`Show ${provider.label} models in the picker`}
        className="relative shrink-0"
      />
    </li>
  );
};

/* ───────────────────────────── detail ───────────────────────────── */

type TestResult =
  | { status: "valid"; ms?: number }
  | { status: "invalid" | "unverified" | "missing" | "error" };

const TEST_MESSAGE: Record<TestResult["status"], string> = {
  valid: "Connected. The key works.",
  invalid: "The provider rejected this key.",
  unverified: "Couldn't confirm the key right now. It may still work.",
  missing: "No key to test. Add one first.",
  error: "The test didn't finish. Check your connection and retry.",
};

const TestConnection = ({ provider }: { provider: ProviderId }) => {
  const { refresh } = useAvailableModels();
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<TestResult | null>(null);

  const run = async () => {
    setPending(true);
    setResult(null);
    try {
      if (provider === "ollama") {
        await refresh();
        setResult({ status: "valid" });
        return;
      }
      const response = await fetch("/api/settings/keys/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider }),
      });
      if (!response.ok) throw new Error();
      setResult((await response.json()) as TestResult);
    } catch {
      setResult({ status: "error" });
    } finally {
      setPending(false);
    }
  };

  const good = result?.status === "valid";
  return (
    <div className="flex flex-col items-start gap-1.5 sm:items-end">
      <Button variant="outline" size="sm" onClick={run} disabled={pending}>
        {pending && <Spinner className="size-3.5" />}
        {pending ? "Testing…" : "Test connection"}
      </Button>
      {result && provider !== "ollama" && (
        <p
          role="status"
          className={cn(
            "flex items-center gap-1 text-xs",
            good ? "text-muted-foreground" : "text-destructive",
            result.status === "unverified" && "text-muted-foreground",
          )}
        >
          {good ? (
            <CheckIcon aria-hidden className="text-success size-3.5" />
          ) : (
            <CircleAlertIcon aria-hidden className="size-3.5" />
          )}
          {TEST_MESSAGE[result.status]}
          {good && "ms" in result && result.ms !== undefined && (
            <span className="text-faint-foreground tabular-nums">
              {result.ms}ms
            </span>
          )}
        </p>
      )}
    </div>
  );
};

const KeyEditor = ({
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
  const inputId = useId();
  const hasUserKey = availability?.keySource === "user";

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
    <SettingsRow
      label="API key"
      description={
        editing ? undefined : hasUserKey ? (
          <span className="font-mono tracking-wider tabular-nums">
            ••••••••••••{availability?.hint}
          </span>
        ) : availability?.keySource === "server" ? (
          "Using the server's key. Add your own to use your quota."
        ) : (
          "Encrypted on the server and never sent back to the browser."
        )
      }
      className={cn(editing && "sm:flex-col sm:items-stretch")}
    >
      {editing ? (
        <form onSubmit={submit} className="flex w-full flex-col gap-1.5">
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
              className="h-8 font-mono"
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
            <p
              id={`${inputId}-error`}
              role="alert"
              className="text-destructive text-xs"
            >
              {error}
            </p>
          )}
        </form>
      ) : (
        <>
          {hasUserKey && (
            <Button
              variant="ghost"
              size="sm"
              onClick={remove}
              disabled={pending !== null}
              className="text-muted-foreground"
            >
              {pending === "remove" && <Spinner className="size-3.5" />}
              Remove
            </Button>
          )}
          <Button
            variant={hasUserKey ? "outline" : "default"}
            size="sm"
            onClick={() => setEditing(true)}
            disabled={!canStoreKeys || pending !== null}
          >
            {hasUserKey ? "Replace" : "Add key"}
          </Button>
        </>
      )}
    </SettingsRow>
  );
};

const formatContext = (tokens?: number) =>
  tokens
    ? tokens >= 1_000_000
      ? `${Math.round(tokens / 1_000_000)}M ctx`
      : `${Math.round(tokens / 1000)}K ctx`
    : null;

const ModelToggles = ({ models }: { models: AvailableModel[] }) => {
  const hidden = useModelPreferences((state) => state.hiddenModels);
  const setHidden = useModelPreferences((state) => state.setModelHidden);

  if (models.length === 0) {
    return (
      <p className="text-muted-foreground px-4 py-4 text-[13px]">
        No models found yet.
      </p>
    );
  }
  return (
    <ul className="divide-border/70 flex flex-col divide-y">
      {models.map((model) => {
        const meta = [
          formatContext(model.context),
          model.free && "free",
          model.vision && "vision",
        ].filter(Boolean);
        return (
          <li
            key={model.ref}
            className="flex min-h-11 items-center gap-3 px-4 py-1.5"
          >
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-[13px]" title={model.label}>
                {model.label}
              </span>
              {meta.length > 0 && (
                <span className="text-faint-foreground truncate font-mono text-[11px] tabular-nums">
                  {meta.join(" · ")}
                </span>
              )}
            </span>
            <Switch
              checked={!hidden.includes(model.ref)}
              onCheckedChange={(shown) => setHidden(model.ref, !shown)}
              aria-label={`Show ${model.label} in the model picker`}
            />
          </li>
        );
      })}
    </ul>
  );
};

const DetailBlock = ({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) => (
  <section className="flex flex-col gap-2">
    <h4 className="label-micro px-1">{title}</h4>
    <div className="bg-card edge-paper divide-border/70 flex flex-col divide-y rounded-lg">
      {children}
    </div>
  </section>
);

const ProviderDetail = ({
  provider,
  data,
}: {
  provider: ProviderInfo;
  data: AvailableModelsResponse | null;
}) => {
  const { ollamaBaseUrl, isLoading: settingsLoading } = useAiSettings();
  const tunnelUrl = useOllamaTunnelUrl();
  const status = describe(provider, data);
  const isOllama = provider.id === "ollama";
  const availability = data?.providers.find((p) => p.id === provider.id);
  const models = data?.models.filter((m) => m.provider === provider.id) ?? [];

  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-center gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border">
          <ProviderMark provider={provider.id} className="size-[18px]" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          <h3
            className="font-display truncate text-[18px] font-semibold tracking-[-0.02em]"
            title={provider.label}
          >
            {provider.label}
          </h3>
          {provider.note && (
            <span className="text-faint-foreground text-xs">
              {provider.note}
            </span>
          )}
        </div>
        <a
          href={provider.keyUrl}
          target="_blank"
          rel="noreferrer noopener"
          className="text-muted-foreground hover:text-foreground hover:bg-muted focus-visible:outline-ring inline-flex h-7 shrink-0 items-center gap-1 rounded-sm px-2 text-xs transition-colors duration-(--duration-fast) focus-visible:outline-2"
        >
          {isOllama ? "Get Ollama" : "Get a key"}
          <ExternalLinkIcon aria-hidden className="size-3.5 stroke-[1.5]" />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
      </header>

      <DetailBlock title="Connection">
        <SettingsRow
          label="Status"
          description={
            <span className="flex items-center gap-1.5 tabular-nums">
              <StatusDot tone={status.tone} />
              {status.text}
            </span>
          }
        >
          <TestConnection provider={provider.id} />
        </SettingsRow>
        {isOllama ? (
          <div className="px-4 py-3">
            {!settingsLoading && (
              <OllamaUrlForm
                key={ollamaBaseUrl ?? ""}
                current={ollamaBaseUrl}
                placeholder={data?.ollama.baseUrl ?? "http://localhost:11434"}
              />
            )}
          </div>
        ) : (
          <KeyEditor
            key={availability?.hint ?? "none"}
            provider={provider}
            availability={availability}
            canStoreKeys={data?.canStoreKeys ?? true}
          />
        )}
      </DetailBlock>

      {isOllama && tunnelUrl && <TunnelHint baseUrl={tunnelUrl} />}
      {isOllama && data?.ollama.status !== "running" && (
        <section className="flex flex-col gap-2">
          <h4 className="label-micro px-1">Set up</h4>
          <p className="text-muted-foreground px-1 text-[13px]">
            Install Ollama, start it, then pull a coding model:
          </p>
          <CopyCommand command="ollama pull qwen2.5-coder:7b" />
        </section>
      )}

      <DetailBlock title={`Models · ${models.length}`}>
        <ModelToggles models={models} />
      </DetailBlock>
    </div>
  );
};

/* ───────────────────────────── page ───────────────────────────── */

const DetailSkeleton = () => (
  <div className="flex flex-col gap-5" aria-busy="true">
    <div className="flex items-center gap-3">
      <div className="bg-muted size-9 rounded-lg" />
      <div className="bg-muted h-4 w-32 rounded-sm" />
    </div>
    <div className="bg-card edge-paper h-28 rounded-lg" />
    <div className="bg-card edge-paper h-40 rounded-lg" />
  </div>
);

/** Settings → Providers: a provider list beside the selected provider's detail. */
export const ProvidersSection = () => {
  const { data, error, refresh, isLoading } = useAvailableModels();
  const isMobile = useIsMobile();
  const [selected, setSelected] = useState<ProviderId>("google");
  const [mobileDetail, setMobileDetail] = useState(false);
  const provider =
    PROVIDER_LIST.find((entry) => entry.id === selected) ?? PROVIDER_LIST[0];
  const connected =
    data?.providers.filter((entry) => entry.keySource === "user").length ?? 0;

  const showList = !isMobile || !mobileDetail;
  const showDetail = !isMobile || mobileDetail;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex min-h-7 items-center justify-between gap-3">
        <p className="text-muted-foreground text-[13px] tabular-nums">
          {data
            ? `${connected} of ${PROVIDER_LIST.length - 1} keys connected`
            : "Loading providers…"}
        </p>
        <CheckedButton />
      </div>

      {data && !data.canStoreKeys && (
        <p className="bg-warning/10 rounded-md px-3 py-2 text-[12px]">
          This server has no FLINT_ENCRYPTION_KEY, so personal keys can’t be
          saved.
        </p>
      )}
      {error && (
        <div
          role="alert"
          className="bg-destructive/10 flex items-center gap-3 rounded-md px-3 py-2 text-[12px]"
        >
          <CircleAlertIcon
            aria-hidden
            className="text-destructive size-4 shrink-0"
          />
          <span className="flex-1">{error}</span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void refresh()}
            disabled={isLoading}
          >
            Retry
          </Button>
        </div>
      )}

      <div className="grid gap-5 md:grid-cols-[15rem_minmax(0,1fr)]">
        {showList && (
          <nav aria-label="Providers" className="min-w-0">
            <ul className="flex flex-col gap-0.5">
              {PROVIDER_LIST.map((entry) => (
                <ProviderListRow
                  key={entry.id}
                  provider={entry}
                  data={data}
                  selected={!isMobile && entry.id === provider.id}
                  onSelect={() => {
                    setSelected(entry.id);
                    setMobileDetail(true);
                  }}
                />
              ))}
            </ul>
          </nav>
        )}
        {showDetail && (
          <div className="flex min-w-0 flex-col gap-3">
            {isMobile && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-muted-foreground -ml-2 self-start pointer-coarse:h-10"
                    onClick={() => setMobileDetail(false)}
                  >
                    <ArrowLeftIcon className="size-4 stroke-[1.5]" />
                    All providers
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Back to the provider list</TooltipContent>
              </Tooltip>
            )}
            {data ? (
              <ProviderDetail
                key={provider.id}
                provider={provider}
                data={data}
              />
            ) : (
              <DetailSkeleton />
            )}
          </div>
        )}
      </div>
    </div>
  );
};
