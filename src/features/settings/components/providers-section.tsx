"use client";

import { formatDistanceToNowStrict } from "date-fns";
import {
  ArrowLeftIcon,
  ChevronRightIcon,
  CheckIcon,
  CircleAlertIcon,
  ExternalLinkIcon,
  RefreshCwIcon,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useIsNarrow } from "@/hooks/use-is-narrow";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  PROVIDER_LIST,
  type AvailableModel,
  type AvailableModelsResponse,
  type ProviderAvailability,
  type ProviderId,
  type ProviderInfo,
} from "@/lib/ai/model-ref";
import {
  DeployTargetDetail,
  DeployTargetRows,
} from "@/features/deploy/components/deploy-provider-settings";
import {
  FigmaDetail,
  FigmaRow,
} from "@/features/figma/components/figma-settings";
import { cn } from "@/lib/utils";
import { errorText } from "@/lib/error-text";

import { useAiSettings, useAvailableModels } from "../hooks/use-ai-settings";
import { formatContextTokens } from "../lib/format-context";
import {
  rehydrateModelPreferences,
  useModelPreferences,
} from "../store/use-model-preferences";
import {
  useSettingsDialog,
  type SettingsPage,
} from "../store/use-settings-dialog";
import { AiOffNotice } from "./ai-off-notice";
import { CopyCommand } from "./copy-command";
import {
  OllamaUrlForm,
  TunnelHint,
  useOllamaTunnelUrl,
} from "./local-models-section";
import { ProviderMark } from "./provider-mark";
import { SecretForm } from "./secret-form";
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

/** True when the provider has a key (or, for Ollama, a running server). */
const isUsable = (provider: ProviderId, data: AvailableModelsResponse | null) =>
  Boolean(data?.providers.find((entry) => entry.id === provider)?.available);

const SETUP_HINT = (provider: ProviderInfo) =>
  provider.id === "ollama"
    ? "Start Ollama to show its models in the picker"
    : `Add your ${provider.label} key to show its models in the picker`;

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
  let checkLabel = "Check";
  if (isLoading) checkLabel = "Checking…";
  else if (checked) checkLabel = `Checked ${checked}`;
  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={() => void refresh()}
      disabled={isLoading}
      aria-label="Check providers again"
      className="text-muted-foreground -mr-2 h-7 gap-1.5 px-2 text-xs font-normal tabular-nums pointer-coarse:h-10"
    >
      <RefreshCwIcon
        aria-hidden
        className={cn("size-3.5 stroke-[1.5]", isLoading && "animate-spin")}
      />
      {checkLabel}
    </Button>
  );
};

/* ───────────────────────────── list ───────────────────────────── */

/**
 * "Show in the model picker". Off and disabled until the provider is usable,
 * with a tooltip saying what to do first (Cursor-style).
 */
const PickerSwitch = ({
  provider,
  usable,
  className,
}: {
  provider: ProviderInfo;
  usable: boolean;
  className?: string;
}) => {
  const enabled = useModelPreferences(
    (state) => !state.disabledProviders.includes(provider.id),
  );
  const setEnabled = useModelPreferences((state) => state.setProviderEnabled);
  const control = (
    <Switch
      checked={usable && enabled}
      disabled={!usable}
      onCheckedChange={(value) => setEnabled(provider.id, value)}
      aria-label={`Show ${provider.label} models in the picker`}
      className={className}
    />
  );
  if (usable) return control;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {/* Disabled buttons fire no pointer events; the span carries the tooltip. */}
        <span
          tabIndex={0}
          className="focus-visible:outline-ring relative inline-flex rounded-full outline-none focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          {control}
        </span>
      </TooltipTrigger>
      <TooltipContent side="top">{SETUP_HINT(provider)}</TooltipContent>
    </Tooltip>
  );
};

const ProviderListRow = ({
  provider,
  data,
  selected,
  onSelect,
  opensPage = false,
}: {
  provider: ProviderInfo;
  data: AvailableModelsResponse | null;
  selected: boolean;
  onSelect: () => void;
  /** List-then-detail layout: a chevron says the row opens a page. */
  opensPage?: boolean;
}) => {
  const enabled = useModelPreferences(
    (state) => !state.disabledProviders.includes(provider.id),
  );
  const status = describe(provider, data);
  const usable = isUsable(provider.id, data);
  const shown = usable && enabled;

  return (
    <li
      className={cn(
        "relative flex min-h-13 items-center gap-3 rounded-md px-3 transition-colors duration-(--duration-fast) pointer-coarse:min-h-14",
        selected ? "bg-muted" : "hover:bg-muted/50",
      )}
    >
      <button
        type="button"
        onClick={onSelect}
        data-provider={provider.id}
        aria-current={selected || undefined}
        className="focus-visible:outline-ring focus-visible:before:outline-ring flex min-w-0 flex-1 items-center gap-3 rounded-sm py-2 text-left outline-none before:absolute before:inset-0 before:rounded-md focus-visible:before:outline-2 focus-visible:before:-outline-offset-2"
      >
        <span
          className={cn(
            "bg-background flex size-7 shrink-0 items-center justify-center rounded-md border",
            shown ? "text-foreground" : "text-muted-foreground",
          )}
        >
          <ProviderMark provider={provider.id} />
        </span>
        <span className="flex min-w-0 flex-col gap-0.5">
          <span
            className="truncate text-[13px] leading-tight font-medium"
            title={provider.label}
          >
            {provider.label}
          </span>
          <span
            className="text-muted-foreground flex min-w-0 items-center gap-1.5 text-xs leading-tight"
            title={status.text}
          >
            <StatusDot tone={usable && !enabled ? "off" : status.tone} />
            <span className="truncate tabular-nums">
              {usable && !enabled ? "Hidden from the picker" : status.text}
            </span>
          </span>
        </span>
      </button>
      <PickerSwitch provider={provider} usable={usable} className="relative" />
      {opensPage && (
        <ChevronRightIcon
          aria-hidden
          className="text-faint-foreground -mr-1 size-4 shrink-0 stroke-[1.5]"
        />
      )}
    </li>
  );
};

/* ───────────────────────────── detail ───────────────────────────── */

type TestResult =
  | { status: "valid"; ms?: number }
  | {
      status:
        | "invalid"
        | "unverified"
        | "missing"
        | "error"
        | "unreachable"
        | "blocked";
    };

const TEST_MESSAGE: Record<TestResult["status"], string> = {
  valid: "Connected.",
  unreachable: "Couldn't reach Ollama. Check it's running and the URL.",
  blocked: "This server isn't allowed to reach that URL.",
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
        const latest = await refresh();
        if (!latest) setResult({ status: "error" });
        else if (latest.ollama.status === "running") {
          setResult({ status: "valid" });
        } else setResult({ status: latest.ollama.status });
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
  const message =
    result?.status === "valid" && provider !== "ollama"
      ? "Connected. The key works."
      : result && TEST_MESSAGE[result.status];
  return (
    <div className="flex flex-col items-start gap-1.5 sm:items-end">
      <Button variant="outline" size="sm" onClick={run} disabled={pending}>
        {pending && <Spinner className="size-3.5" />}
        {pending ? "Testing…" : "Test connection"}
      </Button>
      {result && (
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
          {message}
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
  const [pending, setPending] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const inputId = useId();
  const hasUserKey = availability?.keySource === "user";

  const close = () => {
    setEditing(false);
    setApiKey("");
    setError(null);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setPending(true);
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
      setError(errorText(cause, "Couldn't save the key"));
    } finally {
      setPending(false);
    }
  };

  let description: React.ReactNode;
  if (editing) description = undefined;
  else if (hasUserKey) {
    description = (
      <span className="font-mono tracking-wider tabular-nums">
        ••••••••••••{availability?.hint}
      </span>
    );
  } else if (availability?.keySource === "server") {
    description = "Using the server's key. Add your own to use your quota.";
  } else {
    description = "Encrypted on the server and never sent back to the browser.";
  }

  return (
    <SettingsRow
      label="API key"
      description={description}
      className={cn(editing && "sm:flex-col sm:items-stretch")}
    >
      {editing ? (
        <SecretForm onSubmit={submit}>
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
              disabled={!apiKey.trim() || pending}
            >
              {pending && <Spinner className="size-3.5" />}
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
        </SecretForm>
      ) : (
        <>
          {hasUserKey && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setConfirming(true)}
              className="text-muted-foreground"
            >
              Remove…
            </Button>
          )}
          <Button
            variant={hasUserKey ? "outline" : "default"}
            size="sm"
            data-edit-secret
            onClick={() => setEditing(true)}
            disabled={!canStoreKeys}
          >
            {hasUserKey ? "Replace" : "Add key"}
          </Button>
        </>
      )}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Remove your ${provider.label} key?`}
        action="Remove key"
        onConfirm={() => removeKey(provider.id)}
        failed="Couldn't remove the key. Try again."
      >
        You can&apos;t use it from Flint until you add a key again. The key
        itself stays valid at {provider.label}.
      </ConfirmDialog>
    </SettingsRow>
  );
};

const formatContext = (tokens?: number) =>
  tokens ? `${formatContextTokens(tokens)} ctx` : null;

const ModelToggles = ({
  models,
  locked,
}: {
  models: AvailableModel[];
  /** Listed without toggles: the provider can't be used or is hidden. */
  locked?: boolean;
}) => {
  const hidden = useModelPreferences((state) => state.hiddenModels);
  const setHidden = useModelPreferences((state) => state.setModelHidden);

  if (models.length === 0) {
    return (
      <p className="text-muted-foreground px-4 py-3 text-[13px]">
        No models found yet.
      </p>
    );
  }
  return (
    <>
      {models.map((model) => {
        const meta = [
          formatContext(model.context),
          model.free && "free",
          model.vision && "vision",
        ].filter(Boolean);
        return (
          <div
            key={model.ref}
            className="flex min-h-11 items-center gap-3 px-4 py-1.5"
          >
            <span className="flex min-w-0 flex-1 flex-col">
              <span
                className={cn(
                  "truncate text-[13px]",
                  locked && "text-muted-foreground",
                )}
                title={model.label}
              >
                {model.label}
              </span>
              {meta.length > 0 && (
                <span className="text-faint-foreground truncate font-mono text-[11px] tabular-nums">
                  {meta.join(" · ")}
                </span>
              )}
            </span>
            {!locked && (
              <Switch
                checked={!hidden.includes(model.ref)}
                onCheckedChange={(shown) => setHidden(model.ref, !shown)}
                aria-label={`Show ${model.label} in the model picker`}
              />
            )}
          </div>
        );
      })}
    </>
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
  const usable = isUsable(provider.id, data);
  const enabled = useModelPreferences(
    (state) => !state.disabledProviders.includes(provider.id),
  );
  // Per-model toggles only mean something once the provider shows in the picker.
  const locked = !usable || !enabled;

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
          className="text-muted-foreground hover:text-foreground hover:bg-muted focus-visible:outline-ring -mr-2 inline-flex h-7 shrink-0 items-center gap-1 rounded-sm px-2 text-xs transition-colors duration-(--duration-fast) focus-visible:outline-2"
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
          {(isOllama || availability?.keySource) && (
            <TestConnection provider={provider.id} />
          )}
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
        <SettingsRow
          inline
          label="Show in the model picker"
          description={
            usable
              ? "Off hides every model from this provider."
              : `${SETUP_HINT(provider)}.`
          }
        >
          <PickerSwitch provider={provider} usable={usable} />
        </SettingsRow>
        <ModelToggles models={models} locked={locked} />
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
  useEffect(rehydrateModelPreferences, []);
  const isMobile = useIsMobile();
  // Below ~40rem of its own width the list and detail don't fit side by side,
  // so it works like on a phone: the list, then one provider with a back link.
  const [layoutRef, isNarrow] = useIsNarrow<HTMLDivElement>(640);
  const compact = isMobile || isNarrow;
  // In the store, so that a link about one provider's key opens on it, also
  // when this section already shows another.
  const page = useSettingsDialog((state) => state.page);
  const setPage = useSettingsDialog((state) => state.setPage);
  const picked = PROVIDER_LIST.find((entry) => entry.id === page)?.id;
  /** What is open instead of a model provider. */
  const service =
    page === "figma" || page === "vercel" || page === "netlify" ? page : null;
  // Until one is picked, open the first provider that works.
  const selected =
    picked ??
    PROVIDER_LIST.find((entry) => isUsable(entry.id, data))?.id ??
    "google";
  const provider =
    PROVIDER_LIST.find((entry) => entry.id === selected) ?? PROVIDER_LIST[0];
  const ready = data?.providers.filter((entry) => entry.available).length ?? 0;

  // One replaces the other in the narrow layout: focus goes along.
  const layout = useRef<HTMLDivElement>(null);
  const setLayout = useCallback(
    (node: HTMLDivElement | null) => {
      layout.current = node;
      return layoutRef(node);
    },
    [layoutRef],
  );
  const focusNext = (selector: string) =>
    requestAnimationFrame(() =>
      layout.current?.querySelector<HTMLElement>(selector)?.focus(),
    );
  const open = (next: SettingsPage) => {
    setPage(next);
    if (compact) focusNext("[data-providers-back]");
  };
  const back = () => {
    setPage(null);
    focusNext(`[data-provider="${page}"]`);
  };

  const showList = !compact || !page;
  const showDetail = !compact || page !== null;

  let detail: React.ReactNode = <DetailSkeleton />;
  if (service === "figma") {
    detail = <FigmaDetail />;
  } else if (service) {
    detail = <DeployTargetDetail key={service} target={service} />;
  } else if (data) {
    detail = (
      <ProviderDetail key={provider.id} provider={provider} data={data} />
    );
  }

  return (
    <div ref={setLayout} className="flex flex-col gap-4">
      <AiOffNotice />
      <div className="flex min-h-7 items-center justify-between gap-3">
        <p className="text-muted-foreground text-[13px] tabular-nums">
          {data ? (
            <>
              <span className="text-foreground font-medium">{ready}</span> of{" "}
              {PROVIDER_LIST.length} providers connected
            </>
          ) : (
            "Loading providers…"
          )}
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

      <div
        className={cn(
          "grid gap-5",
          !compact &&
            "grid-cols-[14rem_minmax(0,1fr)] gap-6 xl:grid-cols-[15rem_minmax(0,1fr)]",
        )}
      >
        {showList && (
          <nav
            aria-label="Providers"
            className={cn("min-w-0", !compact && "sticky top-0 self-start")}
          >
            <ul className="flex flex-col gap-0.5">
              {PROVIDER_LIST.map((entry) => (
                <ProviderListRow
                  key={entry.id}
                  provider={entry}
                  data={data}
                  selected={!compact && !service && entry.id === provider.id}
                  opensPage={compact}
                  onSelect={() => open(entry.id)}
                />
              ))}
              <DeployTargetRows
                selected={compact || service === "figma" ? null : service}
                onSelect={open}
              />
              <FigmaRow
                selected={!compact && service === "figma"}
                onSelect={() => open("figma")}
              />
            </ul>
          </nav>
        )}
        {showDetail && (
          <div className="flex min-w-0 flex-col gap-3">
            {compact && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-muted-foreground -ml-2 self-start pointer-coarse:h-10"
                    data-providers-back
                    onClick={back}
                  >
                    <ArrowLeftIcon className="size-4 stroke-[1.5]" />
                    All providers
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Back to the provider list</TooltipContent>
              </Tooltip>
            )}
            {detail}
          </div>
        )}
      </div>
    </div>
  );
};
