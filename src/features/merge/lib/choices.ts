import { mergeRegions, type MergeRegion } from "@/lib/merge";

type Change = Extract<MergeRegion, { kind: "change" }>;

/** A region with a key that stays when another part of the file changes. */
export type KeyedRegion =
  Extract<MergeRegion, { kind: "same" }> | (Change & { key: string });

export type Pick = "theirs" | "mine" | "both";

export interface Choice {
  /** Null once the text was edited by hand. */
  pick: Pick | null;
  lines: string[];
}

/** What was decided per conflict, by region key. */
export type Choices = Record<string, Choice | undefined>;

export const keyedRegions = (
  base: string | undefined,
  mine: string,
  theirs: string,
): KeyedRegion[] => {
  const seen = new Map<string, number>();
  return mergeRegions(base, mine, theirs).map((region) => {
    if (region.kind === "same") return region;
    const text = JSON.stringify([region.base, region.mine, region.theirs]);
    const count = seen.get(text) ?? 0;
    seen.set(text, count + 1);
    return { ...region, key: `${count}:${text}` };
  });
};

const hasCrlf = (lines: string[]) => lines.some((line) => line.endsWith("\r"));

export const pickLines = (region: Change, pick: Pick) => {
  if (pick !== "both") return region[pick];
  const { theirs, mine } = region;
  const last = theirs.at(-1);
  // The end of the file has no line ending; with more after it, it needs one.
  const joined =
    last !== undefined &&
    mine.length > 0 &&
    hasCrlf([...theirs, ...mine]) &&
    !last.endsWith("\r")
      ? [...theirs.slice(0, -1), `${last}\r`]
      : theirs;
  return [...joined, ...mine];
};

export const isConflict = (
  region: KeyedRegion,
): region is Change & { key: string } =>
  region.kind === "change" && region.by === "both";

/** Lines as a text field shows them: it has no carriage returns. */
export const toFieldText = (lines: string[]) =>
  lines.map((line) => line.replace(/\r$/, "")).join("\n");

/** The lines typed into the field, with the line endings the region had. */
export const fromFieldText = (region: Change, text: string) => {
  if (text === "") return [];
  const crlf = hasCrlf([...region.mine, ...region.theirs]);
  // A region at the end of the file: its last line has no ending.
  const atEnd = [region.mine.at(-1), region.theirs.at(-1)].some(
    (line) => line !== undefined && !line.endsWith("\r"),
  );
  return text
    .split("\n")
    .map((line, index, lines) =>
      crlf && !(atEnd && index === lines.length - 1) ? `${line}\r` : line,
    );
};

/** The merged file, or null while a conflict is still open. */
export const mergedText = (regions: KeyedRegion[], choices: Choices) => {
  const result: string[] = [];
  for (const region of regions) {
    if (region.kind === "same") result.push(...region.lines);
    else if (region.by !== "both") result.push(...region[region.by]);
    else {
      const choice = choices[region.key];
      if (!choice) return null;
      result.push(...choice.lines);
    }
  }
  return result.join("\n");
};
