const enc = new TextEncoder();
const dec = new TextDecoder();

function b64(bytes: Uint8Array) {
  let value = "";
  for (const byte of bytes) value += String.fromCharCode(byte);
  return btoa(value).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/g, "");
}

function unb64(value: string) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
  return Uint8Array.from(raw, char => char.charCodeAt(0));
}

async function hmac(secret: string, usages: KeyUsage[]) {
  return crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, usages);
}

export async function issueSession(userId: string, secret: string, ttlSeconds = 86400) {
  const payload = b64(enc.encode(JSON.stringify({
    sub: userId,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds
  })));
  const signature = await crypto.subtle.sign("HMAC", await hmac(secret, ["sign"]), enc.encode(payload));
  return payload + "." + b64(new Uint8Array(signature));
}

export async function verifySession(token: string, secret: string): Promise<string | null> {
  try {
    const parts = token.split(".");
    if (parts.length !== 2 || !parts[0] || !parts[1]) return null;

    const [payload, signature] = parts;
    const valid = await crypto.subtle.verify(
      "HMAC",
      await hmac(secret, ["verify"]),
      unb64(signature),
      enc.encode(payload)
    );
    if (!valid) return null;

    const data = JSON.parse(dec.decode(unb64(payload)));
    const now = Math.floor(Date.now() / 1000);
    return typeof data.sub === "string" && data.sub.length > 0 &&
      Number.isSafeInteger(data.exp) && data.exp >= now
      ? data.sub
      : null;
  } catch {
    return null;
  }
}
