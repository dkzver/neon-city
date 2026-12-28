const enc = new TextEncoder();
const dec = new TextDecoder();
function b64(bytes: Uint8Array) {
  let s = ""; for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function unb64(s: string) {
  const raw = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - s.length % 4) % 4));
  return Uint8Array.from(raw, c => c.charCodeAt(0));
}
async function hmac(secret: string, usages: KeyUsage[]) {
  return crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, usages);
}
export async function issueSession(userId: string, secret: string) {
  const payload = b64(enc.encode(JSON.stringify({ sub: userId, exp: Math.floor(Date.now() / 1000) + 86400 })));
  const sig = await crypto.subtle.sign("HMAC", await hmac(secret, ["sign"]), enc.encode(payload));
  return payload + "." + b64(new Uint8Array(sig));
}
export async function verifySession(token: string, secret: string): Promise<string | null> {
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return null;
  if (!await crypto.subtle.verify("HMAC", await hmac(secret, ["verify"]), unb64(signature), enc.encode(payload))) return null;
  try {
    const data = JSON.parse(dec.decode(unb64(payload)));
    return typeof data.sub === "string" && data.exp >= Math.floor(Date.now() / 1000) ? data.sub : null;
  } catch { return null; }
}