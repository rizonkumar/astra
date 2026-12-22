"use client";

import { useEffect, useId, useState, type ClipboardEvent } from "react";
import { useQuery } from "convex/react";
import { EyeIcon, EyeOffIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { HTTPError } from "ky";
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
import { fieldBase, Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { fetchProjectEnv, putProjectEnv } from "../lib/client";
import { envNameError, parseEnvText, type EnvVars } from "../lib/env-vars";
import { useEnvDialog } from "../store/use-env-dialog";

interface Row {
  id: number;
  name: string;
  value: string;
}

let nextRowId = 1;
const toRow = ({ name, value }: { name: string; value: string }): Row => ({
  id: nextRowId++,
  name,
  value,
});

const toRows = (env: EnvVars) => {
  const rows = Object.entries(env).map(([name, value]) =>
    toRow({ name, value }),
  );
  return rows.length ? rows : [toRow({ name: "", value: "" })];
};

const isEmpty = (row: Row) => !row.name.trim() && !row.value;

const rowError = (row: Row, rows: Row[]) => {
  if (isEmpty(row)) return null;
  const name = row.name.trim();
  if (!name) return "Give it a name";
  if (rows.some((other) => other !== row && other.name.trim() === name)) {
    return `${name} is here twice`;
  }
  return envNameError(name);
};

const EnvRow = ({
  row,
  error,
  autoFocus,
  onChange,
  onPasteEnv,
  onRemove,
}: {
  row: Row;
  error: string | null;
  autoFocus: boolean;
  onChange: (patch: Partial<Row>) => void;
  /** Pasted `.env` text; false when there was nothing to read in it. */
  onPasteEnv: (text: string) => boolean;
  onRemove: () => void;
}) => {
  const id = useId();
  const [shown, setShown] = useState(false);
  const label = row.name.trim() || "new variable";
  const paste = (event: ClipboardEvent) => {
    if (onPasteEnv(event.clipboardData.getData("text"))) {
      event.preventDefault();
    }
  };
  return (
    <li className="flex flex-col gap-1">
      {/* Phones: name over value, with their icons in one column beside them.
          The last column hangs out a little, to line up with the dialog's ✕. */}
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-1.5 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto_auto]">
        <Input
          aria-label="Name"
          aria-invalid={error !== null}
          aria-describedby={error ? `${id}-error` : undefined}
          value={row.name}
          placeholder="NAME"
          autoFocus={autoFocus}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          onPaste={paste}
          onChange={(event) => onChange({ name: event.target.value })}
          className="h-8 font-mono text-xs md:text-xs pointer-coarse:h-10"
        />
        {/* The frame holds the padding, so a long value never touches its edge. */}
        <div
          className={cn(
            fieldBase,
            "has-[textarea:focus-visible]:border-ring has-[textarea:focus-visible]:bg-background has-[textarea:focus-visible]:outline-ring flex items-start px-2.5 has-[textarea:focus-visible]:outline-2 has-[textarea:focus-visible]:outline-offset-2 max-sm:col-start-1 max-sm:row-start-2",
          )}
        >
          <textarea
            aria-label={`Value of ${label}`}
            value={row.value}
            rows={1}
            placeholder="Value"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            data-1p-ignore
            data-lpignore="true"
            onChange={(event) => onChange({ value: event.target.value })}
            className={cn(
              "placeholder:text-muted-foreground field-sizing-content max-h-32 min-w-0 flex-1 resize-none bg-transparent py-[7px] font-mono text-xs leading-4 break-all outline-none pointer-coarse:py-[11px]",
              !shown &&
                "max-h-[30px] overflow-hidden whitespace-pre [-webkit-text-security:disc] pointer-coarse:max-h-[38px]",
            )}
          />
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={shown ? `Hide ${label}` : `Show ${label}`}
          aria-pressed={shown}
          title={shown ? "Hide value" : "Show value"}
          className="text-muted-foreground size-8 focus-visible:-outline-offset-2 max-sm:col-start-2 max-sm:row-start-2 max-sm:-mr-2 pointer-coarse:size-10 max-sm:pointer-coarse:-mr-1.5"
          onClick={() => setShown(!shown)}
        >
          {shown ? <EyeOffIcon /> : <EyeIcon />}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={`Remove ${label}`}
          title="Remove"
          className="text-muted-foreground -mr-2 size-8 focus-visible:-outline-offset-2 max-sm:col-start-2 max-sm:row-start-1 pointer-coarse:-mr-1.5 pointer-coarse:size-10"
          onClick={onRemove}
        >
          <Trash2Icon />
        </Button>
      </div>
      {error && (
        <p id={`${id}-error`} className="text-destructive text-xs">
          {error}
        </p>
      )}
    </li>
  );
};

/** Gives a running preview the new values; commands get them either way. */
const applyToPreview = async (projectId: Id<"projects">, env: EnvVars) => {
  const { getSharedRuntime } =
    await import("@/features/preview/lib/shared-runtime");
  return getSharedRuntime(projectId).applyEnv(env);
};

const EnvForm = ({
  projectId,
  initial,
  onDirtyChange,
  onCancel,
}: {
  projectId: Id<"projects">;
  initial: EnvVars;
  onDirtyChange: (dirty: boolean) => void;
  /** Asks first when there are edits. */
  onCancel: () => void;
}) => {
  const close = useEnvDialog((state) => state.close);
  const [rows, setRows] = useState(() => toRows(initial));
  const [added, setAdded] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const env = Object.fromEntries(
    rows
      .filter((row) => !isEmpty(row))
      .map((row) => [row.name.trim(), row.value]),
  );
  const changed = JSON.stringify(env) !== JSON.stringify(initial);
  useEffect(() => onDirtyChange(changed), [changed, onDirtyChange]);
  const invalid = rows.some((row) => rowError(row, rows) !== null);

  const update = (id: number, patch: Partial<Row>) =>
    setRows((current) =>
      current.map((row) => (row.id === id ? { ...row, ...patch } : row)),
    );

  const pasteEnv = (text: string) => {
    if (!text.includes("=")) return false;
    const parsed = parseEnvText(text);
    if (parsed.length === 0) return false;
    setRows((current) => {
      const values = new Map(parsed.map(({ name, value }) => [name, value]));
      const kept = current
        .filter((row) => !isEmpty(row))
        .map((row) => {
          const value = values.get(row.name.trim());
          values.delete(row.name.trim());
          return value === undefined ? row : { ...row, value };
        });
      return [
        ...kept,
        ...[...values].map(([name, value]) => toRow({ name, value })),
      ];
    });
    return true;
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await putProjectEnv(projectId, env);
      const restarted = await applyToPreview(projectId, env);
      toast.success(
        restarted
          ? "Environment variables saved. Restarting the preview."
          : "Environment variables saved",
      );
      onDirtyChange(false);
      close();
    } catch (cause) {
      const body =
        cause instanceof HTTPError
          ? ((await cause.response.json().catch(() => null)) as {
              error?: string;
            } | null)
          : null;
      setError(body?.error ?? "Couldn't save the variables. Try again.");
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (changed && !invalid && !saving) void save();
      }}
      className="flex min-h-0 min-w-0 flex-col gap-4"
    >
      <ul className="-mx-2 flex min-h-0 flex-col gap-2 overflow-y-auto px-2 py-1 max-sm:gap-5">
        {rows.map((row) => (
          <EnvRow
            key={row.id}
            row={row}
            error={rowError(row, rows)}
            autoFocus={row.id === added}
            onChange={(patch) => update(row.id, patch)}
            onPasteEnv={pasteEnv}
            onRemove={() =>
              setRows((current) => {
                const rest = current.filter(({ id }) => id !== row.id);
                return rest.length ? rest : toRows({});
              })
            }
          />
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="pointer-coarse:h-10"
          onClick={() => {
            const row = toRow({ name: "", value: "" });
            setAdded(row.id);
            setRows((current) => [...current, row]);
          }}
        >
          <PlusIcon />
          Add variable
        </Button>
        <p className="text-faint-foreground text-xs">
          Or paste a whole .env file into a name field.
        </p>
      </div>
      {error && (
        <p role="alert" className="text-destructive text-xs">
          {error}
        </p>
      )}
      <DialogFooter>
        <Button
          type="button"
          variant="ghost"
          className="pointer-coarse:h-10"
          onClick={onCancel}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          className="pointer-coarse:h-10"
          disabled={!changed || invalid || saving}
        >
          {saving && <Spinner className="size-3.5" />}
          Save
        </Button>
      </DialogFooter>
    </form>
  );
};

const EnvDialogBody = ({
  projectId,
  onDirtyChange,
  onCancel,
}: {
  projectId: Id<"projects">;
  onDirtyChange: (dirty: boolean) => void;
  onCancel: () => void;
}) => {
  const summary = useQuery(api.projectEnv.summary, { projectId });
  const [initial, setInitial] = useState<EnvVars | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  // Read once when it opens, so a change elsewhere can't replace edits.
  useEffect(() => {
    if (summary === undefined || initial) return;
    let stale = false;
    const read = summary
      ? fetchProjectEnv(projectId, summary.updatedAt)
      : Promise.resolve({});
    read.then(
      (env) => !stale && setInitial(env),
      () => !stale && setFailed(true),
    );
    return () => {
      stale = true;
    };
  }, [projectId, summary, initial, attempt]);

  return (
    <>
      <DialogHeader>
        <DialogTitle>Environment variables</DialogTitle>
        <DialogDescription>
          The preview, terminals and the agent&apos;s commands can read these,
          so use development keys. Stored encrypted, and never sent to GitHub,
          shared links or exports.
        </DialogDescription>
      </DialogHeader>
      {failed && (
        <div className="flex flex-wrap items-center gap-3 py-4">
          <p role="alert" className="text-destructive min-w-0 flex-1 text-sm">
            Couldn&apos;t load the variables.
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setFailed(false);
              setAttempt(attempt + 1);
            }}
          >
            Try again
          </Button>
        </div>
      )}
      {!failed && !initial && (
        <div className="flex flex-col gap-2" aria-busy="true">
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-full" />
        </div>
      )}
      {initial && (
        <EnvForm
          projectId={projectId}
          initial={initial}
          onDirtyChange={onDirtyChange}
          onCancel={onCancel}
        />
      )}
    </>
  );
};

/** Environment variables of whichever project `useEnvDialog` opened. Mount once per page. */
export const EnvDialog = () => {
  const projectId = useEnvDialog((state) => state.projectId);
  const close = useEnvDialog((state) => state.close);
  const [dirty, setDirty] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const requestClose = () => (dirty ? setConfirming(true) : close());
  return (
    <>
      <Dialog
        open={projectId !== null}
        onOpenChange={(open) => !open && requestClose()}
      >
        <DialogContent className="flex max-h-[min(90dvh,40rem)] flex-col sm:max-w-xl">
          {projectId && (
            <EnvDialogBody
              key={projectId}
              projectId={projectId}
              onDirtyChange={setDirty}
              onCancel={requestClose}
            />
          )}
        </DialogContent>
      </Dialog>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard your changes?</AlertDialogTitle>
            <AlertDialogDescription>
              The variables you edited haven&apos;t been saved.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setDirty(false);
                close();
              }}
            >
              Discard
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};
