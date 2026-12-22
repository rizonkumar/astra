import { describe, expect, it } from "vitest";

import { isInNeverDeployedDir, isSecretFile } from "@/lib/secret-paths";

describe("isSecretFile", () => {
  it.each([
    ".env",
    ".env.local",
    ".env.production",
    "app/.env",
    ".npmrc",
    "keys/server.pem",
    "id_rsa",
    "cert.PFX",
    "vault.kdbx",
    "client.ovpn",
    "putty.ppk",
    ".netrc",
  ])("flags %s", (path) => expect(isSecretFile(path)).toBe(true));

  it.each([
    ".env.example",
    ".env.sample",
    ".env.template",
    "src/environment.ts",
    "index.html",
    "keyboard.ts",
    "public/monkey.png",
  ])("allows %s", (path) => expect(isSecretFile(path)).toBe(false));
});

describe("isInNeverDeployedDir", () => {
  it("flags host state and dependencies at any depth", () => {
    expect(isInNeverDeployedDir(".netlify/state.json")).toBe(true);
    expect(isInNeverDeployedDir("a/node_modules/x.js")).toBe(true);
    expect(isInNeverDeployedDir("img/.DS_Store")).toBe(true);
  });
  it("flags credential folders, whatever their case", () => {
    for (const dir of [
      ".ssh",
      ".aws",
      ".kube",
      ".gnupg",
      ".SSH",
      "Node_Modules",
    ]) {
      expect(isInNeverDeployedDir(`${dir}/config`)).toBe(true);
    }
  });
  it("lets build-looking folders through", () => {
    expect(isInNeverDeployedDir("assets/build/app.js")).toBe(false);
    expect(isInNeverDeployedDir("dist/index.html")).toBe(false);
  });
});
