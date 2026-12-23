"use client";

import { SquareDashedIcon } from "lucide-react";
import { useState } from "react";

import { IconButton } from "@/features/projects/components/workspace/icon-button";

import {
  SIDES,
  type Side,
  type StyleProperty,
  type StyleValue,
} from "../lib/types";
import { showLength } from "../lib/values";
import { LengthField } from "./length-field";

const LIMITS = {
  padding: { min: 0 },
  margin: { min: -9_999, allowAuto: true },
};

const AXES: { mark: string; name: string; sides: Side[] }[] = [
  { mark: "X", name: "left and right", sides: ["left", "right"] },
  { mark: "Y", name: "top and bottom", sides: ["top", "bottom"] },
];

/** Padding or margin: two sides at a time, or each on its own. */
export const BoxField = ({
  box,
  valueOf,
  disabled,
  onChange,
  onEnd,
}: {
  box: "padding" | "margin";
  valueOf: (property: StyleProperty) => string;
  disabled: boolean;
  onChange: (
    styles: Partial<Record<StyleProperty, StyleValue>>,
    field: string,
  ) => void;
  onEnd: () => void;
}) => {
  const [each, setEach] = useState(false);
  const fields = each
    ? SIDES.map((side) => ({
        mark: side[0].toUpperCase(),
        name: side,
        sides: [side] as Side[],
      }))
    : AXES;
  const title = box === "padding" ? "Padding" : "Margin";

  return (
    <div
      role="group"
      aria-label={title}
      className="flex items-start gap-2 pl-2"
    >
      <span className="text-muted-foreground flex h-7 w-16 shrink-0 items-center text-[13px] pointer-coarse:h-10">
        {title}
      </span>
      <div className="grid min-w-0 flex-1 grid-cols-2 gap-1.5">
        {fields.map(({ mark, name, sides }) => {
          const values = sides.map((side) => valueOf(`${box}-${side}`));
          const same = values.every(
            (value) => showLength(value) === showLength(values[0]),
          );
          return (
            <LengthField
              key={mark + name}
              label={`${title}, ${name}`}
              mark={mark}
              value={same ? values[0] : null}
              from={values[0]}
              limits={LIMITS[box]}
              disabled={disabled}
              onChange={(css) =>
                onChange(
                  Object.fromEntries(
                    sides.map((side) => [`${box}-${side}`, { css }]),
                  ),
                  `${box} ${name}`,
                )
              }
              onEnd={onEnd}
            />
          );
        })}
      </div>
      <IconButton
        label={
          each
            ? `Change ${box} two sides at a time`
            : `Change each side's ${box}`
        }
        pressed={each}
        onClick={() => setEach(!each)}
        className="shrink-0"
      >
        <SquareDashedIcon strokeWidth={1.5} />
      </IconButton>
    </div>
  );
};
