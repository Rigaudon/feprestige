// Server-only: mints and verifies the calculator link token (format in link.ts).
//
// The HMAC key is derived from DISCORD_SYNC_SECRET (the site's single shared
// server secret) with a fixed label, so there's no extra secret to set or hand
// off. Rotating DISCORD_SYNC_SECRET (or LINK_TTL_DAYS passing) invalidates
// outstanding links; the applicant can then just re-apply.

import { LINK_TTL_DAYS } from "./config";
import { b64urlDecode, b64urlEncode, type LinkPayload, readLinkPayload } from "./link";

const LABEL = "feprestige:application-link:v1";
const enc = new TextEncoder();

async function key(): Promise<CryptoKey> {
  const secret = process.env.DISCORD_SYNC_SECRET;
  if (!secret) throw new Error("DISCORD_SYNC_SECRET is not set");
  const base = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const derived = await crypto.subtle.sign("HMAC", base, enc.encode(LABEL));
  return crypto.subtle.importKey(
    "raw",
    derived,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

export async function signLink(
  p: Omit<LinkPayload, "e">,
  now = Date.now(),
): Promise<string> {
  const payload: LinkPayload = {
    ...p,
    e: Math.floor(now / 1000) + LINK_TTL_DAYS * 86400,
  };
  const body = b64urlEncode(enc.encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign("HMAC", await key(), enc.encode(body));
  return `${body}.${b64urlEncode(new Uint8Array(sig))}`;
}

export type VerifyResult =
  | { ok: true; payload: LinkPayload }
  | { ok: false; reason: "invalid" | "expired" };

export async function verifyLink(
  token: string,
  now = Date.now(),
): Promise<VerifyResult> {
  const [body, sig, extra] = token.split(".");
  if (!body || !sig || extra !== undefined) return { ok: false, reason: "invalid" };
  let valid = false;
  try {
    valid = await crypto.subtle.verify(
      "HMAC",
      await key(),
      b64urlDecode(sig),
      enc.encode(body),
    );
  } catch {
    valid = false;
  }
  const payload = valid ? readLinkPayload(token) : null;
  if (!payload) return { ok: false, reason: "invalid" };
  if (payload.e * 1000 < now) return { ok: false, reason: "expired" };
  return { ok: true, payload };
}
