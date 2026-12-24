"use client";

import { useQuery } from "convex/react";
import {
  ArrowLeftIcon,
  CheckIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  CopyIcon,
  ExternalLinkIcon,
} from "lucide-react";
import {
  type ReactNode,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useNow } from "@/features/agent/hooks/use-now";
import { focusAgent } from "@/features/editor/lib/agent-bridge";
import { useProjectAccess } from "@/features/members/hooks/use-project-access";
import { IconButton } from "@/features/projects/components/workspace/icon-button";
import { useProject } from "@/features/projects/hooks/use-projects";
import { openSettings } from "@/features/settings/store/use-settings-dialog";
import { errorText } from "@/lib/error-text";
import { formatAgo } from "@/lib/format";
import { cn } from "@/lib/utils";
import { SettingsLink } from "@/features/settings/components/settings-link";

import { api } from "../../../../convex/_generated/api";
import type { Doc, Id } from "../../../../convex/_generated/dataModel";
import { startDeploy } from "../lib/requests";
import { safeHttpUrl } from "../lib/safe-url";
import {
  DEPLOY_TARGETS,
  DEPLOY_TARGET_LIST,
  FRAMEWORKS,
  detectFramework,
  isFinished,
  netlifyPublishDir,
  normalizeDeployName,
  type BuildSettings,
  type DeployStatus,
  type DeployTargetId,
  type FrameworkId,
} from "../lib/targets";
import { useDeployDialog } from "../store/use-deploy-dialog";
import { DeployFailureActions } from "./deploy-failure-actions";
import { DeployFixWatcher } from "./deploy-fix-watcher";
import { DeployLog } from "./deploy-log";
import { DeployTokenForm, TokenLink } from "./deploy-token-form";

type Deployment = Doc<"deployments">;

const STATUS_LABEL: Record<DeployStatus, string> = {
  queued: "Queued",
  uploading: "Uploading",
  building: "Building",
  ready: "Ready",
  error: "Failed",
  canceled: "Cancelled",
};

const StatusDot = ({ status }: { status: DeployStatus }) => (
  <span
    aria-hidden
    className={cn(
      "size-1.5 shrink-0 rounded-full",
      status === "ready" && "bg-success",
      status === "error" && "bg-destructive",
      status === "canceled" && "border-faint-foreground border",
      !isFinished(status) && "bg-foreground/70 animate-pulse",
    )}
  />
);

/** Relative time that refreshes while the dialog stays open. */
const Ago = ({ time }: { time: number }) => {
  useNow(15_000);
  return <>{formatAgo(time)}</>;
};

/* ───────────────────────────── form ───────────────────────────── */

/** Detects the framework from the project's root files. */
const useDetectedFramework = (projectId: Id<"projects">) => {
  const files = useQuery(api.files.getFiles, { projectId });
  return useMemo(() => {
    if (!files) return null;
    const root = files.filter((file) => !file.parentId && file.type === "file");
    const pkg = root.find((file) => file.name === "package.json");
    return detectFramework(
      root.map((file) => file.name),
      pkg?.content ?? null,
    );
  }, [files]);
};

const defaultsFor = (framework: FrameworkId): BuildSettings => ({
  framework,
  ...FRAMEWORKS[framework].defaults,
});

const Field = ({
  label,
  hint,
  children,
  htmlFor,
}: {
  label: string;
  hint?: string;
  htmlFor: string;
  children: React.ReactNode;
}) => (
  <div className="flex flex-col gap-1.5">
    <Label htmlFor={htmlFor} className="text-[13px] font-medium">
      {label}
    </Label>
    {children}
    {hint && <p className="text-faint-foreground text-xs">{hint}</p>}
  </div>
);

const DeployForm = ({
  projectId,
  projectName,
  target,
  onTarget,
  onStarted,
  history,
  onShow,
}: {
  projectId: Id<"projects">;
  projectName: string;
  target: DeployTargetId;
  onTarget: (target: DeployTargetId) => void;
  onStarted: (id: Id<"deployments">) => void;
  history: Deployment[] | undefined;
  onShow: (id: Id<"deployments">) => void;
}) => {
  const ids = {
    name: useId(),
    framework: useId(),
    build: useId(),
    output: useId(),
    install: useId(),
    env: useId(),
  };
  const tokens = useQuery(api.deployments.tokens);
  const detected = useDetectedFramework(projectId);
  const [name, setName] = useState(projectName);
  const [settings, setSettings] = useState<BuildSettings | null>(null);
  const env = useQuery(api.projectEnv.summary, { projectId });
  const [includeEnv, setIncludeEnv] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const info = DEPLOY_TARGETS[target];
  const token = tokens?.find((entry) => entry.target === target);
  const current = settings ?? (detected ? defaultsFor(detected) : null);
  const slug = normalizeDeployName(target, name);
  const publishDir = current ? netlifyPublishDir(current) : "";

  const set = (patch: Partial<BuildSettings>) =>
    current && setSettings({ ...current, ...patch });

  const deploy = async () => {
    if (!current) return;
    setPending(true);
    setError(null);
    try {
      onStarted(
        await startDeploy({
          projectId,
          target,
          name,
          settings: current,
          includeEnv: includeEnv && Boolean(env),
        }),
      );
    } catch (cause) {
      setError(errorText(cause, "Couldn't start the deploy. Try again."));
    } finally {
      setPending(false);
    }
  };

  let nameHint: string | undefined;
  if (slug !== name.trim()) nameHint = `Deploys as ${slug}`;
  else if (target === "netlify")
    nameHint = `Site: ${slug}.netlify.app (if free)`;

  let content: ReactNode = null;
  if (tokens === undefined) {
    content = (
      <div className="flex flex-col gap-2" aria-busy="true">
        <Skeleton className="h-4 w-48" />
        <Skeleton className="h-8 w-full" />
      </div>
    );
  } else if (!token) {
    content = (
      <section
        aria-label={`Connect ${info.label}`}
        className="bg-card edge-paper flex flex-col gap-3 rounded-lg p-4"
      >
        <div className="flex flex-col items-start gap-1 sm:flex-row sm:justify-between sm:gap-3">
          <div className="flex min-w-0 flex-col gap-1">
            <h3 className="text-[13px] font-medium">
              Connect {info.label} to deploy
            </h3>
            <p className="text-muted-foreground text-xs leading-relaxed">
              {info.tokenHelp} Flint encrypts it on the server and never sends
              it back to the browser.
            </p>
          </div>
          <TokenLink
            target={target}
            className="-ml-2 sm:-mt-1 sm:-mr-2 sm:ml-0"
          />
        </div>
        <DeployTokenForm key={target} target={target} autoFocus />
      </section>
    );
  } else {
    content = (
      <>
        <p className="text-muted-foreground flex min-w-0 items-center gap-1.5 text-xs">
          <StatusDot status="ready" />
          <span className="truncate">
            {info.label} token ends{" "}
            <span className="font-mono tabular-nums">••{token.hint}</span>
          </span>
          <button
            type="button"
            onClick={() => openSettings("providers", target)}
            className="hover:text-foreground focus-visible:outline-ring ml-auto shrink-0 rounded-sm underline-offset-2 hover:underline focus-visible:outline-2 pointer-coarse:h-10 pointer-coarse:px-1"
          >
            Manage
          </button>
        </p>

        <Field label="Project name" htmlFor={ids.name} hint={nameHint}>
          <Input
            id={ids.name}
            value={name}
            maxLength={100}
            onChange={(event) => setName(event.target.value)}
            className="h-8 pointer-coarse:h-10"
          />
        </Field>

        <Field label="Framework" htmlFor={ids.framework}>
          {current ? (
            <Select
              value={current.framework}
              onValueChange={(value) =>
                setSettings(defaultsFor(value as FrameworkId))
              }
            >
              <SelectTrigger
                id={ids.framework}
                size="sm"
                className="w-full pointer-coarse:h-10"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(FRAMEWORKS) as FrameworkId[]).map((id) => (
                  <SelectItem key={id} value={id}>
                    {FRAMEWORKS[id].label}
                    {id === detected && (
                      <span className="text-faint-foreground"> · detected</span>
                    )}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <Skeleton className="h-8 w-full" />
          )}
        </Field>

        {current && (
          <Collapsible>
            <CollapsibleTrigger className="group text-muted-foreground hover:text-foreground focus-visible:outline-ring -ml-1 flex items-center gap-1 rounded-sm px-1 py-0.5 text-[13px] focus-visible:outline-2 pointer-coarse:py-2">
              <ChevronRightIcon
                aria-hidden
                className="size-3.5 transition-transform duration-(--duration-fast) group-data-[state=open]:rotate-90"
              />
              Build settings
            </CollapsibleTrigger>
            <CollapsibleContent className="flex flex-col gap-3 pt-3">
              <Field label="Build command" htmlFor={ids.build}>
                <Input
                  id={ids.build}
                  value={current.buildCommand}
                  placeholder="None"
                  spellCheck={false}
                  onChange={(event) =>
                    set({ buildCommand: event.target.value })
                  }
                  className="h-8 font-mono text-xs md:text-xs pointer-coarse:h-10"
                />
              </Field>
              <Field
                label={
                  target === "netlify" ? "Publish folder" : "Output folder"
                }
                htmlFor={ids.output}
              >
                <Input
                  id={ids.output}
                  value={current.outputDirectory}
                  placeholder="."
                  spellCheck={false}
                  onChange={(event) =>
                    set({ outputDirectory: event.target.value })
                  }
                  className="h-8 font-mono text-xs md:text-xs pointer-coarse:h-10"
                />
              </Field>
              <Field label="Install command" htmlFor={ids.install}>
                <Input
                  id={ids.install}
                  value={current.installCommand}
                  placeholder="Host default"
                  spellCheck={false}
                  onChange={(event) =>
                    set({ installCommand: event.target.value })
                  }
                  className="h-8 font-mono text-xs md:text-xs pointer-coarse:h-10"
                />
              </Field>
            </CollapsibleContent>
          </Collapsible>
        )}

        {env && target === "vercel" && (
          <div className="flex items-start gap-3">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <Label htmlFor={ids.env} className="text-[13px] font-medium">
                Send environment variables
              </Label>
              <p
                className="text-faint-foreground truncate font-mono text-xs"
                title={env.names.join(", ")}
              >
                {env.names.join(", ")}
              </p>
            </div>
            <Switch
              id={ids.env}
              checked={includeEnv}
              onCheckedChange={setIncludeEnv}
            />
          </div>
        )}

        {target === "netlify" && current && current.framework !== "static" && (
          <p className="bg-muted/60 text-muted-foreground rounded-md px-3 py-2 text-xs leading-relaxed">
            Netlify serves files as they are and doesn&apos;t build them. Flint
            publishes{" "}
            <span className="text-foreground font-mono">
              {publishDir ? `${publishDir}/` : "the project root"}
            </span>
            , so build first, or deploy to Vercel, which builds for you.
          </p>
        )}

        {error && (
          <p
            role="alert"
            className="text-destructive flex items-start gap-1.5 text-xs leading-relaxed"
          >
            <CircleAlertIcon aria-hidden className="mt-0.5 size-3.5 shrink-0" />
            {error}
          </p>
        )}
        <SettingsLink message={error} />

        <div className="flex justify-end">
          <Button
            onClick={() => void deploy()}
            disabled={pending || !current || !name.trim()}
            className="pointer-coarse:h-10"
          >
            {pending && <Spinner className="size-3.5" />}
            {pending ? "Starting…" : `Deploy to ${info.label}`}
          </Button>
        </div>
      </>
    );
  }
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        aria-label="Deploy to"
        value={target}
        onValueChange={(value) => {
          if (!value) return;
          setError(null);
          onTarget(value as DeployTargetId);
        }}
        className="w-full"
      >
        {DEPLOY_TARGET_LIST.map((entry) => (
          <ToggleGroupItem
            key={entry.id}
            value={entry.id}
            className="flex-1 px-3 text-[13px] font-normal pointer-coarse:h-10"
          >
            {entry.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>

      {content}

      <DeployHistory history={history} onShow={onShow} />
    </div>
  );
};

/* ───────────────────────────── history ───────────────────────────── */

const DeployHistory = ({
  history,
  onShow,
}: {
  history: Deployment[] | undefined;
  onShow: (id: Id<"deployments">) => void;
}) => {
  if (!history || history.length === 0) return null;
  return (
    <section className="flex flex-col gap-1.5 border-t pt-4">
      <h3 className="label-micro">Recent deploys</h3>
      <ul className="-mx-2 flex flex-col">
        {history.slice(0, 6).map((row) => (
          <li key={row._id}>
            <button
              type="button"
              onClick={() => onShow(row._id)}
              className="hover:bg-muted/60 focus-visible:outline-ring flex min-h-8 w-full min-w-0 items-center gap-2 rounded-md px-2 py-1 text-left text-xs transition-colors duration-(--duration-fast) focus-visible:outline-2 pointer-coarse:min-h-10"
            >
              <StatusDot status={row.status} />
              <span className="text-muted-foreground w-12 shrink-0">
                {DEPLOY_TARGETS[row.target].label}
              </span>
              {/* The name gives way first, so how it ended can be read. */}
              <span className="flex min-w-0 flex-1 font-mono">
                <span className="truncate" title={row.url ?? row.name}>
                  {row.url?.replace(/^https:\/\//, "") ?? row.name}
                </span>
                {(!row.url || row.status !== "ready") && (
                  <span className="shrink-0 whitespace-pre">
                    {" · "}
                    {STATUS_LABEL[row.status].toLowerCase()}
                  </span>
                )}
              </span>
              <span className="text-faint-foreground shrink-0 tabular-nums">
                <Ago time={row.createdAt} />
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
};

/* ───────────────────────────── status ───────────────────────────── */

const COPIED_MS = 1600;

const UrlField = ({ url }: { url: string }) => {
  const id = useId();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), COPIED_MS);
    return () => window.clearTimeout(timer);
  }, [copied]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      toast.error("Couldn't copy. Select the URL and copy it.");
    }
  };
  return (
    <div className="flex gap-1.5">
      <Label htmlFor={id} className="sr-only">
        Deploy URL
      </Label>
      <Input
        id={id}
        readOnly
        value={url}
        onFocus={(event) => event.currentTarget.select()}
        className="h-8 font-mono text-xs md:text-xs pointer-coarse:h-10"
      />
      <IconButton
        type="button"
        variant="outline"
        className="size-8 pointer-coarse:size-10"
        label={copied ? "URL copied" : "Copy URL"}
        onClick={() => void copy()}
      >
        {copied ? <CheckIcon /> : <CopyIcon />}
      </IconButton>
      <Button
        asChild
        size="icon-sm"
        variant="outline"
        className="size-8 pointer-coarse:size-10"
      >
        <a
          href={safeHttpUrl(url)}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Open the site (new tab)"
        >
          <ExternalLinkIcon />
        </a>
      </Button>
      <span aria-live="polite" className="sr-only">
        {copied ? "URL copied" : ""}
      </span>
    </div>
  );
};

const DeployStatusView = ({ deployment }: { deployment: Deployment }) => {
  const label = DEPLOY_TARGETS[deployment.target].label;
  const done = isFinished(deployment.status);

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex min-w-0 items-center gap-2 text-[13px]">
        {done ? (
          <StatusDot status={deployment.status} />
        ) : (
          <Spinner className="size-3.5" />
        )}
        <span role="status" className="font-medium">
          {STATUS_LABEL[deployment.status]}
          {!done && "…"}
        </span>
        <span className="text-muted-foreground min-w-0 truncate">
          {label} · {deployment.name}
        </span>
        <span className="text-faint-foreground ml-auto shrink-0 text-xs tabular-nums">
          <Ago time={deployment.createdAt} />
        </span>
      </div>

      {deployment.url && (deployment.status === "ready" || !done) && (
        <UrlField url={deployment.url} />
      )}

      {deployment.error && (
        <p
          role="alert"
          className="text-destructive flex items-start gap-1.5 text-xs leading-relaxed"
        >
          <CircleAlertIcon aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          <span className="min-w-0 break-words">{deployment.error}</span>
        </p>
      )}

      <DeployLog key={deployment._id} deployment={deployment} />

      {safeHttpUrl(deployment.inspectUrl) && (
        <a
          href={safeHttpUrl(deployment.inspectUrl)}
          target="_blank"
          rel="noopener noreferrer"
          className="text-muted-foreground hover:text-foreground inline-flex w-fit items-center gap-1 text-xs underline-offset-2 hover:underline pointer-coarse:min-h-10"
        >
          <ExternalLinkIcon aria-hidden className="size-3.5" />
          Open on {label}
        </a>
      )}
    </div>
  );
};

/* ───────────────────────────── dialog ───────────────────────────── */

/** Where the project went last, as long as it still can; else what is connected. */
const defaultTarget = (
  tokens: { target: DeployTargetId }[] | undefined,
  last: DeployTargetId | undefined,
): DeployTargetId => {
  const connected = tokens?.map((token) => token.target) ?? [];
  if (last && (connected.length === 0 || connected.includes(last))) return last;
  return connected[0] ?? "vercel";
};

const DeployDialogBody = ({
  projectId,
  initial,
  onToThread,
}: {
  projectId: Id<"projects">;
  /** The deploy to open on; null for the form. */
  initial: Id<"deployments"> | null;
  onToThread: () => void;
}) => {
  const close = useDeployDialog((state) => state.close);
  const project = useProject(projectId);
  const history = useQuery(api.deployments.list, { projectId });
  const tokens = useQuery(api.deployments.tokens);
  const [picked, setTarget] = useState<DeployTargetId | null>(null);
  const target = picked ?? defaultTarget(tokens, history?.[0]?.target);
  const [shown, setShown] = useState<Id<"deployments"> | null>(initial);
  const deployment = shown
    ? history?.find((row) => row._id === shown)
    : undefined;
  const showStarted = (id: Id<"deployments">) => {
    useDeployDialog.getState().settleFix(projectId);
    setShown(id);
  };
  const deploying = history?.some((row) => !isFinished(row.status)) ?? false;

  return (
    <>
      <DialogHeader>
        <DialogTitle>Deploy</DialogTitle>
        <DialogDescription>
          {project
            ? `Publish ${project.name} to the web.`
            : "Publish this project to the web."}
        </DialogDescription>
      </DialogHeader>

      {shown &&
        (deployment ? (
          <>
            <DeployStatusView deployment={deployment} />
            {(deployment.status === "error" ||
              deployment.status === "canceled") && (
              <DeployFailureActions
                key={deployment._id}
                deployment={deployment}
                deploying={deploying}
                onStarted={showStarted}
                onSettings={() => {
                  setTarget(deployment.target);
                  setShown(null);
                }}
                onToThread={onToThread}
              />
            )}
          </>
        ) : (
          <div className="flex items-center gap-2 py-6 text-sm" role="status">
            <Spinner /> Starting the deploy…
          </div>
        ))}
      {/* Kept mounted behind the status view so "Change settings" keeps edits. */}
      <div hidden={shown !== null} className="min-w-0">
        {project ? (
          <DeployForm
            key={project._id}
            projectId={projectId}
            projectName={project.name}
            target={target}
            onTarget={setTarget}
            onStarted={showStarted}
            history={history}
            onShow={setShown}
          />
        ) : (
          <div className="flex flex-col gap-3" aria-busy="true">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        )}
      </div>

      {shown && (
        <DialogFooter>
          <Button
            variant="ghost"
            onClick={() => setShown(null)}
            className="pointer-coarse:h-10"
          >
            <ArrowLeftIcon />
            {deployment?.status === "error" ? "Change settings" : "Back"}
          </Button>
          <Button
            // A failed deploy has its own main action above.
            variant={deployment?.status === "ready" ? "default" : "outline"}
            onClick={close}
            className="pointer-coarse:h-10"
          >
            {deployment && !isFinished(deployment.status) ? "Close" : "Done"}
          </Button>
        </DialogFooter>
      )}
    </>
  );
};

/** Deploys are the owner's alone; the server refuses everyone else too. */
const OwnerOnly = ({
  projectId,
  children,
}: {
  projectId: Id<"projects">;
  children: ReactNode;
}) => {
  const { isLoading, isOwner } = useProjectAccess(projectId);
  if (isOwner) return children;
  return (
    <>
      <DialogHeader>
        <DialogTitle>Deploy</DialogTitle>
        <DialogDescription>
          {isLoading
            ? "Loading the project…"
            : "Only the project's owner can deploy it."}
        </DialogDescription>
      </DialogHeader>
      {isLoading && (
        <div className="flex flex-col gap-3" aria-busy="true">
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      )}
    </>
  );
};

/** The deploy dialog for whichever project `useDeployDialog` opened. Mount once per page. */
export const DeployDialog = () => {
  const projectId = useDeployDialog((state) => state.projectId);
  const deploymentId = useDeployDialog((state) => state.deploymentId);
  const close = useDeployDialog((state) => state.close);
  const toThread = useRef(false);
  return (
    <>
      <Dialog
        open={projectId !== null}
        onOpenChange={(open) => !open && close()}
      >
        <DialogContent
          className="max-h-[min(90dvh,44rem)] overflow-y-auto sm:max-w-lg"
          onCloseAutoFocus={(event) => {
            if (!toThread.current) return;
            toThread.current = false;
            // The request waits in the composer, not behind the Deploy button.
            event.preventDefault();
            focusAgent();
          }}
        >
          {projectId && (
            <OwnerOnly projectId={projectId}>
              <DeployDialogBody
                key={`${projectId}:${deploymentId}`}
                projectId={projectId}
                initial={deploymentId}
                onToThread={() => {
                  toThread.current = true;
                  close();
                }}
              />
            </OwnerOnly>
          )}
        </DialogContent>
      </Dialog>
      <DeployFixWatcher />
    </>
  );
};
