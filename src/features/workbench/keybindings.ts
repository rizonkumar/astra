/** Keys a binding can use: letters, digits and a few symbols. */
type Letter =
  | "A"
  | "B"
  | "C"
  | "D"
  | "E"
  | "F"
  | "G"
  | "H"
  | "I"
  | "J"
  | "K"
  | "L"
  | "M"
  | "N"
  | "O"
  | "P"
  | "Q"
  | "R"
  | "S"
  | "T"
  | "U"
  | "V"
  | "W"
  | "X"
  | "Y"
  | "Z";
type Digit = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9";
export type BindingKey = Letter | Digit | "/" | "=" | "-" | "," | "\\";

export interface Keybinding {
  key: BindingKey;
  /** ⌘ on Apple platforms, Ctrl elsewhere. */
  mod?: boolean;
  /** Control on every platform (e.g. ⌃G for go to line). */
  ctrl?: boolean;
  shift?: boolean;
  alt?: boolean;
  /** A second, unmodified key that completes a chord (⌘K Z). */
  then?: BindingKey;
}

const SYMBOL_CODES: Partial<Record<BindingKey, string>> = {
  "/": "Slash",
  "=": "Equal",
  "-": "Minus",
  ",": "Comma",
  "\\": "Backslash",
};

/** Physical key code, so bindings work with ⌥ held and on any layout. */
export const codeFor = (key: BindingKey) =>
  SYMBOL_CODES[key] ?? (/\d/.test(key) ? `Digit${key}` : `Key${key}`);

export const isApplePlatform = () =>
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad|iPod/.test(navigator.userAgent);

export const matchesKeybinding = (
  event: KeyboardEvent,
  binding: Keybinding,
  apple: boolean,
) => {
  const wantsMeta = apple && Boolean(binding.mod);
  const wantsCtrl = Boolean(binding.ctrl) || (!apple && Boolean(binding.mod));
  return (
    event.code === codeFor(binding.key) &&
    event.metaKey === wantsMeta &&
    event.ctrlKey === wantsCtrl &&
    event.shiftKey === Boolean(binding.shift) &&
    event.altKey === Boolean(binding.alt)
  );
};

/** Bindings without ⌘/Ctrl would type characters, so they never fire inside text fields. */
export const usesCommandModifier = (binding: Keybinding) =>
  Boolean(binding.mod || binding.ctrl);

/** Display parts in platform order, e.g. ["⌘", "⇧", "P"] or ["Ctrl", "Shift", "P"]. */
export const keybindingParts = (binding: Keybinding, apple: boolean) => {
  const parts: string[] = [];
  if (apple) {
    if (binding.ctrl) parts.push("⌃");
    if (binding.alt) parts.push("⌥");
    if (binding.shift) parts.push("⇧");
    if (binding.mod) parts.push("⌘");
  } else {
    if (binding.mod || binding.ctrl) parts.push("Ctrl");
    if (binding.alt) parts.push("Alt");
    if (binding.shift) parts.push("Shift");
  }
  parts.push(binding.key);
  if (binding.then) parts.push(binding.then);
  return parts;
};

export const formatKeybinding = (binding: Keybinding, apple: boolean) => {
  const parts = keybindingParts(binding, apple);
  const chord = binding.then ? parts.slice(0, -1) : parts;
  const first = chord.join(apple ? "" : "+");
  return binding.then ? `${first} ${binding.then}` : first;
};
