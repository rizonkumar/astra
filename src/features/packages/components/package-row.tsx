"use client";

import { useEffect, useId, useState } from "react";
import { ArrowRightIcon, PencilIcon, Trash2Icon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { errorText } from "@/lib/error-text";
import { cn } from "@/lib/utils";

import { fetchTags, versionExists } from "../lib/client";
import type { ListedPackage } from "../lib/manifest";
import {
  isRegistryRange,
  namedVersion,
  prefixOf,
  rangeError,
  updateFor,
  versionChoices,
} from "../lib/versions";

const VersionForm = ({
  item: { name, range },
  onSave,
  onClose,
}: {
  item: ListedPackage;
  onSave: (range: string) => Promise<void>;
  onClose: () => void;
}) => {
  const id = useId();
  const [text, setText] = useState(range);
  const [tags, setTags] = useState<Record<string, string> | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isFromNpm = isRegistryRange(range);

  // Only suggestions: without them a version can still be typed.
  useEffect(() => {
    if (!isFromNpm) return;
    const controller = new AbortController();
    fetchTags(name, controller.signal).then(setTags, () => undefined);
    return () => controller.abort();
  }, [name, isFromNpm]);

  const wanted = text.trim();
  const save = async () => {
    if (saving || wanted === range) return;
    const problem = rangeError(text);
    if (problem) return setError(problem);
    setSaving(true);
    setError(null);
    try {
      const version = namedVersion(wanted);
      // When npm can't be asked, the install says it.
      const exists =
        !version || (await versionExists(name, version).catch(() => true));
      if (!exists) {
        setError(`npm has no version ${version} of ${name}.`);
        setSaving(false);
        return;
      }
      await onSave(wanted);
    } catch (cause) {
      setError(errorText(cause, "Couldn't save the version. Try again."));
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
      className="flex flex-col gap-2 px-2 pt-1 pb-3"
    >
      <div className="flex items-center gap-1.5">
        <Input
          autoFocus
          aria-label={`Version of ${name}`}
          aria-invalid={error !== null}
          aria-describedby={error ? `${id}-error` : undefined}
          value={text}
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="off"
          onFocus={(event) => event.target.select()}
          onChange={(event) => {
            setText(event.target.value);
            setError(null);
          }}
          className="h-7 flex-1 font-mono text-xs md:text-xs"
        />
        <Button type="submit" size="sm" disabled={saving || wanted === range}>
          {saving && <Spinner className="size-3" />}
          Save
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          Cancel
        </Button>
      </div>
      {error && (
        <p
          id={`${id}-error`}
          role="alert"
          className="text-destructive text-xs break-words"
        >
          {error}
        </p>
      )}
      {tags && (
        <div
          role="group"
          aria-label="Versions on npm"
          className="flex flex-wrap gap-1.5"
        >
          {versionChoices(tags).map(({ version, tag }) => (
            <Button
              key={version}
              type="button"
              variant="outline"
              size="xs"
              className="max-w-full"
              onClick={() => {
                // A pre-release is asked for exactly.
                setText(
                  version.includes("-") ? version : prefixOf(range) + version,
                );
                setError(null);
              }}
            >
              <span className="text-muted-foreground">{tag}</span>
              <span className="truncate font-mono">{version}</span>
            </Button>
          ))}
        </div>
      )}
    </form>
  );
};

/** One package: what is asked for, what is out, and what can be done with it. */
export const PackageRow = ({
  item,
  latest,
  canEdit,
  isEditing,
  onEditing,
  onVersion,
  onRemove,
}: {
  item: ListedPackage;
  /** Undefined while npm is asked, null when it has none, empty when it didn't answer. */
  latest: string | null | undefined;
  canEdit: boolean;
  isEditing: boolean;
  onEditing: (editing: boolean) => void;
  onVersion: (range: string) => Promise<void>;
  onRemove: () => Promise<void>;
}) => {
  const { name, range } = item;
  const [busy, setBusy] = useState<"update" | "remove" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const update = latest ? updateFor(range, latest) : null;

  const run = async (kind: "update" | "remove", work: () => Promise<void>) => {
    setBusy(kind);
    setError(null);
    try {
      await work();
    } catch (cause) {
      setError(errorText(cause, "Couldn't save package.json. Try again."));
    } finally {
      setBusy(null);
    }
  };

  let status = null;
  if (!isRegistryRange(range)) status = "Not from npm";
  else if (latest === null) status = "Not on npm";
  else if (latest === undefined) {
    status = <Skeleton className="h-3 w-14" />;
  } else if (latest && !update) status = `Latest ${latest}`;

  return (
    <li className={isEditing ? "bg-muted/40 rounded-sm" : undefined}>
      <div className="group hover:bg-muted/60 flex min-h-8 items-center gap-1 rounded-sm pl-2 pointer-coarse:min-h-11">
        <div className="flex min-w-0 flex-1 items-baseline gap-2 py-1 max-sm:flex-col max-sm:gap-0">
          <span
            title={name}
            className="max-w-full min-w-0 truncate text-[13px] sm:flex-1"
          >
            {name}
          </span>
          <span
            className={cn(
              "text-muted-foreground flex max-w-full min-w-0 items-baseline gap-2 text-xs max-sm:w-full",
              // With the update beside it, as wide as the other rows' column.
              update && canEdit ? "sm:w-27" : "sm:w-64",
            )}
          >
            <span
              title={range}
              className="min-w-0 truncate font-mono sm:flex-1"
            >
              {range}
            </span>
            {status && (
              <span className="text-faint-foreground max-w-1/2 shrink-0 truncate">
                {status}
              </span>
            )}
            {update && !canEdit && (
              <span className="text-foreground shrink-0">
                {update} available
              </span>
            )}
          </span>
        </div>
        {canEdit && (
          <>
            {update && (
              <div className="flex shrink-0 justify-end sm:w-36">
                <Button
                  variant="outline"
                  size="xs"
                  title={`Update to ${update}`}
                  aria-label={`Update ${name} to ${update}`}
                  disabled={busy !== null}
                  className="max-w-36 font-mono"
                  onClick={() => void run("update", () => onVersion(update))}
                >
                  {busy === "update" ? (
                    <Spinner className="size-3" />
                  ) : (
                    <ArrowRightIcon />
                  )}
                  <span className="truncate">{update}</span>
                </Button>
              </div>
            )}
            <Button
              variant="ghost"
              size="icon-xs"
              title="Change version"
              aria-label={`Change the version of ${name}`}
              aria-expanded={isEditing}
              disabled={busy !== null}
              onClick={() => onEditing(!isEditing)}
            >
              <PencilIcon />
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              title="Remove"
              aria-label={`Remove ${name}`}
              disabled={busy !== null}
              onClick={() => void run("remove", onRemove)}
            >
              {busy === "remove" ? (
                <Spinner className="size-3" />
              ) : (
                <Trash2Icon />
              )}
            </Button>
          </>
        )}
      </div>
      {error && (
        <p role="alert" className="text-destructive px-2 pb-2 text-xs">
          {error}
        </p>
      )}
      {isEditing && (
        <VersionForm
          item={item}
          onSave={async (next) => {
            await onVersion(next);
            onEditing(false);
          }}
          onClose={() => onEditing(false)}
        />
      )}
    </li>
  );
};
