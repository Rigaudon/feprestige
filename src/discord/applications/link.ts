// The calculator link's token: `<base64url(JSON payload)>.<base64url(HMAC)>`.
// This file only *reads* the payload and is safe to import in the browser (the
// calculator uses it to pre-fill the RSN). Signing/verifying is server-only, in
// token.ts — the payload is readable by anyone holding the link, but only the
// server can mint or accept one.

export interface LinkPayload {
  /** Application channel id the result is posted to. */
  c: string;
  /** Applicant's Discord user id. */
  u: string;
  /** RSN from the application form (a pre-fill hint, not a binding). */
  r: string;
  /** Expiry, epoch seconds. */
  e: number;
  /** "rank" for a rank request; absent for an application. */
  k?: "rank";
}

export function b64urlEncode(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function b64urlDecode(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

/** Parses a token's payload WITHOUT checking its signature. Null if malformed. */
export function readLinkPayload(token: string): LinkPayload | null {
  try {
    const [body] = token.split(".");
    const p = JSON.parse(new TextDecoder().decode(b64urlDecode(body)));
    if (
      typeof p?.c === "string" &&
      typeof p.u === "string" &&
      typeof p.r === "string" &&
      typeof p.e === "number" &&
      (p.k === undefined || p.k === "rank")
    ) {
      return p as LinkPayload;
    }
  } catch {
    // fall through
  }
  return null;
}
