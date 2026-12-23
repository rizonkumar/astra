/** A short pause inside a step; its own file so tests needn't sit it out. */
export const wait = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));
