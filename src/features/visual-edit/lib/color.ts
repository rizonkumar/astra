const known = new Map<string, string | null>();
let context: CanvasRenderingContext2D | null | undefined;

const read = (css: string) => {
  if (typeof document === "undefined") return null;
  context ??= Object.assign(document.createElement("canvas"), {
    width: 1,
    height: 1,
  }).getContext("2d", { willReadFrequently: true });
  if (!context || !CSS.supports("color", css)) return null;
  context.clearRect(0, 0, 1, 1);
  context.fillStyle = css;
  context.fillRect(0, 0, 1, 1);
  const [red, green, blue, alpha] = context.getImageData(0, 0, 1, 1).data;
  const parts = alpha === 255 ? [red, green, blue] : [red, green, blue, alpha];
  return `#${parts.map((part) => part.toString(16).padStart(2, "0")).join("")}`;
};

/** Any CSS colour as #rrggbb (or #rrggbbaa); null when it isn't one. */
export const toHex = (css: string) => {
  let hex = known.get(css);
  if (hex === undefined) {
    if (known.size > 2_000) known.clear();
    known.set(css, (hex = read(css)));
  }
  return hex;
};

export const isTransparent = (hex: string | null) =>
  hex !== null && hex.length === 9 && hex.endsWith("00");

/** "#abc", "abc" or "#aabbcc", as typed; null when it isn't one. */
export const readHex = (typed: string) => {
  const digits = /^#?([\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i.exec(
    typed.trim(),
  )?.[1];
  if (!digits) return null;
  const full =
    digits.length === 3
      ? [...digits].map((digit) => digit + digit).join("")
      : digits;
  return `#${full.toLowerCase()}`;
};
