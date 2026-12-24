"use client";

import { CheckIcon } from "lucide-react";
import { Fragment, type ReactNode, useId, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { useUnsavedChanges } from "@/components/unsaved-changes";
import { plural } from "@/lib/format";
import { cn } from "@/lib/utils";

import {
  fromFieldText,
  isConflict,
  type Choice,
  type Choices,
  type KeyedRegion,
  keyedRegions,
  mergedText,
  type Pick,
  pickLines,
  toFieldText,
} from "../lib/choices";

/** Unchanged lines shown around a change. */
const CONTEXT = 3;
/** Lines of one change shown per side, so a huge one can't stall the dialog. */
const MAX_LINES = 400;

/** How the two versions are called, e.g. "Main" and "Branch". */
export interface SideNames {
  theirs: string;
  mine: string;
}

type ChangeRegion = Exclude<KeyedRegion, { kind: "same" }>;

const Line = ({
  number,
  text,
  className,
}: {
  number: number;
  text: string;
  className?: string;
}) => (
  <div className={cn("flex", className)}>
    <span className="text-muted-foreground w-10 shrink-0 pr-2 text-right tabular-nums select-none">
      {number}
    </span>
    <span className="min-w-0 flex-1 pr-3 break-words whitespace-pre-wrap">
      {text || " "}
    </span>
  </div>
);

/** An unchanged run: the lines next to a change, the rest folded. */
const Unchanged = ({
  lines,
  start,
  first,
  last,
}: {
  lines: string[];
  start: number;
  first: boolean;
  last: boolean;
}) => {
  const head = first ? 0 : CONTEXT;
  const tail = last ? 0 : CONTEXT;
  const row = (index: number) => (
    <Line
      key={index}
      number={start + index}
      text={lines[index]}
      className="text-muted-foreground"
    />
  );
  // Folding one line would take as much room as showing it.
  const hidden = lines.length - head - tail;
  if (hidden <= 1) return <div>{lines.map((_, index) => row(index))}</div>;
  return (
    <div>
      {lines.slice(0, head).map((_, index) => row(index))}
      <p className="text-muted-foreground bg-muted/40 px-3 py-0.5 font-sans text-[11px]">
        {hidden} unchanged lines
      </p>
      {lines
        .slice(lines.length - tail)
        .map((_, index) => row(hidden + head + index))}
    </div>
  );
};

/** One side's lines of a change. */
const Side = ({
  label,
  lines,
  start,
  changed,
}: {
  label: string;
  lines: string[];
  start: number;
  changed: boolean;
}) => (
  <div className="bg-background min-w-0 py-1">
    <p className="label-micro text-muted-foreground px-3 pb-1 sm:hidden">
      {label}
    </p>
    {lines.length === 0 ? (
      <p className="text-muted-foreground px-3 font-sans text-[12px]">
        {changed ? "Removed here" : "Nothing here"}
      </p>
    ) : (
      lines
        .slice(0, MAX_LINES)
        .map((line, index) => (
          <Line
            key={index}
            number={start + index}
            text={line}
            className={changed ? "bg-diff-add/10" : undefined}
          />
        ))
    )}
    {lines.length > MAX_LINES && (
      <p className="text-muted-foreground px-3 font-sans text-[12px]">
        {lines.length - MAX_LINES} more lines
      </p>
    )}
  </div>
);

/** The buttons that settle one conflict, and its text once settled. */
const Settle = ({
  region,
  position,
  names,
  choice,
  onChoose,
}: {
  region: ChangeRegion;
  position: number;
  names: SideNames;
  choice: Choice | undefined;
  onChoose: (choice: Choice) => void;
}) => {
  const id = useId();
  const picks: [Pick, string][] = [
    ["theirs", `Use ${names.theirs}`],
    ["mine", `Use ${names.mine}`],
    ["both", "Use both"],
  ];
  return (
    <div className="bg-background flex flex-col gap-2 border-t p-2 font-sans">
      <div
        role="group"
        aria-label={`Conflict ${position}`}
        className="flex flex-wrap items-center gap-1"
      >
        <span className="text-muted-foreground mr-1 flex items-center gap-1 text-[12px]">
          {choice && <CheckIcon className="size-3.5" aria-hidden />}
          Conflict {position}
        </span>
        {picks.map(([pick, label]) => (
          <Button
            key={pick}
            type="button"
            size="xs"
            className="pointer-coarse:h-10"
            variant={choice?.pick === pick ? "default" : "outline"}
            aria-pressed={choice?.pick === pick}
            onClick={() => onChoose({ pick, lines: pickLines(region, pick) })}
          >
            {label}
          </Button>
        ))}
      </div>
      {choice && (
        <div className="flex flex-col gap-1">
          <label htmlFor={id} className="text-muted-foreground text-[12px]">
            Result, edit it if you need to
          </label>
          <Textarea
            id={id}
            value={toFieldText(choice.lines)}
            onChange={(event) =>
              onChoose({
                pick: null,
                lines: fromFieldText(region, event.target.value),
              })
            }
            placeholder="These lines are left out"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            className="max-h-60 min-h-9 font-mono text-[12px] leading-5"
          />
        </div>
      )}
    </div>
  );
};

/**
 * Two versions of a file side by side. Changes only one side made are taken
 * as they are; where both changed the same lines the person picks one, both,
 * or edits the result, and then saves the whole file.
 */
export const MergeEditor = ({
  base,
  mine,
  theirs,
  names,
  readOnly = false,
  busy,
  onSave,
  children,
}: {
  /** What both versions started from, when it's known. */
  base: string | undefined;
  mine: string;
  theirs: string;
  names: SideNames;
  readOnly?: boolean;
  busy: boolean;
  onSave: (text: string) => void;
  /** Buttons that take one side's whole file. */
  children?: ReactNode;
}) => {
  const [choices, setChoices] = useState<Choices>({});
  const regions = useMemo(
    () => keyedRegions(base, mine, theirs),
    [base, mine, theirs],
  );
  const conflicts = regions.filter(isConflict);
  const settled = conflicts.filter((region) => choices[region.key]).length;
  const merged = mergedText(regions, choices);
  useUnsavedChanges(
    "merge",
    settled > 0,
    "The lines you picked haven't been saved.",
  );

  // Where each region starts in either version, for the line numbers.
  const starts = useMemo(() => {
    const at = { mine: 1, theirs: 1 };
    return regions.map((region) => {
      const start = { ...at };
      at.mine += (region.kind === "same" ? region.lines : region.mine).length;
      at.theirs += (
        region.kind === "same" ? region.lines : region.theirs
      ).length;
      return start;
    });
  }, [regions]);

  const progress =
    conflicts.length === 0
      ? "No lines clash, so both sides' changes are kept."
      : `${settled} of ${plural(conflicts.length, "conflict")} settled`;

  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border">
        <div className="label-micro text-muted-foreground grid shrink-0 grid-cols-2 border-b max-sm:hidden">
          <h3 className="px-3 py-2">{names.theirs}</h3>
          <h3 className="border-l px-3 py-2">{names.mine}</h3>
        </div>
        <div
          role="region"
          aria-label="Both versions"
          tabIndex={0}
          className="focus-visible:ring-ring min-h-0 flex-1 overflow-y-auto font-mono text-[12px] leading-5 outline-none focus-visible:ring-1 focus-visible:ring-inset"
        >
          {regions.map((region, index) => {
            if (region.kind === "same") {
              return (
                <Unchanged
                  key={index}
                  lines={region.lines}
                  start={starts[index].mine}
                  first={index === 0}
                  last={index === regions.length - 1}
                />
              );
            }
            const by = region.by;
            return (
              <Fragment key={region.key}>
                <div className="border-y">
                  <div className="bg-border grid gap-px sm:grid-cols-2">
                    <Side
                      label={names.theirs}
                      lines={region.theirs}
                      start={starts[index].theirs}
                      changed={by !== "mine"}
                    />
                    <Side
                      label={names.mine}
                      lines={region.mine}
                      start={starts[index].mine}
                      changed={by !== "theirs"}
                    />
                  </div>
                  {by !== "both" ? (
                    <p className="text-muted-foreground bg-background border-t px-3 py-1.5 font-sans text-[12px]">
                      Changed only in {names[by]}, so it&apos;s kept.
                    </p>
                  ) : (
                    !readOnly && (
                      <Settle
                        region={region}
                        position={conflicts.indexOf(region) + 1}
                        names={names}
                        choice={choices[region.key]}
                        onChoose={(choice) =>
                          setChoices((all) => ({
                            ...all,
                            [region.key]: choice,
                          }))
                        }
                      />
                    )
                  )}
                </div>
              </Fragment>
            );
          })}
        </div>
      </div>
      {!readOnly && (
        <DialogFooter className="flex-row flex-wrap items-center max-sm:[&>button]:flex-1">
          <p
            role="status"
            className="text-muted-foreground text-[13px] max-sm:w-full sm:mr-auto"
          >
            {progress}
          </p>
          {children}
          <Button
            type="button"
            className="max-sm:basis-full"
            disabled={busy || merged === null}
            onClick={() => merged !== null && onSave(merged)}
          >
            Save merged file
          </Button>
        </DialogFooter>
      )}
    </>
  );
};
