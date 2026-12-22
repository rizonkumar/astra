/** Bytes read per batch: well under Convex's 16 MiB per function. */
const MAX_BATCH_BYTES = 4 * 1024 * 1024;

const encoder = new TextEncoder();
/** Roughly what reading `doc` counts for. */
export const sizeOf = (doc: unknown) =>
  encoder.encode(JSON.stringify(doc)).byteLength;

/**
 * The first rows of a query, at most `count` and about `maxBytes` of them, so
 * rows that hold whole files can't exceed a function's read limit. `done`
 * once there are no more after these.
 */
export const takeBatch = async <T>(
  rows: AsyncIterable<T>,
  count: number,
  maxBytes = MAX_BATCH_BYTES,
) => {
  const batch: T[] = [];
  let bytes = 0;
  for await (const row of rows) {
    batch.push(row);
    bytes += sizeOf(row);
    if (batch.length >= count || bytes >= maxBytes) {
      return { batch, done: false };
    }
  }
  return { batch, done: true };
};
