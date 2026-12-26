"use client";

import {
  ChevronRightIcon,
  CookieIcon,
  EraserIcon,
  FilterXIcon,
  Trash2Icon,
} from "lucide-react";
import { useEffect, useId, useState } from "react";
import { toast } from "sonner";

import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { fieldBase } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { isComposingKey } from "@/features/keybindings/use-shortcuts";
import { IconButton } from "@/features/projects/components/workspace/icon-button";
import { errorText } from "@/lib/error-text";
import { formatBytes, plural } from "@/lib/format";
import { toastUndo } from "@/lib/undo-toast";
import { cn } from "@/lib/utils";

import type { StorageArea, StoredAreas } from "../lib/page-data";
import { useStorageStore } from "../store/use-storage-store";
import { FilterField } from "./filter-field";
import { OpenPreviewButton, usePreviewShown } from "./open-preview-button";

const AREAS: { id: StorageArea; label: string }[] = [
  { id: "local", label: "Local storage" },
  { id: "session", label: "Session storage" },
  { id: "cookie", label: "Cookies" },
];

type Item = NonNullable<StoredAreas["local"]>["items"][number];
interface Editing {
  area: StorageArea;
  key: string;
  text: string;
}

const { change } = useStorageStore.getState();

const countOf = (areas: StoredAreas | null) =>
  AREAS.reduce((sum, { id }) => sum + (areas?.[id]?.total ?? 0), 0);

const saysWhy = (title: string) => (error: unknown) =>
  void toast.error(title, {
    description: errorText(error, "Reload the preview and try again."),
  });

export const StorageActions = () => {
  const count = useStorageStore((store) => countOf(store.areas));
  const [clearing, setClearing] = useState(false);
  const clear = async () => {
    setClearing(true);
    try {
      const before = await change(
        AREAS.map(({ id }) => ({ area: id, key: null, value: null })),
      );
      toastUndo(`Cleared ${plural(before.length, "item")}`, () =>
        change(before),
      );
    } catch (error) {
      saysWhy("Couldn't clear all of it")(error);
    } finally {
      setClearing(false);
    }
  };
  return (
    <IconButton
      label="Clear all storage"
      className="size-6"
      disabled={count === 0 || clearing}
      onClick={() => void clear()}
    >
      <EraserIcon className="size-3.5 stroke-[1.5]" />
    </IconButton>
  );
};

const ItemEditor = ({
  item,
  text,
  onText,
  onSave,
  onClose,
}: {
  item: Item;
  text: string;
  onText: (text: string) => void;
  onSave: () => Promise<void>;
  onClose: () => void;
}) => {
  const id = useId();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isCut = item.size > item.value.length;
  const changed = !isCut && text !== item.value;
  const save = async () => {
    if (!changed || saving) return;
    setSaving(true);
    setError(null);
    try {
      await onSave();
    } catch (cause) {
      setError(errorText(cause, "Couldn't save the value. Try again."));
      setSaving(false);
    }
  };
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
      className="flex flex-col gap-2 px-3 pt-1 pb-3"
    >
      <textarea
        autoFocus
        aria-label={`Value of ${item.key}`}
        aria-invalid={error !== null}
        aria-describedby={error || isCut ? `${id}-note` : undefined}
        value={text}
        readOnly={isCut}
        spellCheck={false}
        autoComplete="off"
        autoCapitalize="off"
        onChange={(event) => onText(event.target.value)}
        onKeyDown={(event) => {
          if (isComposingKey(event.nativeEvent)) return;
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            onClose();
          } else if (
            event.key === "Enter" &&
            (event.metaKey || event.ctrlKey)
          ) {
            event.preventDefault();
            void save();
          }
        }}
        className={cn(
          fieldBase,
          "field-sizing-content max-h-40 min-h-8 resize-none px-2.5 py-1.5 font-mono text-xs leading-[18px] break-all md:text-xs",
        )}
      />
      {(error || isCut) && (
        <p
          id={`${id}-note`}
          role={error ? "alert" : undefined}
          className={cn(
            "text-xs",
            error ? "text-destructive" : "text-muted-foreground",
          )}
        >
          {error ??
            `Too long to change here (${formatBytes(item.size)}). This is the start of it.`}
        </p>
      )}
      <div className="flex gap-1.5">
        {!isCut && (
          <Button type="submit" size="xs" disabled={!changed || saving}>
            {saving && <Spinner className="size-3" />}
            Save
          </Button>
        )}
        <Button type="button" variant="ghost" size="xs" onClick={onClose}>
          {isCut ? "Close" : "Cancel"}
        </Button>
      </div>
    </form>
  );
};

const ItemRow = ({
  area,
  item,
  editing,
  onEditing,
}: {
  area: StorageArea;
  item: Item;
  editing: Editing | null;
  onEditing: (editing: Editing | null) => void;
}) => {
  const [removing, setRemoving] = useState(false);
  const name = item.key || "(no name)";
  const remove = async () => {
    setRemoving(true);
    try {
      const before = await change([{ area, key: item.key, value: null }]);
      toastUndo(`Deleted ${name}`, () => change(before));
    } catch (error) {
      saysWhy(`Couldn't delete ${name}`)(error);
    } finally {
      setRemoving(false);
    }
  };
  const save = async (text: string) => {
    const before = await change([{ area, key: item.key, value: text }]);
    onEditing(null);
    toastUndo(`Changed ${name}`, () => change(before));
  };
  return (
    <li className={cn(editing && "bg-muted/40")}>
      <div className="group hover:bg-muted/60 flex min-h-7 items-center pr-1.5 pointer-coarse:min-h-10">
        <button
          type="button"
          aria-expanded={editing !== null}
          title={name}
          onClick={() =>
            onEditing(
              editing ? null : { area, key: item.key, text: item.value },
            )
          }
          className="focus-visible:outline-ring flex min-w-0 flex-1 items-center gap-2 self-stretch pl-2 text-left font-mono text-xs outline-none focus-visible:outline-2 focus-visible:-outline-offset-2"
        >
          <ChevronRightIcon
            aria-hidden
            className={cn(
              "text-muted-foreground size-3.5 shrink-0 stroke-[1.5]",
              editing && "rotate-90",
            )}
          />
          <span className="w-1/3 max-w-64 shrink-0 truncate">{name}</span>
          <span className="text-muted-foreground min-w-0 flex-1 truncate">
            {item.value.slice(0, 300) || "Empty"}
          </span>
        </button>
        <Button
          variant="ghost"
          size="icon-xs"
          title="Delete"
          aria-label={`Delete ${name}`}
          disabled={removing}
          onClick={() => void remove()}
          className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
        >
          {removing ? <Spinner className="size-3" /> : <Trash2Icon />}
        </Button>
      </div>
      {editing && (
        <ItemEditor
          item={item}
          text={editing.text}
          onText={(text) => onEditing({ ...editing, text })}
          onSave={() => save(editing.text)}
          onClose={() => onEditing(null)}
        />
      )}
    </li>
  );
};

/** What the previewed app keeps in the browser, to look at and change. */
export const StorageView = ({
  active,
  besidePreview = false,
}: {
  active: boolean;
  /** It sits under the preview, which then needs no opening. */
  besidePreview?: boolean;
}) => {
  const { areas, send } = useStorageStore();
  const previewShown = usePreviewShown() || besidePreview;
  const [text, setText] = useState("");
  const [editing, setEditing] = useState<Editing | null>(null);

  useEffect(
    () => (active ? useStorageStore.getState().watch() : undefined),
    [active],
  );

  if (!send) {
    return (
      <EmptyState
        icon={CookieIcon}
        className="size-full py-4"
        action={previewShown ? undefined : <OpenPreviewButton />}
      >
        Shows what the app in the preview keeps in the browser, once it runs.
      </EmptyState>
    );
  }
  if (!areas) {
    return (
      <EmptyState media={<Spinner />} className="size-full py-4">
        Reading the app&apos;s storage…
      </EmptyState>
    );
  }
  const blocked = AREAS.filter(({ id }) => areas[id] === null);
  if (countOf(areas) === 0 && blocked.length === 0) {
    return (
      <EmptyState icon={CookieIcon} className="size-full py-4">
        Nothing stored. What the app puts in localStorage, sessionStorage or a
        cookie it can read shows here.
      </EmptyState>
    );
  }

  const words = text.trim().toLowerCase();
  const sections = AREAS.map(({ id, label }) => {
    const area = areas[id];
    return {
      id,
      label,
      area,
      items: (area?.items ?? []).filter(
        ({ key, value }) =>
          key.toLowerCase().includes(words) ||
          value.toLowerCase().includes(words),
      ),
    };
  });
  const found = sections.reduce((sum, { items }) => sum + items.length, 0);
  return (
    <div className="flex size-full flex-col">
      <div className="flex h-8 shrink-0 items-center gap-1.5 border-b px-1.5 pointer-coarse:h-12">
        <FilterField
          label="Search storage"
          value={text}
          onChange={setText}
          className="max-w-72 flex-1"
        />
        <p
          role="status"
          className="text-faint-foreground ml-auto truncate pr-1.5 text-[11px] tabular-nums"
        >
          {words && plural(found, "match", "matches")}
        </p>
      </div>
      {words && found === 0 ? (
        <EmptyState
          icon={FilterXIcon}
          className="py-4"
          action={
            <Button variant="outline" size="sm" onClick={() => setText("")}>
              Clear search
            </Button>
          }
        >
          No key or value has “{text.trim()}” in it.
        </EmptyState>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto pb-2">
          {sections.map(({ id, label, area, items }) =>
            words && items.length === 0 ? null : (
              <section key={id} aria-label={label}>
                <h2 className="label-micro flex h-7 items-center gap-2 px-3">
                  {label}
                  {area && area.total > 0 && (
                    <span className="tabular-nums">{area.total}</span>
                  )}
                </h2>
                {items.length > 0 ? (
                  <ul>
                    {items.map((item) => (
                      <ItemRow
                        key={item.key}
                        area={id}
                        item={item}
                        editing={
                          editing?.area === id && editing.key === item.key
                            ? editing
                            : null
                        }
                        onEditing={setEditing}
                      />
                    ))}
                  </ul>
                ) : (
                  <p className="text-faint-foreground px-3 pb-1 text-xs">
                    {area
                      ? "Empty."
                      : "The browser doesn't let this page use it."}
                  </p>
                )}
                {/* It replays every cookie it has seen on each page load, also
                    the ones the app itself deleted. */}
                {id === "cookie" && items.length > 0 && (
                  <p className="text-faint-foreground px-3 pt-0.5 pb-1 text-xs">
                    The preview&apos;s runtime can bring a deleted cookie back
                    when the page reloads.
                  </p>
                )}
                {area && area.total > area.items.length && !words && (
                  <p className="text-muted-foreground px-3 py-1 text-xs">
                    and {area.total - area.items.length} more, not listed
                  </p>
                )}
              </section>
            ),
          )}
        </div>
      )}
    </div>
  );
};
