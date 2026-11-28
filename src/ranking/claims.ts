// Compact URL encoding of ticked (claimed) items for shareable calculator links.
//
// Each key maps to a fixed 4-char base36 code derived from a hash of the key
// itself, so codes are stable when achievements are added, removed or
// reordered in config.json (unlike a bitmap over config order). `?c=` is the
// codes concatenated: even every item ticked stays well under Discord's
// 512-char link-button limit, which plain keys (`?claimed=a,b,...`) blew past.
// A collision between two keys fails at module load (i.e. the build); rename
// one of the keys if that ever happens.

import { rankingConfig as config } from "./config";

const WIDTH = 4;
const SPACE = 36 ** WIDTH;

/** FNV-1a 32-bit. */
function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

const codeOf = (key: string) =>
  (fnv1a(key) % SPACE).toString(36).padStart(WIDTH, "0");

export const CLAIMABLE_KEYS: ReadonlySet<string> = new Set([
  ...config.achievements.map((a) => a.key),
  ...(config.requirements ?? []).map((r) => r.key),
]);

const KEY_BY_CODE = new Map<string, string>();
for (const key of CLAIMABLE_KEYS) {
  const code = codeOf(key);
  const clash = KEY_BY_CODE.get(code);
  if (clash) {
    throw new Error(
      `ranking config: keys "${clash}" and "${key}" share link code "${code}" — rename one`,
    );
  }
  KEY_BY_CODE.set(code, key);
}

export function encodeClaims(keys: Iterable<string>): string {
  return [...keys]
    .filter((k) => CLAIMABLE_KEYS.has(k))
    .map(codeOf)
    .sort()
    .join("");
}

/** Reads `?c=` (codes) and the older `?claimed=key,key` form. Unknown entries are dropped. */
export function decodeClaims(params: {
  get(name: string): string | null;
}): Set<string> {
  const out = new Set<string>();
  const codes = params.get("c") ?? "";
  for (let i = 0; i + WIDTH <= codes.length; i += WIDTH) {
    const key = KEY_BY_CODE.get(codes.slice(i, i + WIDTH));
    if (key) out.add(key);
  }
  for (const key of (params.get("claimed") ?? "").split(",")) {
    if (CLAIMABLE_KEYS.has(key)) out.add(key);
  }
  return out;
}
