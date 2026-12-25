import { markMath, readFormula } from "@/components/ai-elements/math/mark-math";

/** Commands that read better as a sign; any other keeps its name ("log"). */
const SIGNS: Record<string, string> = {
  times: "×",
  cdot: "·",
  div: "÷",
  pm: "±",
  le: "≤",
  leq: "≤",
  ge: "≥",
  geq: "≥",
  ne: "≠",
  neq: "≠",
  approx: "≈",
  to: "→",
  rightarrow: "→",
  infty: "∞",
  sum: "∑",
  prod: "∏",
};

/** A formula in one line of plain text: `O(n \log n)` is "O(n log n)". */
const plainFormula = (tex: string) =>
  tex
    .replace(/\\(?:left|right|,|;|:|!|quad|qquad)(?![A-Za-z])/g, " ")
    .replace(
      /\\(?:text|mathrm|mathbf|mathit|operatorname)\s*\{([^{}]*)\}/g,
      "$1",
    )
    .replace(/\\d?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, "$1/$2")
    .replace(/\\sqrt\s*\{([^{}]*)\}/g, "√($1)")
    .replace(/\\([A-Za-z]+)/g, (_, name: string) => SIGNS[name] ?? name)
    .replace(/[{}\\]/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** First paragraph of a reply as plain text. */
export const firstParagraph = (text: string) => {
  const paragraph =
    text
      .split(/\n\s*\n/)
      .map((block) => block.trim())
      .find((block) => block && !block.startsWith("```")) ?? "";
  const formulas: string[] = [];
  return (
    markMath(paragraph)
      // Out of the way first: `_` and `*` mean something else in a formula.
      .replace(/`([^`]*)`/g, (code, inside: string) => {
        const formula = readFormula(inside);
        if (!formula) return code;
        formulas.push(plainFormula(formula.tex));
        return `\uE010${formulas.length - 1}\uE010`;
      })
      .replace(/^#+\s*/gm, "")
      .replace(/[*_`~]/g, "")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/\uE010(\d+)\uE010/g, (_, index: string) => formulas[+index])
      .trim()
  );
};
