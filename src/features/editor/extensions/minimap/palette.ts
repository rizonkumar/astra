/** Colour helpers for the minimap: reading CSS colours, packing pixels. */

export type Rgba = [number, number, number, number];

/** One RGBA pixel as the 32-bit word an ImageData buffer holds. */
export const packPixel = (() => {
  const bytes = new Uint8ClampedArray(4);
  const word = new Uint32Array(bytes.buffer);
  return (r: number, g: number, b: number, a: number) => {
    bytes[0] = r;
    bytes[1] = g;
    bytes[2] = b;
    bytes[3] = a;
    return word[0];
  };
})();
/** Alpha of a packed pixel, wherever the platform keeps that byte. */
export const alphaShift = packPixel(0, 0, 0, 255) === 0xff000000 ? 24 : 0;

/** Reads any CSS colour (oklch, color-mix, …) as 8-bit RGBA. */
export const colorReader = () => {
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  return (color: string): Rgba => {
    if (!context) return [128, 128, 128, 255];
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = "#808080";
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a];
  };
};

export const css = ([r, g, b, a]: Rgba, alpha = 1) =>
  `rgb(${r} ${g} ${b} / ${((a / 255) * alpha).toFixed(3)})`;
