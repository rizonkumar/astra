const CODE = /\.(?:[cm]?[jt]s|[jt]sx)$/i;
const CONFIG = /(?:^|\/)(?:package|[tj]sconfig(?:\.[\w-]+)?)\.json$/i;

/** Files the TypeScript service can check. */
export const isCodeFile = (path: string) => CODE.test(path);

/** Files the service needs to know about: code, JSON imports and configuration. */
export const isServiceFile = (path: string) =>
  isCodeFile(path) || /\.json$/i.test(path);

/** A change to one of these can change how every file is checked. */
export const isConfigFile = (path: string) => CONFIG.test(path);

/** Generated or vendored folders that would only slow the service down. */
export const isIgnoredPath = (path: string) =>
  /(?:^|\/)(?:node_modules|dist|build|out|coverage|\.next|\.git)\//.test(path);
