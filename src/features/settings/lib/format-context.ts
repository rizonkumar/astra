const MILLION = 1_000_000;

/**
 * "1M", "400K", "128K" from a context-window size. Sizes that are a whole
 * number of 1024s (131072) read as 128K; everything else as thousands.
 */
export const formatContextTokens = (tokens: number) => {
  const thousands = tokens % 1024 === 0 ? tokens / 1024 : tokens / 1000;
  return thousands * 1000 >= MILLION
    ? `${Math.round(thousands / 1000)}M`
    : `${Math.round(thousands)}K`;
};
