const MB = 1024 * 1024;

/** "0 MB", "0.4 MB", "34 MB", "1.5 GB". */
export const formatSize = (bytes: number) => {
  if (bytes >= 1024 * MB) {
    return `${Number((bytes / (1024 * MB)).toFixed(1))} GB`;
  }
  const mb = bytes / MB;
  if (mb >= 10 || mb === 0) return `${Math.round(mb)} MB`;
  return `${Math.max(0.1, Number(mb.toFixed(1)))} MB`;
};
