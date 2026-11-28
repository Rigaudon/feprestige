// Verifies Discord's Ed25519 request signature on interaction webhooks.
// Discord sends X-Signature-Ed25519 (hex) over `timestamp + rawBody`, and
// periodically sends deliberately bad signatures to check we reject them — a
// failing check here makes Discord disable the endpoint. WebCrypto Ed25519 is
// native in Workers and Node 20+, so no library is needed.

import { DISCORD_PUBLIC_KEY } from "./config";

const hex = (s: string) =>
  Uint8Array.from(s.match(/.{1,2}/g) ?? [], (b) => parseInt(b, 16));

let keyPromise: Promise<CryptoKey> | null = null;

export async function verifyDiscordRequest(
  rawBody: string,
  signature: string | null,
  timestamp: string | null,
  publicKey = DISCORD_PUBLIC_KEY,
): Promise<boolean> {
  if (!signature || !timestamp || !/^[0-9a-f]{128}$/i.test(signature)) {
    return false;
  }
  try {
    const key =
      publicKey === DISCORD_PUBLIC_KEY
        ? (keyPromise ??= importKey(publicKey).catch((err) => {
            keyPromise = null; // don't cache a failed import
            throw err;
          }))
        : importKey(publicKey);
    return await crypto.subtle.verify(
      "Ed25519",
      await key,
      hex(signature),
      new TextEncoder().encode(timestamp + rawBody),
    );
  } catch {
    return false;
  }
}

function importKey(publicKey: string) {
  return crypto.subtle.importKey("raw", hex(publicKey), { name: "Ed25519" }, false, [
    "verify",
  ]);
}
