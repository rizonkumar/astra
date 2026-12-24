"use client";

import { useMutation, useQuery } from "convex/react";
import {
  BotIcon,
  CheckIcon,
  CodeXmlIcon,
  FolderOpenIcon,
  LayoutTemplateIcon,
  ArrowDownIcon,
  XIcon,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { FaGithub } from "react-icons/fa";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { usePreferredLayout } from "@/features/agent/hooks/use-preferred-layout";
import type { WorkspaceLayout } from "@/features/agent/lib/routes";
import { ModelPicker } from "@/features/settings/components/model-picker";
import {
  useAiSettings,
  useAvailableModels,
} from "@/features/settings/hooks/use-ai-settings";
import { safeLocalStorage } from "@/features/settings/lib/safe-storage";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import { connectModel } from "../store/use-connect-model";

/**
 * Whether the dashboard shows Getting started: while the user has no
 * projects (until they dismiss it), or whenever they reopened it from the
 * account menu. Undefined while loading, so nothing flashes in.
 */
const NOOP = () => {};

export const useGettingStarted = (projectCount: number | undefined) => {
  const settings = useQuery(api.settings.get);
  const update = useMutation(api.settings.update);
  const dismiss = useCallback(
    () =>
      void update({ onboarding: "dismissed" }).catch(() =>
        toast.error("Couldn't save that. Try again."),
      ),
    [update],
  );
  if (settings === undefined || projectCount === undefined) {
    return { visible: undefined, dismiss: NOOP };
  }
  const visible =
    settings.onboarding === "open" ||
    (settings.onboarding === null && projectCount === 0);
  return { visible, dismiss };
};

/** Reopens Getting started on the dashboard (account menu). */
export const useReopenGettingStarted = () => {
  const update = useMutation(api.settings.update);
  return useCallback(() => update({ onboarding: "open" }), [update]);
};

/** Saving a choice can fail (offline, signed out); say so instead of dropping it. */
const saveFailed = () => toast.error("Couldn't save that. Try again.");

const Step = ({
  index,
  done,
  title,
  detail,
  children,
}: {
  index: number;
  done: boolean;
  title: string;
  detail: ReactNode;
  children: ReactNode;
}) => (
  <li className="grid grid-cols-[20px_minmax(0,1fr)] gap-x-3 gap-y-3 px-4 py-3.5 sm:grid-cols-[20px_minmax(0,1fr)_auto] sm:items-center sm:px-5">
    <span
      aria-hidden
      className={cn(
        "flex size-5 items-center justify-center rounded-full font-mono text-[11px] tabular-nums transition-colors duration-(--duration-fast)",
        done ? "bg-foreground text-background" : "text-muted-foreground border",
      )}
    >
      {done ? <CheckIcon className="size-3 stroke-[2]" /> : index}
    </span>
    <div className="flex min-w-0 flex-col gap-0.5">
      <p className="text-[13.5px] font-medium">
        {title}
        {done && <span className="sr-only"> (done)</span>}
      </p>
      <div className="text-muted-foreground text-[13px] leading-5">
        {detail}
      </div>
    </div>
    <div className="col-start-2 flex flex-wrap items-center gap-1.5 sm:col-start-3 sm:justify-end">
      {children}
    </div>
  </li>
);

/** Ollama's detected models, or why there are none, in a few words. */
const ModelDetail = () => {
  const { data, isLoading } = useAvailableModels();
  if (!data && isLoading) {
    // As tall as the line of text that replaces it.
    return (
      <div className="flex h-5 items-center">
        <Skeleton className="h-3 w-48" />
      </div>
    );
  }
  if (!data)
    return <>Pick the model the agent uses. You can change it any time.</>;
  const local = data.models.filter(
    (model) => model.provider === "ollama" && model.available,
  );
  if (local.length > 0) {
    const names = local
      .slice(0, 3)
      .map((model) => model.id.replace(/:latest$/, ""));
    const more = local.length - names.length;
    return (
      <>
        Ollama is running with{" "}
        <span className="text-foreground font-mono text-[12px]">
          {names.join(", ")}
        </span>
        {more > 0 ? ` and ${more} more` : ""}. Or add a provider&apos;s key.
      </>
    );
  }
  return data.ollama.status === "running" ? (
    <>
      Ollama is running but has no models yet. Add a provider&apos;s key
      instead.
    </>
  ) : (
    <>Gemini and Groq have free keys. Or run a model on your own machine.</>
  );
};

const LAYOUTS: {
  value: WorkspaceLayout;
  label: string;
  icon: typeof BotIcon;
}[] = [
  { value: "editor", label: "Editor", icon: CodeXmlIcon },
  { value: "agent", label: "Agent", icon: BotIcon },
];

const LayoutChoice = () => {
  const { preferredLayout, setPreferredLayout } = usePreferredLayout();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const choose = (value: WorkspaceLayout) =>
    void setPreferredLayout(value).catch(saveFailed);

  // A radio group is one tab stop; arrows move the choice and the focus.
  const onKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    let step = 0;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") step = 1;
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") step = -1;
    if (!step) return;
    event.preventDefault();
    const next = (index + step + LAYOUTS.length) % LAYOUTS.length;
    refs.current[next]?.focus();
    choose(LAYOUTS[next].value);
  };

  return (
    <div
      role="radiogroup"
      aria-label="Default layout"
      className="bg-background flex h-8 items-center rounded-md border p-0.5 pointer-coarse:h-11.5"
    >
      {LAYOUTS.map((option, index) => {
        const selected = preferredLayout === option.value;
        return (
          <button
            key={option.value}
            ref={(element) => {
              refs.current[index] = element;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => choose(option.value)}
            onKeyDown={(event) => onKeyDown(event, index)}
            className={cn(
              "focus-visible:outline-ring flex h-full items-center gap-1.5 rounded-sm px-2.5 text-xs transition-colors duration-(--duration-fast) focus-visible:outline-2 pointer-coarse:px-3.5 [&_svg]:size-3.5 [&_svg]:stroke-[1.5]",
              selected
                ? "bg-muted text-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <option.icon aria-hidden />
            {option.label}
          </button>
        );
      })}
    </div>
  );
};

/** The card unmounts on dismiss; park focus on the page instead of <body>. */
const dismissKeepingFocus = (onDismiss: () => void) => () => {
  const page = document.querySelector<HTMLElement>("main");
  onDismiss();
  if (page) {
    page.tabIndex = -1;
    page.focus({ preventScroll: true });
  }
};

interface GettingStartedProps {
  onDismiss: () => void;
  onPrompt: () => void;
  onTemplate: () => void;
  onOpenLocal: () => void;
  onImport: () => void;
  /** Step 3 is done once a project exists. */
  projectCount: number;
}

/**
 * The first-run welcome, inline on the dashboard: pick a model, choose the
 * layout projects open in, then start. Quiet, skippable, never a modal.
 */
const GettingStarted = ({
  onDismiss,
  onPrompt,
  onTemplate,
  onOpenLocal,
  onImport,
  projectCount,
}: GettingStartedProps) => {
  const { chatModel, setChatModel } = useAiSettings();
  const { data } = useAvailableModels();
  const settings = useQuery(api.settings.get);
  const modelReady = Boolean(
    data?.models.some((model) => model.ref === chatModel && model.available),
  );
  const layoutSaved = settings?.preferredLayoutSaved ?? false;
  const started = projectCount > 0;
  const dismiss = dismissKeepingFocus(onDismiss);

  if (modelReady && layoutSaved && started) {
    return (
      <section
        aria-label="Getting started"
        className="bg-sidebar animate-in fade-in-0 flex h-11 items-center gap-2.5 rounded-lg border pr-2 pl-4 duration-(--duration-normal) motion-reduce:animate-none sm:pl-5"
      >
        <span
          aria-hidden
          className="bg-foreground text-background flex size-5 items-center justify-center rounded-full"
        >
          <CheckIcon className="size-3 stroke-[2]" />
        </span>
        <p className="text-[13.5px] font-medium">You&apos;re set up</p>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={dismiss}
          className="text-muted-foreground hover:text-foreground ml-auto h-7 px-2 text-xs pointer-coarse:h-10"
        >
          Dismiss
        </Button>
      </section>
    );
  }

  return (
    <section
      aria-labelledby="getting-started-heading"
      className="bg-sidebar animate-in fade-in-0 rounded-lg border duration-(--duration-normal) motion-reduce:animate-none"
    >
      <header className="flex items-center gap-3 border-b py-2.5 pr-2 pl-4 sm:pl-5">
        <h2
          id="getting-started-heading"
          className="font-display text-[15px] font-semibold tracking-[-0.01em]"
        >
          Getting started
        </h2>
        <span className="text-faint-foreground hidden text-[13px] sm:inline">
          Three steps, about a minute
        </span>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={dismiss}
              className="text-muted-foreground hover:text-foreground ml-auto h-7 gap-1 px-2 text-xs pointer-coarse:h-10"
            >
              Skip
              <XIcon className="size-3.5" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            Hide for good. Reopen it from the account menu.
          </TooltipContent>
        </Tooltip>
      </header>
      <ol className="divide-y">
        <Step
          index={1}
          done={modelReady}
          title="Connect a model"
          detail={<ModelDetail />}
        >
          {!modelReady && (
            <Button
              type="button"
              size="sm"
              onClick={() => void connectModel()}
              className="h-8 px-2.5 text-xs pointer-coarse:h-10"
            >
              Add your key
            </Button>
          )}
          <div className="bg-background flex h-8 items-center rounded-md border px-1 pointer-coarse:h-10">
            <ModelPicker
              purpose="chat"
              value={chatModel}
              onChange={(ref) => void setChatModel(ref).catch(saveFailed)}
              plain
            />
          </div>
        </Step>
        <Step
          index={2}
          done={layoutSaved}
          title="Choose your layout"
          detail="Where projects open: the Editor with the agent beside it, or the Agent view."
        >
          <LayoutChoice />
        </Step>
        <Step
          index={3}
          done={started}
          title="Start something"
          detail="Describe an app, start from a template, or bring code you have."
        >
          {/* The white button is the next step's: not a done one's, nor beside
              "Add your key". */}
          <Button
            type="button"
            size="sm"
            variant={modelReady && !started ? "default" : "outline"}
            onClick={onPrompt}
            className="h-8 px-2.5 text-xs pointer-coarse:h-10"
          >
            <ArrowDownIcon />
            Describe it
          </Button>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                aria-label="Start from a template"
                onClick={onTemplate}
                className="pointer-coarse:size-10"
              >
                <LayoutTemplateIcon />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Start from a template</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                aria-label="Open a local folder"
                onClick={onOpenLocal}
                className="pointer-coarse:size-10"
              >
                <FolderOpenIcon />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Open a local folder</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                aria-label="Import from GitHub"
                onClick={onImport}
                className="pointer-coarse:size-10"
              >
                <FaGithub />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Import from GitHub</TooltipContent>
          </Tooltip>
        </Step>
      </ol>
    </section>
  );
};

const HEIGHT_KEY = "flint-getting-started-height";
const storage = safeLocalStorage();
const subscribeNever = () => () => {};
const readHeight = () => Number(storage.getItem(HEIGHT_KEY)) || 0;

/**
 * Getting started, or the space it took last time while we don't yet know
 * whether (or in which form) it shows, so the page below doesn't move.
 */
export const GettingStartedSlot = ({
  visible,
  ...props
}: GettingStartedProps & { visible: boolean | undefined }) => {
  const { data, error } = useAvailableModels();
  const settings = useQuery(api.settings.get);
  const lastHeight = useSyncExternalStore(subscribeNever, readHeight, () => 0);
  const ref = useRef<HTMLDivElement>(null);

  // With the other two steps done, the models decide between the full card
  // and the one-line "You're set up".
  const formUnknown =
    !data &&
    !error &&
    props.projectCount > 0 &&
    Boolean(settings?.preferredLayoutSaved);
  const shown = visible === true && !formUnknown;

  useEffect(() => {
    if (visible === false) storage.removeItem(HEIGHT_KEY);
    const element = ref.current;
    if (!shown || !element) return;
    const observer = new ResizeObserver(() =>
      storage.setItem(HEIGHT_KEY, String(element.offsetHeight)),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [visible, shown]);

  if (shown) {
    return (
      <div ref={ref}>
        <GettingStarted {...props} />
      </div>
    );
  }
  if (visible === false || !lastHeight) return null;
  return <div aria-hidden style={{ height: lastHeight }} />;
};
