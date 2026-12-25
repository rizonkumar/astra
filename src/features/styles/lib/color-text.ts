import { COLOR_NAMES } from "./color-names";

/** sRGB, 0 to 1 each. */
export interface Rgba {
  red: number;
  green: number;
  blue: number;
  alpha: number;
}

type Triple = [number, number, number];

/** How a colour is written, so another one can be written the same way. */
interface Notation {
  /** "#", "name" or the function's own name. */
  kind: string;
  /** The text of the three channels, as it is written. */
  channels: Triple | string[];
  /** Between two channels: ", ", "," or " ". */
  separator: string;
  /** Before the opacity: ", ", " / " or "/". */
  slash: string;
  alpha: string | null;
}

export interface ParsedColor {
  rgba: Rgba;
  notation: Notation;
}

/* ───────────────────────────── Colour spaces ───────────────────────────── */

const clamp = (value: number, min = 0, max = 1) =>
  Math.min(max, Math.max(min, value));

const multiply = (matrix: Triple[], [a, b, c]: Triple) =>
  matrix.map(([x, y, z]) => x * a + y * b + z * c) as Triple;

const toLinear = (value: number) =>
  Math.abs(value) <= 0.04045
    ? value / 12.92
    : Math.sign(value) * ((Math.abs(value) + 0.055) / 1.055) ** 2.4;

const toGamma = (value: number) =>
  Math.abs(value) <= 0.0031308
    ? value * 12.92
    : Math.sign(value) * (1.055 * Math.abs(value) ** (1 / 2.4) - 0.055);

const LINEAR_TO_LMS: Triple[] = [
  [0.4122214708, 0.5363325363, 0.0514459929],
  [0.2119034982, 0.6806995451, 0.1073969566],
  [0.0883024619, 0.2817188376, 0.6299787005],
];
const LMS_TO_LINEAR: Triple[] = [
  [4.0767416621, -3.3077115913, 0.2309699292],
  [-1.2684380046, 2.6097574011, -0.3413193965],
  [-0.0041960863, -0.7034186147, 1.707614701],
];
const LMS_TO_OKLAB: Triple[] = [
  [0.2104542553, 0.793617785, -0.0040720468],
  [1.9779984951, -2.428592205, 0.4505937099],
  [0.0259040371, 0.7827717662, -0.808675766],
];
const OKLAB_TO_LMS: Triple[] = [
  [1, 0.3963377774, 0.2158037573],
  [1, -0.1055613458, -0.0638541728],
  [1, -0.0894841775, -1.291485548],
];

const oklabToRgb = (lab: Triple) =>
  multiply(
    LMS_TO_LINEAR,
    multiply(OKLAB_TO_LMS, lab).map((part) => part ** 3) as Triple,
  ).map(toGamma) as Triple;
const rgbToOklab = (rgb: Triple) =>
  multiply(
    LMS_TO_OKLAB,
    multiply(LINEAR_TO_LMS, rgb.map(toLinear) as Triple).map(
      Math.cbrt,
    ) as Triple,
  );

/** With D50 as white, as `lab()` has it. */
const LINEAR_TO_XYZ: Triple[] = [
  [0.4360657469, 0.3851515096, 0.1430784348],
  [0.2224931666, 0.7168870117, 0.0606169814],
  [0.0139239236, 0.0970812928, 0.7140993568],
];
const XYZ_TO_LINEAR: Triple[] = [
  [3.1341359, -1.6173863, -0.4906628],
  [-0.9787955, 1.9162544, 0.0334429],
  [0.0719554, -0.2289769, 1.4053861],
];
const WHITE: Triple = [0.9642956764, 1, 0.8251046025];
const EPSILON = 216 / 24389;
const KAPPA = 24389 / 27;

const labToRgb = ([l, a, b]: Triple) => {
  const y = (l + 16) / 116;
  const lift = (value: number) =>
    value ** 3 > EPSILON ? value ** 3 : (116 * value - 16) / KAPPA;
  const xyz: Triple = [
    lift(a / 500 + y) * WHITE[0],
    l > KAPPA * EPSILON ? y ** 3 : l / KAPPA,
    lift(y - b / 200) * WHITE[2],
  ];
  return multiply(XYZ_TO_LINEAR, xyz).map(toGamma) as Triple;
};
const rgbToLab = (rgb: Triple): Triple => {
  const [x, y, z] = multiply(LINEAR_TO_XYZ, rgb.map(toLinear) as Triple).map(
    (part, index) => {
      const value = part / WHITE[index];
      return value > EPSILON ? Math.cbrt(value) : (KAPPA * value + 16) / 116;
    },
  );
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
};

/** Colourfulness and hue of a pair of axes, and back. */
const toPolar = ([l, a, b]: Triple): Triple => [
  l,
  Math.hypot(a, b),
  ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360,
];
const fromPolar = ([l, c, h]: Triple): Triple => [
  l,
  c * Math.cos((h * Math.PI) / 180),
  c * Math.sin((h * Math.PI) / 180),
];

/** Hue, and the highest and lowest channel. */
const hueOf = ([red, green, blue]: Triple) => {
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const delta = max - min;
  let hue = 0;
  if (delta > 0) {
    if (max === red) hue = ((green - blue) / delta + 6) % 6;
    else if (max === green) hue = (blue - red) / delta + 2;
    else hue = (red - green) / delta + 4;
  }
  return { hue: hue * 60, max, min };
};

const rgbToHsl = (rgb: Triple): Triple => {
  const { hue, max, min } = hueOf(rgb);
  const light = (max + min) / 2;
  const spread = 1 - Math.abs(2 * light - 1);
  return [hue, spread > 0 ? ((max - min) / spread) * 100 : 0, light * 100];
};
const hslToRgb = ([h, s, l]: Triple): Triple => {
  const [saturation, light] = [clamp(s / 100), clamp(l / 100)];
  const reach = saturation * Math.min(light, 1 - light);
  const part = (offset: number) => {
    const k = (offset + (((h % 360) + 360) % 360) / 30) % 12;
    return light - reach * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [part(0), part(8), part(4)];
};

const rgbToHwb = (rgb: Triple): Triple => {
  const { hue, max, min } = hueOf(rgb);
  return [hue, min * 100, (1 - max) * 100];
};
const hwbToRgb = ([h, w, b]: Triple): Triple => {
  const [white, black] = [w / 100, b / 100];
  const total = white + black;
  if (total >= 1) return [white / total, white / total, white / total];
  return hslToRgb([h, 100, 50]).map(
    (part) => part * (1 - total) + white,
  ) as Triple;
};

/* ────────────────────────────── Functions ────────────────────────────── */

interface Channel {
  /** What 100% stands for; null where a percentage has no meaning. */
  full: number | null;
  /** Written with a % by itself; a bare number counts the same. */
  percent?: boolean;
  isHue?: boolean;
  /** Decimals of a number; a percentage gets two less. */
  digits: number;
}

interface Space {
  channels: [Channel, Channel, Channel];
  toRgb: (values: Triple) => Triple;
  fromRgb: (rgb: Triple) => Triple;
}

const HUE: Channel = { full: null, isHue: true, digits: 1 };
const PERCENT: Channel = { full: 100, percent: true, digits: 1 };
const BYTE: Channel = { full: 255, digits: 0 };

const RGB: Space = {
  channels: [BYTE, BYTE, BYTE],
  toRgb: (values) => values.map((value) => value / 255) as Triple,
  fromRgb: (rgb) => rgb.map((value) => value * 255) as Triple,
};
const HSL: Space = {
  channels: [HUE, PERCENT, PERCENT],
  toRgb: hslToRgb,
  fromRgb: rgbToHsl,
};

const SPACES = new Map<string, Space>(
  Object.entries({
    rgb: RGB,
    rgba: RGB,
    hsl: HSL,
    hsla: HSL,
    hwb: {
      channels: [HUE, PERCENT, PERCENT],
      toRgb: hwbToRgb,
      fromRgb: rgbToHwb,
    },
    lab: {
      channels: [
        { full: 100, digits: 2 },
        { full: 125, digits: 2 },
        { full: 125, digits: 2 },
      ],
      toRgb: labToRgb,
      fromRgb: rgbToLab,
    },
    lch: {
      channels: [
        { full: 100, digits: 2 },
        { full: 150, digits: 2 },
        { ...HUE, digits: 2 },
      ],
      toRgb: (values) => labToRgb(fromPolar(values)),
      fromRgb: (rgb) => toPolar(rgbToLab(rgb)),
    },
    oklab: {
      channels: [
        { full: 1, digits: 4 },
        { full: 0.4, digits: 4 },
        { full: 0.4, digits: 4 },
      ],
      toRgb: oklabToRgb,
      fromRgb: rgbToOklab,
    },
    oklch: {
      channels: [
        { full: 1, digits: 4 },
        { full: 0.4, digits: 4 },
        { ...HUE, digits: 2 },
      ],
      toRgb: (values) => oklabToRgb(fromPolar(values)),
      fromRgb: (rgb) => toPolar(rgbToOklab(rgb)),
    },
  }),
);

const NUMBER =
  /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(%|deg|rad|grad|turn)?$/i;
const DEGREES: Record<string, number> = {
  deg: 1,
  rad: 180 / Math.PI,
  grad: 0.9,
  turn: 360,
};

const readChannel = (text: string, channel: Channel) => {
  const match = NUMBER.exec(text);
  if (!match) return null;
  const value = Number(match[1]);
  const unit = match[2]?.toLowerCase();
  if (!unit) return value;
  if (unit !== "%") return channel.isHue ? value * DEGREES[unit] : null;
  return channel.full === null ? null : (value / 100) * channel.full;
};

const round = (value: number, digits: number) =>
  String(Number(value.toFixed(Math.max(digits, 0))));

/** `value` with the unit that stood in its place. */
const writeChannel = (value: number, channel: Channel, like: string) => {
  const unit = NUMBER.exec(like)?.[2] ?? "";
  if (unit === "%" && channel.full !== null) {
    const digits = channel.percent ? channel.digits : 1;
    return `${round((value / channel.full) * 100, digits)}%`;
  }
  const degrees = DEGREES[unit.toLowerCase()];
  if (degrees)
    return `${round(value / degrees, unit === "turn" || unit === "rad" ? 3 : channel.digits)}${unit}`;
  return round(value, channel.digits);
};

const readAlpha = (text: string) => {
  const match = NUMBER.exec(text);
  if (!match || (match[2] && match[2] !== "%")) return null;
  return clamp(Number(match[1]) / (match[2] ? 100 : 1));
};

/* ──────────────────────────── Reading, writing ──────────────────────────── */

const HEX = /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i;

const readHexColor = (text: string): Rgba => {
  const digits = text.slice(1);
  const full =
    digits.length < 6 ? [...digits].map((digit) => digit + digit) : null;
  const pairs = full ?? digits.match(/../g)!;
  const [red, green, blue, alpha = 1] = pairs.map(
    (pair) => parseInt(pair, 16) / 255,
  );
  return { red, green, blue, alpha };
};

/**
 * Reads a colour with the way it is written. Null for one that can't be
 * changed by hand: `rgb(from …)`, `calc()`, `none`, `color()` and the like.
 */
export const parseColor = (text: string): ParsedColor | null => {
  if (HEX.test(text)) {
    return {
      rgba: readHexColor(text),
      notation: {
        kind: "#",
        channels: [text],
        separator: "",
        slash: "",
        alpha: null,
      },
    };
  }
  const named = COLOR_NAMES.get(text.toLowerCase());
  if (named) {
    return {
      rgba: readHexColor(`#${named}`),
      notation: {
        kind: "name",
        channels: [text],
        separator: "",
        slash: "",
        alpha: null,
      },
    };
  }
  const call = /^([a-z]+)\(\s*([^()]*?)\s*\)$/i.exec(text);
  const space = call && SPACES.get(call[1].toLowerCase());
  if (!space) return null;
  const body = call[2];
  const legacy = body.includes(",");
  const parts = legacy
    ? /^([^\s,]+)(\s*,\s*)([^\s,]+)\s*,\s*([^\s,]+)(?:(\s*,\s*)([^\s,]+))?$/
    : /^([^\s/]+)(\s+)([^\s/]+)\s+([^\s/]+)(?:(\s*\/\s*)([^\s/]+))?$/;
  const match = parts.exec(body);
  if (!match) return null;
  const [, first, separator, second, third, slash, alphaText] = match;
  const channels = [first, second, third];
  const values = channels.map((channel, index) =>
    readChannel(channel, space.channels[index]),
  );
  const alpha = alphaText === undefined ? 1 : readAlpha(alphaText);
  if (values.includes(null) || alpha === null) return null;
  const [red, green, blue] = space
    .toRgb(values as Triple)
    .map((part) => clamp(part));
  return {
    rgba: { red, green, blue, alpha },
    notation: {
      kind: call[1],
      channels,
      separator,
      slash: slash ?? (legacy ? separator : " / "),
      alpha: alphaText ?? null,
    },
  };
};

const byte = (value: number) =>
  Math.round(clamp(value) * 255)
    .toString(16)
    .padStart(2, "0");

/** #rrggbb, with the opacity after it when there is any. */
export const toHexText = ({ red, green, blue, alpha }: Rgba) =>
  `#${byte(red)}${byte(green)}${byte(blue)}${alpha < 1 ? byte(alpha) : ""}`;

const isSameColor = (a: Rgba, b: Rgba) =>
  byte(a.red) === byte(b.red) &&
  byte(a.green) === byte(b.green) &&
  byte(a.blue) === byte(b.blue);

const writeHex = (color: Rgba, like: string) => {
  let hex = toHexText(color);
  if (like.length <= 5 && /^#(?:(.)\1)+$/.test(hex)) {
    hex = hex.replace(/([\da-f])\1/g, "$1");
  }
  return /[A-F]/.test(like) ? hex.toUpperCase() : hex;
};

/**
 * `color` written the way `original` is: its notation, separators and units.
 * A named colour becomes a hex code. What didn't change keeps its own text.
 */
export const writeColor = (
  color: Rgba,
  { rgba, notation }: ParsedColor,
): string => {
  const { kind, channels, separator, slash, alpha } = notation;
  const same = isSameColor(color, rgba);
  const sameAlpha = byte(color.alpha) === byte(rgba.alpha);
  if (kind === "#" || kind === "name") {
    const [text] = channels as string[];
    if (same && sameAlpha) return text;
    return writeHex(color, kind === "#" ? text : "#rrggbb");
  }
  const space = SPACES.get(kind.toLowerCase())!;
  const { red, green, blue } = color;
  const texts = same
    ? (channels as string[])
    : space.fromRgb([red, green, blue]).map((value, index) => {
        const channel = space.channels[index];
        const text = String(channels[index]);
        // A grey has no hue: any would do, so the one there stays.
        const isGrey = byte(red) === byte(green) && byte(green) === byte(blue);
        return channel.isHue && isGrey
          ? text
          : writeChannel(value, channel, text);
      });
  const alphaText = sameAlpha
    ? alpha
    : alpha?.endsWith("%")
      ? `${round(color.alpha * 100, 1)}%`
      : color.alpha === 1 && !/a$/i.test(kind)
        ? null
        : round(color.alpha, 2);
  // The old way, with commas, has a name of its own for a see-through colour.
  const name =
    alphaText !== null && separator.includes(",") && /^(?:rgb|hsl)$/i.test(kind)
      ? `${kind}a`
      : kind;
  return `${name}(${texts.join(separator)}${alphaText === null ? "" : slash + alphaText})`;
};
