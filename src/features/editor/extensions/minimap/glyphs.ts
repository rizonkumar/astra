/**
 * Tiny glyphs for the "text" render mode, like VS Code's renderCharacters:
 * each printable ASCII character is drawn once in the code font at a large
 * size, then averaged down to a `width` × `height` grid of coverage values
 * (0–1). Drawing a character in the minimap scales its colour's alpha by
 * those values, so the strip shows the real shapes of the code.
 */

const FIRST = 33;
const LAST = 126;
const SOURCE_SIZE = 24;

export interface GlyphAtlas {
  width: number;
  height: number;
  /** Coverage for a character code, row-major; a mid-grey block for others. */
  get: (code: number) => Float32Array;
}

const atlases = new Map<string, GlyphAtlas>();

export const glyphAtlas = (
  fontFamily: string,
  width: number,
  height: number,
): GlyphAtlas => {
  const key = `${fontFamily}|${width}|${height}`;
  const cached = atlases.get(key);
  if (cached) return cached;

  const cellWidth = Math.ceil(SOURCE_SIZE * 0.62);
  // The band between the cap height and just below the baseline carries the
  // shape of code; descenders and line gap would only dilute it.
  const top = Math.round(SOURCE_SIZE * 0.18);
  const bottom = Math.round(SOURCE_SIZE * 1.02);
  const cellHeight = bottom - top;
  const canvas = document.createElement("canvas");
  canvas.width = cellWidth * (LAST - FIRST + 1);
  canvas.height = SOURCE_SIZE + 8;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  const glyphs = new Map<number, Float32Array>();
  const fallback = new Float32Array(width * height).fill(0.45);

  if (context) {
    context.font = `${SOURCE_SIZE}px ${fontFamily}`;
    context.textBaseline = "alphabetic";
    context.fillStyle = "#000";
    for (let code = FIRST; code <= LAST; code++) {
      context.fillText(
        String.fromCharCode(code),
        (code - FIRST) * cellWidth,
        SOURCE_SIZE * 0.82,
      );
    }
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    for (let code = FIRST; code <= LAST; code++) {
      const x0 = (code - FIRST) * cellWidth;
      const cells = new Float32Array(width * height);
      let max = 0;
      for (let gy = 0; gy < height; gy++) {
        const sy0 = top + Math.floor((gy * cellHeight) / height);
        const sy1 = top + Math.floor(((gy + 1) * cellHeight) / height);
        for (let gx = 0; gx < width; gx++) {
          const sx0 = x0 + Math.floor((gx * cellWidth) / width);
          const sx1 = x0 + Math.floor(((gx + 1) * cellWidth) / width);
          let sum = 0;
          let count = 0;
          for (let sy = sy0; sy < sy1; sy++) {
            for (let sx = sx0; sx < sx1; sx++) {
              sum += data[(sy * canvas.width + sx) * 4 + 3];
              count++;
            }
          }
          const value = count ? sum / count / 255 : 0;
          cells[gy * width + gx] = value;
          max = Math.max(max, value);
        }
      }
      // Thin glyphs average out to almost nothing at this size; lift them
      // so every character stays visible, keeping the relative shape.
      const gain = max > 0 ? Math.min(3, 0.9 / max) : 0;
      for (let i = 0; i < cells.length; i++) {
        cells[i] = Math.min(1, cells[i] * gain);
      }
      glyphs.set(code, cells);
    }
  }

  const atlas: GlyphAtlas = {
    width,
    height,
    get: (code) => glyphs.get(code) ?? fallback,
  };
  atlases.set(key, atlas);
  return atlas;
};
