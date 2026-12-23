import { describe, expect, it } from "vitest";

import { createRedactor, secretsInFile } from "./redact";

/** Made up, and put together here so secret scanners don't take it for real. */
const FAKE = ["hun", "ter2"].join("");

const NOTHING = { variables: [], values: [] };
const plain = createRedactor(NOTHING);

const knowing = (variables: Record<string, string>, values: string[] = []) =>
  createRedactor({
    variables: Object.entries(variables).map(([name, value]) => ({
      name,
      value,
    })),
    values,
  });

describe("known values", () => {
  it("takes a variable's value out in every form it can have", () => {
    const value = 'p@ss/w"rd+zz9';
    const redact = knowing({ THING: value });
    for (const form of [
      value,
      JSON.stringify({ x: value }),
      encodeURIComponent(value),
      btoa(value),
    ]) {
      const text = redact(`before ${form} after`);
      expect(text).toContain("[redacted]");
      expect(text).toMatch(/^before .* after$/);
      expect(text).not.toContain("rd+zz9");
      expect(text).not.toContain(encodeURIComponent(value));
      expect(text).not.toContain(btoa(value).replace(/=+$/, ""));
    }
  });

  it("finds a value inside encoded text, and in other encodings", () => {
    const value = "s3cr3t-Value/x+y";
    const redact = knowing({ THING: value });
    for (const around of ["", "u", "us", "user:"]) {
      for (const end of ["", "\n", "\n\n"]) {
        const whole = Buffer.from(around + value + end);
        for (const encoding of ["base64", "base64url"] as const) {
          const text = redact(whole.toString(encoding));
          expect(text).toContain("[redacted]");
          expect(text.replace("[redacted]", "").length).toBeLessThan(12);
        }
      }
    }
    for (const form of [
      Buffer.from(value).toString("hex"),
      Buffer.from(value).toString("hex").toUpperCase(),
      encodeURIComponent(value).replace("%2F", "%2f").replace("%2B", "%2b"),
      value.replace("/", "\\/"),
    ]) {
      expect(redact(`a ${form} b`)).toBe("a [redacted] b");
    }
    expect(knowing({ T: "a&b<c>d1" })("a&amp;b&lt;c&gt;d1")).toBe("[redacted]");
  });

  it("finds a value that code puts together", () => {
    const redact = knowing({ THING: "s3cr3t-Value/x+y" });
    expect(redact('f("s3cr3t-" + "Value/x+y", 1)')).toBe('f("[redacted]", 1)');
    expect(redact("f('s3cr' +\n  'et' + '3t-Va' )")).toContain("s3cr");
    expect(redact("'s3c' +\n  'r3t-V' + 'alue/x+y'")).toBe("'[redacted]'");
    expect(redact("curl s3cr3t-\\\n  Value/x+y ok")).toBe("curl [redacted] ok");
    expect(redact('["one" + "two"]')).toBe('["one" + "two"]');
  });

  it("stays fast with many values and a long text", () => {
    const redact = knowing(
      Object.fromEntries(
        Array.from({ length: 1000 }, (_, i) => [`V${i}`, `value-${i}-of-many`]),
      ),
    );
    const started = performance.now();
    redact("const value = 'some text of a file';\n".repeat(30_000));
    for (let i = 0; i < 5000; i += 1) redact("Edited src/value-list.ts");
    // Under a second alone, minutes if it checked each value on its own. The
    // room is for a busy machine.
    expect(performance.now() - started).toBeLessThan(20_000);
  }, 30_000);

  it("takes out each line of a value with several", () => {
    const redact = knowing({ PEM: "line-one-of-it\nline-two-of-it" });
    expect(redact("+ line-two-of-it")).toBe("+ [redacted]");
  });

  it("leaves no part of a value that contains another one", () => {
    const redact = knowing({ A: "abcdef", B: "abcdefghijkl" });
    expect(redact("x abcdefghijkl y")).toBe("x [redacted] y");
  });

  it("finds a value that was cut off at the end", () => {
    const redact = knowing({ A: "Zx81-long-value-here" });
    expect(redact("Ran curl Zx81-lo…")).toBe("Ran curl [redacted]…");
    expect(redact("it is Zx81-long-va")).toBe("it is [redacted]");
  });

  it("only takes out short values where their name is, and common words never", () => {
    const redact = knowing({
      PIN: "123",
      PORT: "3000",
      NODE_ENV: "production",
      CODE: "ab12",
    });
    expect(redact("PIN=123 and 123 tests")).toBe(
      "PIN=[redacted] and 123 tests",
    );
    expect(redact("PORT: 3000, http://localhost:3000")).toBe(
      "PORT: [redacted], http://localhost:3000",
    );
    expect(redact("a production build")).toBe("a production build");
    expect(redact("say ab12, not cab123")).toBe("say [redacted], not cab123");
  });

  it("takes out header values without their scheme, people and ids", () => {
    const redact = createRedactor({
      variables: [],
      values: ["Bearer qwertyuiop"],
      names: ["Ana Souza", "Will"],
      ids: ["j57aaaaaaaaaaaaaaaaaaaaaaaaaaaaa"],
    });
    expect(redact("qwertyuiop")).toBe("[redacted]");
    expect(redact("ask ana souza, it will do")).toBe("ask [name], it will do");
    expect(redact("in j57aaaaaaaaaaaaaaaaaaaaaaaaaaaaa")).toBe("in [redacted]");
  });
});

describe("shapes of credentials", () => {
  // Put together here, so that secret scanners don't take them for real ones.
  const key = (...parts: string[]) => parts.join("");
  it.each([
    key("sk-", "proj-abcdefghijklmnop1234"),
    key("sk-", "ant-api03-abcdefghijklmnop"),
    key("AIza", "SyA1234567890abcdefghijklmnopq"),
    key("gsk_", "abcdefghijklmnop1234567890"),
    key("xai-", "abcdefghijklmnop1234567890"),
    key("ghp_", "abcdefghijklmnopqrstuvwxyz0123"),
    key("github_pat_", "11ABCDEFG0abcdefghij"),
    key("npm_", "abcdefghijklmnopqrstuvwxyz0123456789"),
    key("sk_", "live_abcdefghijklmnop"),
    key("whsec_", "abcdefghijklmnop"),
    key("xoxb-", "1234567890-abcdefghij"),
    key("AKIA", "ABCDEFGHIJKLMNOP"),
    key("sbp_", "abcdefghijklmnop1234567890"),
    key("eyJhbGciOiJIUzI1NiJ9", ".eyJzdWIiOiIxMjM0In0", ".abc-def_123"),
    key("https://hooks.slack.com/", "services/T000/B000/XXXX"),
    key(
      "-----BEGIN RSA PRIVATE KEY-----\nMIIE",
      "abc\n-----END RSA PRIVATE KEY-----",
    ),
    key("-----BEGIN PRIVATE KEY-----\nMIIE", "abc and cut off"),
  ])("takes out %s", (secret) => {
    expect(plain(`see ${secret}`)).toBe("see [redacted]");
  });

  it("takes out addresses of databases and passwords in URLs", () => {
    expect(
      plain(`DB at postgresql://me:${FAKE}/x@db.host.co:5432/app?x=1`),
    ).toBe("DB at postgresql://[redacted]");
    expect(plain(`redis://:${FAKE}@cache:6379`)).toBe("redis://[redacted]");
    expect(plain(`https://user:${FAKE}@host.dev/x`)).toBe(
      "https://[redacted]@host.dev/x",
    );
  });

  it("takes out headers, cookies, email addresses and Flint's own links", () => {
    expect(plain('curl -H "Authorization: Bearer abc123xyz"')).toBe(
      'curl -H "Authorization: [redacted]"',
    );
    expect(plain("Cookie: session=abc; b=c")).toBe("Cookie: [redacted]");
    expect(plain("ana@acme.io wrote to me@example.com")).toBe(
      "[email] wrote to me@example.com",
    );
    expect(plain("https://flint.dev/join/abcdefghijklmnopqrstuvwx")).toBe(
      "https://flint.dev/join/[redacted]",
    );
    expect(plain("https://x.convex.cloud/api/storage/0a1b2c3d-1111-2222")).toBe(
      "[redacted]",
    );
  });
});

describe("what is assigned to a secret's name", () => {
  it.each([
    ["DB_PASSWORD=swordfish", "DB_PASSWORD=[redacted]"],
    ["my password: swordfish", "my password: [redacted]"],
    ["the password is hunter2", "the password is [redacted]"],
    ["--token=swordfish --x", "--token=[redacted] --x"],
    ["?api_key=abc&x=1", "?api_key=[redacted]&x=1"],
    ['{"api_key":"abc-1","ok":1}', '{"api_key":"[redacted]","ok":1}'],
    ["const apiKey = 'swordfish';", "const apiKey = '[redacted]';"],
    ['headers.set("x-token", "abc1")', 'headers.set("x-token", "[redacted]")'],
    ["INSERT … (secret := 'very secret')", "INSERT … (secret := '[redacted]')"],
  ])("%s", (text, expected) => {
    expect(plain(text)).toBe(expected);
  });

  it.each([
    [`login --password ${FAKE}`, "login --password [redacted]"],
    [`vercel --token ${FAKE} --yes`, "vercel --token [redacted] --yes"],
    [`mysql -u root -p${FAKE} app`, "mysql -u root -p[redacted] app"],
    [`sshpass -p ${FAKE} ssh me`, "sshpass -p [redacted] ssh me"],
    [`redis-cli -a ${FAKE} ping`, "redis-cli -a [redacted] ping"],
    [
      `curl -u admin:${FAKE} https://x.io`,
      "curl -u admin:[redacted] https://x.io",
    ],
    ["docker run -u 1000:1000 app", "docker run -u 1000:1000 app"],
    ["DB_PASS=swordfish", "DB_PASS=[redacted]"],
    ["{ user: 'a', pass: 'swordfish' }", "{ user: 'a', pass: '[redacted]' }"],
    ["STRIPE_KEY=abc123def456", "STRIPE_KEY=[redacted]"],
    ["ENV STRIPE_KEY abc123def456", "ENV STRIPE_KEY [redacted]"],
    ["log in with password hunter2", "log in with password [redacted]"],
    ["at /Users/jane/work/a.ts:3", "at /Users/[name]/work/a.ts:3"],
    ["C:\\Users\\jane\\x", "C:\\Users\\[name]\\x"],
    ["src/pages/Users/List.tsx", "src/pages/Users/List.tsx"],
    ["compass: north, bypass: yes", "compass: north, bypass: yes"],
    [
      "a password field and a token bucket",
      "a password field and a token bucket",
    ],
  ])("%s, in commands and settings", (text, expected) => {
    expect(plain(text)).toBe(expected);
  });

  it("leaves code that only names one", () => {
    for (const code of [
      "const token = await getToken();",
      "const { password } = form;",
      "type Login = { password: string; token?: string };",
      "apiKey: process.env.API_KEY,",
      "Authorization: `Token ${value}`".replace("Authorization", "x-auth"),
      'const FIELDS = ["password", "email"];',
      "const token = `${token}`;",
      "login({ password: value, token: other });",
      "maxTokens: 4096",
      '<input type="password" name="password" />',
    ]) {
      expect(plain(code, { code: true })).toBe(code);
    }
  });

  it("leaves ordinary text alone", () => {
    const text =
      "Basic understanding of tokens: use src/a.ts and react@18.2.0, logo@2x.png.";
    expect(plain(text)).toBe(text);
  });
});

describe("secretsInFile", () => {
  it("reads the variables of env files and the values of others", () => {
    expect(secretsInFile(".env.local", "A=one\n# B='two'").variables).toEqual(
      expect.arrayContaining([
        { name: "A", value: "one" },
        { name: "B", value: "two" },
      ]),
    );
    expect(
      secretsInFile(".npmrc", "//registry.npmjs.org/:_authToken=abcdefgh123")
        .values,
    ).toContain("abcdefgh123");
    expect(
      secretsInFile("credentials.json", '{"client_secret": "abcdefgh123"}')
        .values,
    ).toContain("abcdefgh123");
    expect(
      secretsInFile("id_ed25519", "b3BlbnNzaC1rZXktdjEAAAAABG5vbmU").values,
    ).toContain("b3BlbnNzaC1rZXktdjEAAAAABG5vbmU");
  });
});

it("stays fast on long lines", () => {
  const line = "a".repeat(300_000);
  const started = performance.now();
  plain(line);
  plain("token".repeat(40_000));
  plain('"'.repeat(100_000));
  for (const part of ["mysql ", "--token ", "A_KEY ", "/Users/", "-u a:"]) {
    plain(part.repeat(20_000));
  }
  expect(performance.now() - started).toBeLessThan(3000);
});
