/** Unguessable tokens for links. */

/** 18 random bytes → 24 base64url characters (144 bits). */
const TOKEN_BYTES = 18;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{24}$/;

const BASE64URL =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

export const isToken = (token: string) => TOKEN_PATTERN.test(token);

export const generateToken = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(TOKEN_BYTES));
  let token = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const chunk = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    token +=
      BASE64URL[(chunk >> 18) & 63] +
      BASE64URL[(chunk >> 12) & 63] +
      BASE64URL[(chunk >> 6) & 63] +
      BASE64URL[chunk & 63];
  }
  return token;
};
