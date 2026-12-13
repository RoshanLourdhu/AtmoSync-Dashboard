/**
 * Snowflake SQL API v2 RS256 JWT signer using Web Crypto API.
 *
 * Uses unencrypted PKCS#8 DER/PEM stored in Cloudflare's encrypted Secrets Vault
 * because PBKDF2 decryption (e.g. 600k iterations ~160 ms) exceeds Cloudflare
 * Workers Free's 10 ms CPU limit per invocation.
 */

const textEncoder = new TextEncoder();

let cachedJwt = null;
let cachedJwtExp = 0;

function base64UrlEncode(bytes) {
  let binary = "";
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) {
    binary += String.fromCharCode(arr[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlEncodeJson(obj) {
  return base64UrlEncode(textEncoder.encode(JSON.stringify(obj)));
}

export function normalizeAccountLocator(account) {
  const raw = String(account || "").trim();
  if (!raw) {
    throw new Error("SNOWFLAKE_ACCOUNT is required.");
  }
  // Snowflake JWT iss/sub use uppercase account locator without region/cloud suffix
  return raw.split(".")[0].toUpperCase();
}

export function pemToPkcs8Der(pemOrBase64) {
  const raw = String(pemOrBase64 || "")
    .trim()
    .replace(/^["']|["']$/g, "")
    .replace(/\\r\\n/g, "\n")
    .replace(/\r\n/g, "\n")
    .replace(/\\n/g, "\n");

  if (!raw) {
    throw new Error("SNOWFLAKE_PRIVATE_KEY is missing.");
  }
  if (raw.includes("BEGIN ENCRYPTED PRIVATE KEY")) {
    throw new Error(
      "Encrypted PKCS#8 PEM is not supported within Cloudflare Workers Free 10 ms CPU limit; store an unencrypted PKCS#8 key in Cloudflare Secrets."
    );
  }

  const b64 = raw
    .replace(/-----BEGIN PRIVATE KEY-----/g, "")
    .replace(/-----END PRIVATE KEY-----/g, "")
    .replace(/\s+/g, "");

  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function mintSnowflakeJwt(env, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (cachedJwt && cachedJwtExp - nowSeconds > 300) {
    return cachedJwt;
  }

  const locator = normalizeAccountLocator(env.SNOWFLAKE_ACCOUNT);
  const user = String(env.SNOWFLAKE_USER || "").trim().toUpperCase();
  const fp = String(env.SNOWFLAKE_PUBLIC_KEY_FP || "").trim();

  if (!user) {
    throw new Error("SNOWFLAKE_USER is required.");
  }
  if (!fp || !fp.startsWith("SHA256:")) {
    throw new Error("SNOWFLAKE_PUBLIC_KEY_FP must start with 'SHA256:'.");
  }

  const pkcs8Der = pemToPkcs8Der(env.SNOWFLAKE_PRIVATE_KEY);
  const cryptoKey = await crypto.subtle.importKey(
    "pkcs8",
    pkcs8Der.buffer,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );

  const qualifiedUser = `${locator}.${user}`;
  const exp = nowSeconds + 3540; // 59 minutes (Snowflake max 60 min)

  const headerB64 = base64UrlEncodeJson({ alg: "RS256", typ: "JWT" });
  const payloadB64 = base64UrlEncodeJson({
    iss: `${qualifiedUser}.${fp}`,
    sub: qualifiedUser,
    iat: nowSeconds,
    exp,
  });

  const signingInput = `${headerB64}.${payloadB64}`;
  const sigBuffer = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    cryptoKey,
    textEncoder.encode(signingInput)
  );

  const jwt = `${signingInput}.${base64UrlEncode(sigBuffer)}`;
  cachedJwt = jwt;
  cachedJwtExp = exp;
  return jwt;
}

export function resetJwtCacheForTests() {
  cachedJwt = null;
  cachedJwtExp = 0;
}
