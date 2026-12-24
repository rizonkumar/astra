/**
 * Asks for a group action until nothing is left: the server does as much at a
 * time as fits in one transaction. `failed` holds the error that stopped it.
 */
export const runInParts = async <T extends string>(
  ids: T[],
  run: (ids: T[]) => Promise<{ rest: T[] }>,
) => {
  try {
    for (let rest = ids; rest.length > 0;) rest = (await run(rest)).rest;
    return null;
  } catch (error) {
    return { error };
  }
};
