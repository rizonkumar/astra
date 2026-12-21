const ADJECTIVES = [
  "bright",
  "calm",
  "clear",
  "crisp",
  "bold",
  "keen",
  "lucid",
  "quiet",
  "rapid",
  "sharp",
  "solid",
  "steady",
  "swift",
  "tidy",
  "vivid",
  "plain",
  "lean",
  "prime",
  "brisk",
  "neat",
];

const NOUNS = [
  "atlas",
  "beacon",
  "canvas",
  "circuit",
  "compass",
  "ember",
  "engine",
  "forge",
  "kernel",
  "lattice",
  "meadow",
  "orbit",
  "pixel",
  "prism",
  "relay",
  "signal",
  "spark",
  "studio",
  "summit",
  "vector",
];

const pick = (words: readonly string[]) =>
  words[Math.floor(Math.random() * words.length)];

/** A short, readable suggestion such as "swift-forge". */
export const randomProjectName = () => `${pick(ADJECTIVES)}-${pick(NOUNS)}`;
