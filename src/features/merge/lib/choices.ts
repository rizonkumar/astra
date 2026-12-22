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

export const pickLines = (region: Change, pick: Pick) =>
  pick === "both" ? [...region.theirs, ...region.mine] : region[pick];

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
  const crlf = [...region.mine, ...region.theirs].some((line) =>
    line.endsWith("\r"),
  );
  return text.split("\n").map((line) => (crlf ? `${line}\r` : line));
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
