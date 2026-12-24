/**
 * How close a piece of code is to a question, on a scale that means the same
 * for every model. A raw score doesn't: one model gives unrelated code 0.1 and
 * another 0.6. So each search also scores a few questions no codebase answers.
 * What their best match gets is what "nothing to do with it" looks like, with
 * this model and this project's code.
 */
export const UNRELATED_QUESTIONS = [
  "where do we tune the piano before the concert",
  "how is the tomato soup kept warm",
  "which mountain trail is open in the winter",
  "how do we knit the sleeves of a sweater",
  "where does the ferry stop on the way to the island",
];

/** The middle one, so a project about soup or pianos changes nothing. */
export const unrelatedScore = (scores: readonly number[]) =>
  scores.length > 0
    ? [...scores].sort((a, b) => a - b)[Math.floor(scores.length / 2)]
    : null;

/** 0 or less for as close as an unrelated question gets, 1 for the same meaning. */
export const closenessOf = (score: number, unrelated: number) =>
  unrelated < 1 ? (score - unrelated) / (1 - unrelated) : 0;

/** Less than this above an unrelated question is chance. */
const MIN_CLOSENESS = 0.1;

/** Whether it is a match at all; true when that couldn't be measured. */
export const isMatch = ({ closeness }: { closeness?: number | null }) =>
  closeness === undefined || closeness === null || closeness >= MIN_CLOSENESS;
