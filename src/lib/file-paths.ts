/** The part of a file or folder record that a path is built from. */
export interface PathNode<Id extends string> {
  _id: Id;
  name: string;
  parentId?: Id | null;
}

/**
 * Slash-separated path of `node` from the project root by walking its
 * parents, or null when the chain is broken: a parent that isn't in `byId`
 * (an orphan) or a cycle.
 */
export const resolvePath = <Id extends string>(
  node: PathNode<Id>,
  byId: ReadonlyMap<Id, PathNode<Id>>,
): string | null => {
  const names = [node.name];
  const seen = new Set<Id>([node._id]);
  let parentId = node.parentId;
  while (parentId) {
    if (seen.has(parentId)) return null;
    const parent = byId.get(parentId);
    if (!parent) return null;
    seen.add(parentId);
    names.push(parent.name);
    parentId = parent.parentId;
  }
  return names.reverse().join("/");
};

/** Path of every node in a flat list; orphans and cycles are left out. */
export const buildPaths = <Id extends string>(
  nodes: readonly PathNode<Id>[],
): Map<Id, string> => {
  const byId = new Map(nodes.map((node) => [node._id, node]));
  const paths = new Map<Id, string>();
  for (const node of nodes) {
    const path = resolvePath(node, byId);
    if (path !== null) paths.set(node._id, path);
  }
  return paths;
};
