import { describe, expect, it } from "vitest";

import { mergeTexts, textChanges } from "@/lib/merge";

const BASE = "one\ntwo\nthree\nfour\nfive";

describe("mergeTexts", () => {
  it("takes the only side that changed", () => {
    expect(mergeTexts(BASE, BASE, "x")).toBe("x");
    expect(mergeTexts(BASE, "x", BASE)).toBe("x");
    expect(mergeTexts(BASE, "x", "x")).toBe("x");
  });

  it("keeps changes to different lines", () => {
    expect(
      mergeTexts(BASE, BASE.replace("one", "ONE"), BASE.replace("five", "V")),
    ).toBe("ONE\ntwo\nthree\nfour\nV");
    expect(mergeTexts(BASE, BASE.replace("two\n", ""), `${BASE}\nsix`)).toBe(
      "one\nthree\nfour\nfive\nsix",
    );
  });

  it("keeps mine where both changed a line, and the rest of theirs", () => {
    expect(
      mergeTexts(
        BASE,
        BASE.replace("two", "mine"),
        BASE.replace("two", "theirs").replace("four", "4"),
      ),
    ).toBe("one\nmine\nthree\n4\nfive");
  });

  it("keeps both when each added lines in one place, and one of the same", () => {
    expect(mergeTexts("a\nb", "a\nmine\nb", "a\ntheirs\nb")).toBe(
      "a\ntheirs\nmine\nb",
    );
    expect(mergeTexts("a\nb", "a\nnew\nb", "a\nnew\nb\nc")).toBe(
      "a\nnew\nb\nc",
    );
  });

  it("starts from an empty file", () => {
    expect(mergeTexts("", "a", "")).toBe("a");
  });
});

/** The same "random" texts on every run. */
const random = (seed: number) => () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};

describe("textChanges", () => {
  it("turns one text into the other", () => {
    const next = random(7);
    const text = () =>
      Array.from(
        { length: Math.floor(next() * 7) },
        () => ["", "a", "ab", "b", "abc"][Math.floor(next() * 5)],
      ).join("\n");
    for (let run = 0; run < 3000; run++) {
      const before = text();
      const after = text();
      const changes = textChanges(before, after);
      let result = before;
      for (const { from, to, insert } of changes.toReversed()) {
        result = result.slice(0, from) + insert + result.slice(to);
      }
      expect({ before, result }).toEqual({ before, result: after });
      // In order and apart, as an editor needs them.
      changes.forEach((change, index) => {
        expect(change.from).toBeGreaterThanOrEqual(changes[index - 1]?.to ?? 0);
      });
    }
  });

  it("touches only the characters that differ", () => {
    expect(
      textChanges("one\ntwo words\nend", "one\ntwo big words\nend"),
    ).toEqual([{ from: 8, to: 8, insert: "big " }]);
  });
});
