import type { ClassDescription } from "@/features/styles/lib/protocol";
import type { ClassToken } from "@/features/styles/lib/class-regions";

import type { TextEdit } from "./edits";
import type { ClassList } from "./jsx";
import {
  boxOf,
  CannotEdit,
  SIDES,
  type Side,
  type StyleProperty,
  type StyleValue,
} from "./types";

/** What the editor needs to know from the project's Tailwind. */
export interface TailwindLookup {
  describe: (names: string[]) => Promise<ClassDescription[]>;
  /** A class that sets `property` to the value, or null. */
  classFor: (
    property: string,
    value: StyleValue,
    rootPx: number,
  ) => Promise<string | null>;
}

const SIDE_NAMES: Record<string, Side[]> = {
  "": [...SIDES],
  "-inline": ["left", "right"],
  "-block": ["top", "bottom"],
  "-top": ["top"],
  "-right": ["right"],
  "-bottom": ["bottom"],
  "-left": ["left"],
  "-inline-start": ["left"],
  "-inline-end": ["right"],
  "-block-start": ["top"],
  "-block-end": ["bottom"],
};

/** The parts of `group` a class sets, or null when it is about more. */
const partsOf = (group: string, { sets }: ClassDescription) => {
  const plain = sets.filter((name) => !name.startsWith("--"));
  if (plain.length === 0) return null;
  if (group === "padding" || group === "margin") {
    const sides = plain.map((name) =>
      name.startsWith(group) ? SIDE_NAMES[name.slice(group.length)] : undefined,
    );
    return sides.every((side) => side !== undefined) ? sides.flat() : null;
  }
  if (group === "border-radius") {
    return plain.every((name) => /^border-(?:\w+-)*radius$/.test(name))
      ? [group]
      : null;
  }
  if (group === "border-color") {
    return plain.every((name) => /^border-(?:[\w-]+-)?color$/.test(name))
      ? [group]
      : null;
  }
  const also = group === "font-size" ? ["font-size", "line-height"] : [group];
  return plain.includes(group) && plain.every((name) => also.includes(name))
    ? [group]
    : null;
};

interface Group {
  /** "padding", or the property itself. */
  name: string;
  /** The property the new class sets, e.g. "padding-inline". */
  property: string;
  parts: string[];
  value: StyleValue;
}

/** The fewest classes that say it: `p-4` before `px-4`, before `pl-4`. */
const groupsOf = (styles: Partial<Record<StyleProperty, StyleValue>>) => {
  const groups: Group[] = [];
  const boxes: Record<string, Partial<Record<Side, StyleValue>>> = {};
  for (const [name, value] of Object.entries(styles)) {
    const box = boxOf(name as StyleProperty);
    if (box) (boxes[box.box] ??= {})[box.side] = value;
    else groups.push({ name, property: name, parts: [name], value });
  }
  for (const [name, sides] of Object.entries(boxes)) {
    const left = new Set(Object.keys(sides) as Side[]);
    const take = (suffix: string) => {
      const parts = SIDE_NAMES[suffix];
      const value = sides[parts[0]];
      if (!value || !parts.every((side) => left.has(side))) return;
      if (parts.some((side) => sides[side]!.css !== value.css)) return;
      parts.forEach((side) => left.delete(side));
      groups.push({ name, property: name + suffix, parts, value });
    };
    ["", "-inline", "-block", "-top", "-right", "-bottom", "-left"].forEach(
      take,
    );
  }
  return groups;
};

const isWithin = (parts: string[], group: Group) =>
  parts.every((part) => group.parts.includes(part));

/** A class name and the space beside it. */
const removal = (text: string, token: ClassToken, list: ClassList) => {
  const region = list.regions.find(
    ({ from, to }) => from <= token.from && token.to <= to,
  )!;
  const before = /\s+$/.exec(text.slice(region.from, token.from));
  if (before) {
    return { from: token.from - before[0].length, to: token.to, text: "" };
  }
  const after = /^\s+/.exec(text.slice(token.to, region.to));
  return {
    from: token.from,
    to: token.to + (after?.[0].length ?? 0),
    text: "",
  };
};

/** Two removed classes can both claim the space between them. */
const joinRemovals = (edits: TextEdit[]) =>
  [...edits]
    .sort((a, b) => a.from - b.from)
    .reduce<TextEdit[]>((joined, edit) => {
      const last = joined.at(-1);
      if (last && edit.from < last.to) {
        last.to = Math.max(last.to, edit.to);
        last.text += edit.text;
      } else joined.push({ ...edit });
      return joined;
    }, []);

/** `pt-6!` or `!pt-6`, the way the class it goes with has it. */
const importantLike = ({ name }: ClassToken, found: string) =>
  name.endsWith("!") ? `${found}!` : found.replace(/([^:]*)$/, "!$1");

export interface ClassPlan {
  edits: TextEdit[];
  /** Classes for an element that had no class attribute. */
  attribute: string | null;
  /** What was put in, for the panel. */
  added: string[];
  /** `md:p-6` and the like, which still apply at their own size or state. */
  variants: string[];
}

/**
 * Changes an element's Tailwind classes. Classes the code works out are left
 * alone; when one of those decides the property, that is the user's to know.
 */
export const planClasses = async (
  text: string,
  list: ClassList,
  /** The classes the element has on the page. */
  shown: string[],
  styles: Partial<Record<StyleProperty, StyleValue>>,
  tailwind: TailwindLookup,
  rootPx: number,
): Promise<ClassPlan> => {
  const own = list.tokens.map(({ name }) => name);
  const others = shown.filter((name) => !own.includes(name));
  const described = await tailwind.describe([...own, ...others]);
  const tokens = list.tokens.map((token, index) => ({
    token,
    info: described[index],
  }));
  const foreign = others.map((name, index) => ({
    name,
    info: described[own.length + index],
  }));

  const plan: ClassPlan = {
    edits: [],
    attribute: null,
    added: [],
    variants: [],
  };
  const appended: string[] = [];
  const used = new Set<ClassToken>();
  for (const group of groupsOf(styles)) {
    const about = (info: ClassDescription) => partsOf(group.name, info);
    const conflict = foreign.find(({ info }) => {
      const parts = info.variants.length === 0 ? about(info) : null;
      return parts?.some((part) => group.parts.includes(part));
    });
    if (conflict) {
      throw new CannotEdit(
        `The class ${conflict.name} comes from the code: ${list.dynamic ?? "a script changes it"}`,
      );
    }
    const found = await tailwind.classFor(group.property, group.value, rootPx);
    if (!found) {
      throw new CannotEdit("This project's Tailwind has no class for that.");
    }
    for (const { info, token } of tokens) {
      if (info.variants.length > 0 && about(info)) {
        plan.variants.push(token.name);
      }
    }
    const replaced = tokens.filter(({ info, token }) => {
      const parts = info.variants.length === 0 ? about(info) : null;
      return parts !== null && isWithin(parts, group) && !used.has(token);
    });
    replaced.forEach(({ token }) => used.add(token));
    const [first, ...rest] = replaced;
    if (first) {
      const { token, info } = first;
      const mark = info.important ? importantLike(token, found) : found;
      plan.edits.push({ from: token.from, to: token.to, text: mark });
      plan.added.push(mark);
      rest.forEach((item) => plan.edits.push(removal(text, item.token, list)));
    } else {
      // `p-4!` would overrule a plain `pt-6` beside it.
      const stronger = tokens.find(
        ({ info }) =>
          info.important &&
          info.variants.length === 0 &&
          about(info)?.some((part) => group.parts.includes(part)),
      );
      const mark = stronger ? importantLike(stronger.token, found) : found;
      appended.push(mark);
      plan.added.push(mark);
    }
  }
  plan.edits = joinRemovals(plan.edits);
  if (appended.length === 0) return plan;
  if (list.insert) {
    plan.attribute = appended.join(" ");
    return plan;
  }
  const region = list.regions.findLast(({ openEnd }) => !openEnd);
  if (!region) {
    throw new CannotEdit(
      `This element's classes come from the code: ${list.dynamic ?? "className"}`,
    );
  }
  const inside = text.slice(region.from, region.to);
  const last = list.tokens.findLast(
    ({ from, to }) => from >= region.from && to <= region.to,
  );
  if (last) {
    plan.edits.push({
      from: last.to,
      to: last.to,
      text: ` ${appended.join(" ")}`,
    });
  } else {
    const lead = region.openStart && !/^\s/.test(inside) ? " " : "";
    const at = region.openStart ? region.to : region.from;
    plan.edits.push({ from: at, to: at, text: lead + appended.join(" ") });
  }
  return plan;
};
