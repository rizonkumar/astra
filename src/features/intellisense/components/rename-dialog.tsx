"use client";

import { useConvex } from "convex/react";
import { useId, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import {
  useCloseOverlay,
  WorkbenchDialog,
} from "@/features/workbench/components/workbench-dialog";
import { cn } from "@/lib/utils";

import { isValidName, renameEverywhere } from "../lib/refactor";
import { useIntelStore } from "../store/use-intel-store";

const MAX_FILES_LISTED = 4;

const RenameForm = ({
  name,
  places,
  files,
}: {
  name: string;
  places: number;
  files: string[];
}) => {
  const convex = useConvex();
  const close = useCloseOverlay();
  const hintId = useId();
  const [value, setValue] = useState(name);
  const next = value.trim();
  const invalid = next !== "" && !isValidName(next);
  const ready = next !== "" && !invalid && next !== name;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (ready) close(() => void renameEverywhere(convex, next));
  };

  const rest = files.length - MAX_FILES_LISTED;
  return (
    <form onSubmit={submit}>
      <div className="flex h-12 items-center gap-2 border-b pr-2 pl-3.5">
        <input
          autoFocus
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          value={value}
          onFocus={(event) => event.target.select()}
          onChange={(event) => setValue(event.target.value)}
          aria-label="New name"
          aria-invalid={invalid}
          aria-describedby={hintId}
          className="h-full min-w-0 flex-1 bg-transparent font-mono text-[13px] outline-hidden max-sm:text-base"
        />
        <Button type="submit" size="sm" disabled={!ready}>
          Rename
        </Button>
      </div>
      <div
        id={hintId}
        aria-live="polite"
        className="text-muted-foreground px-3.5 py-2.5 text-xs"
      >
        <p className={cn(invalid && "text-destructive")}>
          {invalid
            ? "A name has letters, digits, $ and _, and doesn't start with a digit"
            : `${places} ${places === 1 ? "place" : "places"} in ${files.length} ${files.length === 1 ? "file" : "files"}`}
        </p>
        {!invalid && files.length > 1 && (
          <ul className="mt-1.5 space-y-0.5 font-mono">
            {files.slice(0, MAX_FILES_LISTED).map((path) => (
              <li key={path} className="truncate">
                {path}
              </li>
            ))}
            {rest > 0 && <li>and {rest} more</li>}
          </ul>
        )}
      </div>
    </form>
  );
};

/** F2: gives a name a new one everywhere it is used. */
export const RenameDialog = () => {
  const rename = useIntelStore((store) => store.rename);
  return (
    <WorkbenchDialog
      overlay="renameSymbol"
      title="Rename symbol"
      description="Type a new name to use everywhere"
      className="sm:max-w-md"
    >
      {rename && <RenameForm {...rename} />}
    </WorkbenchDialog>
  );
};
