/**
 * Key strokes and bindings: how a key press is matched, shown, recorded and
 * compared. Pure functions, no React and no stores, so the registry, the
 * dispatcher and the settings editor all agree on what a binding means.
 */

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
const DIGITS = "0123456789".split("");
const SYMBOLS: Record<string, string> = {
  "/": "Slash",
  "=": "Equal",
  "-": "Minus",
  ",": "Comma",
  ".": "Period",
  ";": "Semicolon",
  "'": "Quote",
  "[": "BracketLeft",
  "]": "BracketRight",
  "\\": "Backslash",
  "`": "Backquote",
};
const NAMED: Record<string, string> = {
  "↑": "ArrowUp",
  "↓": "ArrowDown",
  "←": "ArrowLeft",
  "→": "ArrowRight",
  Space: "Space",
  ...Object.fromEntries(
    Array.from({ length: 12 }, (_, i) => [`F${i + 1}`, `F${i + 1}`]),
  ),
};

/** Physical key code per key label; bindings match codes so ⌥ and layouts don't matter. */
const CODES: Record<string, string> = {
  ...Object.fromEntries(LETTERS.map((key) => [key, `Key${key}`])),
  ...Object.fromEntries(DIGITS.map((key) => [key, `Digit${key}`])),
  ...SYMBOLS,
  ...NAMED,
};
const KEYS_BY_CODE = Object.fromEntries(
  Object.entries(CODES).map(([key, code]) => [code, key]),
);

/** A key a binding can use: a letter, digit, symbol, arrow or F-key label. */
export type BindingKey = string;

export interface KeyStroke {
  key: BindingKey;
  /** ⌘ on Apple platforms, Ctrl elsewhere. */
  mod?: boolean;
  /** Control on every platform (e.g. ⌃G for go to line). */
  ctrl?: boolean;
  shift?: boolean;
  alt?: boolean;
}

export interface Keybinding extends KeyStroke {
  /** The second step of a chord (⌘K Z, ⌘K ⌘T). */
  then?: KeyStroke;
}

export const isBindingKey = (key: string) => Object.hasOwn(CODES, key);

/** Physical key code, e.g. "KeyK", "Digit1", "Slash". */
export const codeFor = (key: BindingKey) =>
  Object.hasOwn(CODES, key) ? CODES[key] : key;

export const isApplePlatform = () =>
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad|iPod/.test(navigator.userAgent);

interface KeyEventLike {
  code: string;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/** The modifiers a stroke really needs on this platform. */
const physical = (stroke: KeyStroke, apple: boolean) => ({
  meta: apple && Boolean(stroke.mod),
  ctrl: Boolean(stroke.ctrl) || (!apple && Boolean(stroke.mod)),
  shift: Boolean(stroke.shift),
  alt: Boolean(stroke.alt),
});

export const matchesStroke = (
  event: KeyEventLike,
  stroke: KeyStroke,
  apple: boolean,
) => {
  const want = physical(stroke, apple);
  return (
    event.code === codeFor(stroke.key) &&
    event.metaKey === want.meta &&
    event.ctrlKey === want.ctrl &&
    event.shiftKey === want.shift &&
    event.altKey === want.alt
  );
};

/** Matches a single-stroke binding, or the first stroke of a chord. */
export const matchesKeybinding = matchesStroke;

/**
 * Matches the second step of a chord. An unmodified step also matches with
 * the first step's ⌘/Ctrl still held, so ⌘K T can be typed as ⌘K ⌘T.
 */
export const matchesThen = (
  event: KeyEventLike,
  binding: Keybinding,
  apple: boolean,
) => {
  const then = binding.then;
  if (!then) return false;
  if (matchesStroke(event, then, apple)) return true;
  return (
    isPlain(then) &&
    matchesStroke(
      event,
      { key: then.key, mod: binding.mod, ctrl: binding.ctrl },
      apple,
    )
  );
};

const isPlain = (stroke: KeyStroke) =>
  !stroke.mod && !stroke.ctrl && !stroke.shift && !stroke.alt;

export const hasModifier = (event: KeyEventLike) =>
  event.metaKey || event.ctrlKey || event.altKey || event.shiftKey;

const MODIFIER_KEYS = new Set(["Meta", "Control", "Shift", "Alt", "OS"]);

/** Whether `event.key` is a modifier on its own (no shortcut yet). */
export const isModifierKey = (key: string) => MODIFIER_KEYS.has(key);

/**
 * The stroke a key press records, or null for a lone modifier or a key
 * bindings can't use (Enter, Escape, Tab…). Space needs ⌘ or Ctrl: alone it
 * presses buttons and types.
 */
export const strokeFromEvent = (
  event: KeyEventLike & { key: string },
  apple: boolean,
): KeyStroke | null => {
  if (MODIFIER_KEYS.has(event.key)) return null;
  const key = KEYS_BY_CODE[event.code];
  if (!key) return null;
  if (key === "Space" && !event.metaKey && !event.ctrlKey) return null;
  const stroke: KeyStroke = { key };
  if (apple ? event.metaKey : event.ctrlKey) stroke.mod = true;
  if (apple && event.ctrlKey) stroke.ctrl = true;
  if (event.shiftKey) stroke.shift = true;
  if (event.altKey) stroke.alt = true;
  return stroke;
};

/** Bindings without ⌘/Ctrl would type characters, so they never fire inside text fields. */
export const usesCommandModifier = (binding: KeyStroke) =>
  Boolean(binding.mod || binding.ctrl) || /^F\d/.test(binding.key);

/** Display parts of one stroke in platform order, e.g. ["⌘", "⇧", "P"] or ["Ctrl", "Shift", "P"]. */
export const strokeParts = (stroke: KeyStroke, apple: boolean) => {
  const parts: string[] = [];
  if (apple) {
    if (stroke.ctrl) parts.push("⌃");
    if (stroke.alt) parts.push("⌥");
    if (stroke.shift) parts.push("⇧");
    if (stroke.mod) parts.push("⌘");
  } else {
    if (stroke.mod || stroke.ctrl) parts.push("Ctrl");
    if (stroke.alt) parts.push("Alt");
    if (stroke.shift) parts.push("Shift");
  }
  parts.push(stroke.key);
  return parts;
};

/** One array of parts per step: [["⌘", "K"], ["T"]]. */
export const keybindingSteps = (binding: Keybinding, apple: boolean) =>
  binding.then
    ? [strokeParts(binding, apple), strokeParts(binding.then, apple)]
    : [strokeParts(binding, apple)];

/** Flat display parts (both steps), kept for simple key-cap rows. */
export const keybindingParts = (binding: Keybinding, apple: boolean) =>
  keybindingSteps(binding, apple).flat();

const formatStroke = (stroke: KeyStroke, apple: boolean) =>
  strokeParts(stroke, apple).join(apple ? "" : "+");

/** "⌘⇧P", "⌘K T", "Ctrl+Shift+P", "Ctrl+K Ctrl+T". */
export const formatKeybinding = (binding: Keybinding, apple: boolean) =>
  binding.then
    ? `${formatStroke(binding, apple)} ${formatStroke(binding.then, apple)}`
    : formatStroke(binding, apple);

/** Spoken form for screen readers: "Command Shift P", "Control K then T". */
export const describeKeybinding = (binding: Keybinding, apple: boolean) => {
  const words = (stroke: KeyStroke) =>
    [
      stroke.ctrl && "Control",
      stroke.alt && (apple ? "Option" : "Alt"),
      stroke.shift && "Shift",
      stroke.mod && (apple ? "Command" : "Control"),
      stroke.key,
    ]
      .filter(Boolean)
      .join(" ");
  return binding.then
    ? `${words(binding)} then ${words(binding.then)}`
    : words(binding);
};

/** Lower-case text a search for "cmd+shift+p", "⌘⇧P" or "ctrl p" can match. */
export const keybindingSearchText = (binding: Keybinding, apple: boolean) => {
  const strokes = binding.then ? [binding, binding.then] : [binding];
  const named = strokes
    .map((stroke) =>
      [
        stroke.ctrl && "ctrl",
        // "alt" is also what a Mac user may type for ⌥.
        stroke.alt && (apple ? "optalt" : "alt"),
        stroke.shift && "shift",
        stroke.mod && (apple ? "cmd" : "ctrl"),
        stroke.key.toLowerCase(),
      ]
        .filter(Boolean)
        .join(""),
    )
    .join("");
  return [formatKeybinding(binding, apple), named]
    .join(" ")
    .toLowerCase()
    .replace(/[\s+]/g, "");
};

/** Normalises a search query the same way as `keybindingSearchText`. */
export const normalizeKeyQuery = (query: string) =>
  query
    .toLowerCase()
    .replace(/command|meta|super/g, "cmd")
    .replace(/control/g, "ctrl")
    .replace(/option/g, "opt")
    .replace(/[\s+]/g, "");

const strokeEquals = (a: KeyStroke, b: KeyStroke, apple: boolean) => {
  const x = physical(a, apple);
  const y = physical(b, apple);
  return (
    a.key === b.key &&
    x.meta === y.meta &&
    x.ctrl === y.ctrl &&
    x.shift === y.shift &&
    x.alt === y.alt
  );
};

const thenEquals = (a: Keybinding, b: Keybinding, apple: boolean) => {
  if (!a.then || !b.then) return !a.then && !b.then;
  if (strokeEquals(a.then, b.then, apple)) return true;
  // An unmodified step also fires with the first step's modifier held.
  const lenient = (plain: Keybinding, other: Keybinding) =>
    isPlain(plain.then!) &&
    strokeEquals(
      { key: plain.then!.key, mod: plain.mod, ctrl: plain.ctrl },
      other.then!,
      apple,
    );
  return lenient(a, b) || lenient(b, a);
};

/** Same keys on this platform (Ctrl+B and ⌃B are the same off Apple). */
export const keybindingsEqual = (
  a: Keybinding | null | undefined,
  b: Keybinding | null | undefined,
  apple: boolean,
) => {
  if (!a || !b) return !a && !b;
  return strokeEquals(a, b, apple) && thenEquals(a, b, apple);
};

/** One binding is a single stroke that starts the other's chord (⌘K vs ⌘K T). */
export const isChordPrefix = (a: Keybinding, b: Keybinding, apple: boolean) =>
  Boolean(a.then) !== Boolean(b.then) && strokeEquals(a, b, apple);

/** Copies only the known fields, so stored bindings stay small and comparable. */
export const cleanStroke = (stroke: KeyStroke): KeyStroke => ({
  key: stroke.key,
  ...(stroke.mod && { mod: true }),
  ...(stroke.ctrl && { ctrl: true }),
  ...(stroke.shift && { shift: true }),
  ...(stroke.alt && { alt: true }),
});

export const cleanKeybinding = (binding: Keybinding): Keybinding => ({
  ...cleanStroke(binding),
  ...(binding.then && { then: cleanStroke(binding.then) }),
});

/** A stored binding is usable: known keys, at most two steps. */
export const isValidKeybinding = (value: unknown): value is Keybinding => {
  if (!value || typeof value !== "object") return false;
  const binding = value as Keybinding;
  if (typeof binding.key !== "string" || !isBindingKey(binding.key)) {
    return false;
  }
  if (binding.then === undefined) return true;
  return (
    typeof binding.then === "object" &&
    binding.then !== null &&
    typeof binding.then.key === "string" &&
    isBindingKey(binding.then.key)
  );
};
