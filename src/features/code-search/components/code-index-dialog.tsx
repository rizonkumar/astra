"use client";

import { useMutation, useQuery } from "convex/react";
import { useId, useState } from "react";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { shortRelativeTime } from "@/features/agent/lib/relative-time";
import { useNow } from "@/features/agent/hooks/use-now";
import { useRemote } from "@/features/database/hooks/use-remote";
import { getApiErrorMessage } from "@/features/projects/utils/api-error";
import { settingsPlace } from "@/features/settings/lib/settings-place";
import {
  openSettings,
  type SettingsPage,
  type SettingsSection,
} from "@/features/settings/store/use-settings-dialog";
import { formatCost, formatTokens } from "@/features/usage/lib/usage";
import { PROVIDER_CATALOG } from "@/lib/ai/model-ref";
import {
  embeddingModelLabel,
  estimateIndexing,
  findEmbeddingModel,
} from "@/lib/code-index/models";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  fetchEstimate,
  startIndex,
  updateIndex,
  type IndexEstimate,
} from "../lib/client";
import {
  count,
  isWorking,
  placeToFix,
  progressOf,
  type IndexStatus,
} from "../lib/status";

const linkClass =
  "text-foreground focus-visible:outline-ring rounded-sm underline underline-offset-2 focus-visible:outline-2 pointer-coarse:py-2";

/** What is in the way of a model, and where to change that. */
const MISSING: Record<
  NonNullable<IndexEstimate["models"][number]["missing"]>,
  { text: (ref: string) => string; action?: string; section?: SettingsSection }
> = {
  key: { text: () => "No key yet.", action: "Add one", section: "providers" },
  install: {
    text: (ref) => `Not installed. Run ollama pull ${ref.slice(7)}`,
  },
  ollama: {
    text: () => "Ollama isn't running.",
    action: "Local models",
    section: "local",
  },
};

/** "About $0.02", "Less than $0.001". */
const costText = (usd: number) => {
  const cost = formatCost(usd);
  if (cost.startsWith("<")) return `Less than ${cost.slice(1)}`;
  return usd === 0 ? cost : `About ${cost}`;
};

/** What happens to the code, in the words of the chosen model. */
const privacyNote = (ref: string) => {
  const info = findEmbeddingModel(ref);
  if (!info) return "";
  if (info.provider === "ollama") {
    return "Your code is sent to your own Ollama and nowhere else.";
  }
  const { label } = PROVIDER_CATALOG[info.provider];
  const free =
    info.provider === "google"
      ? " On Gemini's free tier, Google may use what you send to improve its products."
      : "";
  return `Your code is sent to ${label} with your key, now and after edits.${free}`;
};

/** Closes the dialog and goes to a place in Settings. */
type Leave = (section: SettingsSection, page?: SettingsPage) => void;

const ModelRow = ({
  model,
  size,
  selected,
  onLeave,
}: {
  model: IndexEstimate["models"][number];
  size: IndexEstimate["size"];
  selected: boolean;
  onLeave: Leave;
}) => {
  const id = useId();
  const info = findEmbeddingModel(model.ref);
  if (!info) return null;
  const missing = model.missing && MISSING[model.missing];
  const { section, action } = missing || {};
  return (
    <div
      className={cn(
        "flex items-start gap-3 rounded-md px-3 py-2 transition-colors duration-(--duration-fast) pointer-coarse:py-3",
        selected ? "bg-muted" : !missing && "hover:bg-muted/50",
      )}
    >
      <RadioGroupItem
        id={id}
        value={model.ref}
        disabled={Boolean(missing)}
        aria-describedby={`${id}-note`}
        className="mt-0.5"
      />
      <div className="min-w-0 flex-1">
        <label
          htmlFor={id}
          className={cn(
            "flex items-baseline justify-between gap-x-3 text-[13px] leading-5 font-medium",
            missing ? "text-muted-foreground" : "cursor-pointer",
          )}
        >
          <span className="min-w-0 break-words">
            {info.label}
            <span className="text-muted-foreground font-normal">
              {" "}
              · {PROVIDER_CATALOG[info.provider].label}
            </span>
          </span>
          <span className="text-muted-foreground shrink-0 font-normal tabular-nums">
            {info.price === 0
              ? "Free"
              : costText(estimateIndexing(model.ref, size).costUsd)}
          </span>
        </label>
        <p
          id={`${id}-note`}
          className="text-muted-foreground text-xs leading-5 break-words"
        >
          {missing ? missing.text(model.ref) : info.note}
          {section && action && (
            <>
              {" "}
              <button
                type="button"
                className={linkClass}
                onClick={() =>
                  onLeave(
                    section,
                    section === "providers" ? info.provider : undefined,
                  )
                }
              >
                {action}
              </button>
            </>
          )}
        </p>
      </div>
    </div>
  );
};

/** Pick a model, see what it costs, and start. */
const SetupForm = ({
  projectId,
  current,
  onCancel,
  onLeave,
  onStarted,
}: {
  projectId: Id<"projects">;
  current: IndexStatus | null;
  onCancel: () => void;
  onLeave: Leave;
  onStarted: () => void;
}) => {
  const estimate = useRemote(projectId, projectId, (signal) =>
    fetchEstimate(projectId, signal),
  );
  const [picked, setPicked] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (estimate.error) {
    return (
      <>
        <p role="alert" className="text-destructive text-[13px] leading-5">
          {estimate.error}
        </p>
        <DialogFooter>
          <Button
            variant="ghost"
            className="pointer-coarse:h-10"
            onClick={onCancel}
          >
            Cancel
          </Button>
          <Button className="pointer-coarse:h-10" onClick={estimate.reload}>
            Try again
          </Button>
        </DialogFooter>
      </>
    );
  }
  if (!estimate.data) {
    return (
      <div role="status" className="flex flex-col gap-2">
        <span className="sr-only">Counting your code</span>
        {[0, 1, 2, 3].map((row) => (
          <Skeleton key={row} className="h-14 w-full" />
        ))}
      </div>
    );
  }

  const { size, models } = estimate.data;
  const usable = models.filter((model) => !model.missing);
  const model =
    picked ??
    usable.find(({ ref }) => ref === current?.modelRef)?.ref ??
    usable[0]?.ref ??
    null;
  const over = size.pieces > size.maxPieces;

  const start = async () => {
    if (!model || starting) return;
    setStarting(true);
    setError(null);
    try {
      await startIndex({ projectId, model, files: size.files });
      onStarted();
    } catch (cause) {
      setError(
        getApiErrorMessage(cause, "Couldn't start indexing. Try again."),
      );
      setStarting(false);
    }
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void start();
      }}
      className="flex min-w-0 flex-col gap-4"
    >
      <p className="text-muted-foreground text-[13px] leading-5 tabular-nums">
        {size.files === 0
          ? "This project has no code to index yet. Files are added as you write them."
          : `${count(size.files, "file")} to index, about ${formatTokens(
              estimateIndexing(model ?? models[0].ref, size).tokens,
            )} tokens. Files that can hold secrets, lockfiles, generated and very large files are left out.`}
        {over &&
          ` That is more than one project can have: about ${Math.round((100 * size.maxPieces) / size.pieces)}% of it will fit.`}
      </p>
      <RadioGroup
        aria-label="Model"
        value={model ?? ""}
        onValueChange={(ref) => {
          setPicked(ref);
          setError(null);
        }}
        disabled={starting}
        className="-mx-3 max-h-[min(20rem,45dvh)] gap-0.5 overflow-y-auto px-px py-px"
      >
        {[...usable, ...models.filter(({ missing }) => missing)].map(
          (entry) => (
            <ModelRow
              key={entry.ref}
              model={entry}
              size={size}
              selected={entry.ref === model}
              onLeave={onLeave}
            />
          ),
        )}
      </RadioGroup>
      <p className="text-muted-foreground text-xs leading-5">
        {model
          ? `${privacyNote(model)} Costs count in your usage and monthly budget. The index doesn't use up your storage.`
          : "Add a key for one of these, or set one up in Ollama, to go on."}
        {current &&
          " The current index is replaced, and search by meaning is off until the new one is ready."}
      </p>
      {error && (
        <p role="alert" className="text-destructive text-xs leading-5">
          {error}
        </p>
      )}
      <DialogFooter>
        <Button
          type="button"
          variant="ghost"
          className="pointer-coarse:h-10"
          disabled={starting}
          onClick={onCancel}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          className="pointer-coarse:h-10"
          disabled={!model || starting}
        >
          {starting && <Spinner className="size-3.5" />}
          {starting ? "Starting…" : current ? "Rebuild" : "Turn on"}
        </Button>
      </DialogFooter>
    </form>
  );
};

const Fact = ({ name, children }: { name: string; children: string }) => (
  <div className="flex items-baseline justify-between gap-4 py-1.5">
    <dt className="text-muted-foreground shrink-0">{name}</dt>
    <dd className="min-w-0 text-right break-words tabular-nums">{children}</dd>
  </div>
);

/** How the index is doing, and what can be done with it. */
const Overview = ({
  projectId,
  status,
  onRebuild,
  onLeave,
  onClose,
}: {
  projectId: Id<"projects">;
  status: IndexStatus;
  onRebuild: () => void;
  onLeave: Leave;
  onClose: () => void;
}) => {
  const now = useNow(15_000);
  const turnOff = useMutation(api.codeIndex.turnOff);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState<"off" | "update" | null>(null);
  const working = isWorking(status);
  const percent = progressOf(status);
  const place = status.error && placeToFix(status.error);
  const age = status.indexedAt && shortRelativeTime(status.indexedAt, now);

  const update = async () => {
    setBusy("update");
    try {
      const { started } = await updateIndex(projectId);
      if (!started) toast("The index is already up to date.");
    } catch (error) {
      toast.error(
        getApiErrorMessage(error, "Couldn't start the update. Try again."),
      );
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    setBusy("off");
    try {
      await turnOff({ projectId });
      toast.success("Search by meaning is off and its index is deleted");
      onClose();
    } catch {
      toast.error("Couldn't turn it off. Try again.");
      setBusy(null);
      setConfirming(false);
    }
  };

  return (
    <>
      {working && (
        <div className="flex flex-col gap-1.5">
          {percent !== null && (
            <Progress
              value={percent}
              aria-label="Indexing progress"
              className="bg-muted [&>[data-slot=progress-indicator]]:bg-foreground h-1.5"
            />
          )}
          <p className="text-muted-foreground text-xs leading-5 tabular-nums">
            {status.searchable
              ? "Updating. You can search meanwhile."
              : "Indexing in the background. You can close this and Flint."}
            {status.waiting && ` ${status.waiting} It goes on by itself.`}
          </p>
        </div>
      )}
      {status.error && (
        <p role="alert" className="text-destructive text-[13px] leading-5">
          {status.error}
          {place && (
            <>
              {" "}
              <button
                type="button"
                className={linkClass}
                onClick={() =>
                  place === "index"
                    ? onRebuild()
                    : onLeave(place, settingsPlace(status.error ?? "")?.page)
                }
              >
                {place === "index" ? "Pick another model" : "Open Settings"}
              </button>
            </>
          )}
        </p>
      )}
      <dl className="divide-border/70 divide-y text-[13px]">
        <Fact name="Model">{embeddingModelLabel(status.modelRef)}</Fact>
        <Fact name="Files">
          {status.total && !status.searchable
            ? `${status.files.toLocaleString("en")} of ${status.total.toLocaleString("en")}`
            : status.files.toLocaleString("en")}
        </Fact>
        <Fact name="Pieces of code">
          {`${status.pieces.toLocaleString("en")} of at most ${status.maxPieces.toLocaleString("en")}`}
        </Fact>
        {status.leftOut > 0 && (
          <Fact name="No room for">{count(status.leftOut, "file")}</Fact>
        )}
        <Fact name="Last updated">
          {!age ? "Not yet" : age === "now" ? "Just now" : `${age} ago`}
        </Fact>
      </dl>
      <p className="text-muted-foreground text-xs leading-5">
        {privacyNote(status.modelRef)} The index doesn&apos;t use up your
        storage.
      </p>
      <DialogFooter>
        <Button
          variant="ghost"
          className="text-muted-foreground sm:mr-auto pointer-coarse:h-10"
          disabled={busy !== null}
          onClick={() => setConfirming(true)}
        >
          Turn off and delete
        </Button>
        <Button
          variant="outline"
          className="pointer-coarse:h-10"
          disabled={busy !== null}
          onClick={onRebuild}
        >
          Rebuild…
        </Button>
        <Button
          className="pointer-coarse:h-10"
          disabled={
            busy !== null ||
            working ||
            (status.state !== "failed" && !status.behind)
          }
          onClick={() => void update()}
        >
          {busy === "update" && <Spinner className="size-3.5" />}
          {status.state === "failed"
            ? "Try again"
            : status.behind || working
              ? "Update now"
              : "Up to date"}
        </Button>
      </DialogFooter>
      <AlertDialog
        open={confirming}
        onOpenChange={(open) => busy !== "off" && setConfirming(open)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Turn off search by meaning?</AlertDialogTitle>
            <AlertDialogDescription>
              The index is deleted for everyone in the project. Your files stay
              as they are. Turning it on again builds a new one.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy === "off"}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={busy === "off"}
              onClick={(event) => {
                event.preventDefault();
                void remove();
              }}
            >
              {busy === "off" && <Spinner />}
              Turn off and delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};

const DialogBody = ({
  projectId,
  onClose,
}: {
  projectId: Id<"projects">;
  onClose: () => void;
}) => {
  const status = useQuery(api.codeIndex.status, { projectId });
  const [rebuilding, setRebuilding] = useState(false);
  const setup = status === null || rebuilding;
  const leave: Leave = (section, page) => {
    onClose();
    openSettings(section, page);
  };
  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {rebuilding ? "Rebuild the index" : "Search by meaning"}
        </DialogTitle>
        <DialogDescription>
          {setup
            ? "Ask “where do we handle payments?” and get the right code without knowing its words. For that, a model reads the project's code once and then what you change."
            : "Works in the Search panel and for the agent. It keeps up with your edits by itself."}
        </DialogDescription>
      </DialogHeader>
      {status === undefined ? (
        <Skeleton className="h-32 w-full" aria-busy="true" />
      ) : setup ? (
        <SetupForm
          projectId={projectId}
          current={status}
          onCancel={() => (rebuilding ? setRebuilding(false) : onClose())}
          onLeave={leave}
          onStarted={() => setRebuilding(false)}
        />
      ) : (
        <Overview
          projectId={projectId}
          status={status}
          onRebuild={() => setRebuilding(true)}
          onLeave={leave}
          onClose={onClose}
        />
      )}
    </>
  );
};

/** Turns search by meaning on for a project and looks after it. For its owner. */
export const CodeIndexDialog = ({
  projectId,
  open,
  onOpenChange,
}: {
  projectId: Id<"projects">;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
      {open && (
        <DialogBody
          key={projectId}
          projectId={projectId}
          onClose={() => onOpenChange(false)}
        />
      )}
    </DialogContent>
  </Dialog>
);
