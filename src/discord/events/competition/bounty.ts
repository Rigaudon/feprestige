// A competition's rotating bounty, as a deterministic SCHEDULE rather than
// stored rolls: the competition window is cut into fixed slots of
// `bounty.everyMinutes` from `start`, and slot n's raid + bosses — entries of
// the competition's own drop list (one `kind: "raid"` entry + N others) — come
// from one seeded PRNG stream walked from slot 0. A drop scores the bonus when
// its entry is in the slot. So:
//   - any moment's bounty can be recomputed from config alone (no state, no
//     Discord reads) — scoring, the board and the admin `bounties` listing all
//     call the same function, so they can't disagree;
//   - no back-to-backs by construction: each slot's draw excludes the previous
//     slot's raid and bosses (if the pool is too small to avoid them all, it
//     tops up from them rather than stalling);
//   - the seed is keyed with the server secret (HMAC), because the repo is
//     public — anyone with the code but not the secret can't predict bounties.
//
// Consequence: the schedule is a function of the config. Adding/removing
// drop-list entries or changing their keys/kind, or the bounty's `bosses`,
// `everyMinutes`, `seed`, or `start` mid-event reshuffles every slot, past ones
// included (and so re-scores). Freeze those once a competition launches.
// (Renaming entries or changing items/points is safe.)
//
// The one safe mid-event change is appending a `phases` entry whose `from`
// is still in the future: slots are drawn in order from one stream, so slots
// before `from` consume exactly the same draws and come out identical. Only
// `from` onwards differ.

import type { Boss, Competition } from "./types";

export const DEFAULT_BOUNTY_BOSSES = 3;

export interface BountySlot {
  /** Slot number, from 0 at the competition start. */
  n: number;
  /** Epoch ms: active from <= t < to. */
  from: number;
  to: number;
  raid?: BountyTarget;
  bosses: BountyTarget[];
}

/** A drop-list entry named by a bounty (`key` = the entry's key). */
export interface BountyTarget {
  key: string;
  name: string;
}

/** The raid and boss entries a bounty can name (sorted by key, so list order doesn't matter). */
export function bountyPools(c: Competition) {
  const target = (b: Boss): BountyTarget => ({ key: b.key, name: b.name });
  const byKey = (a: Boss, b: Boss) => a.key.localeCompare(b.key);
  return {
    raids: c.bosses.filter((b) => b.kind === "raid").sort(byKey).map(target),
    bosses: c.bosses.filter((b) => b.kind !== "raid").sort(byKey).map(target),
  };
}

// ── Seeded PRNG ──────────────────────────────────────────────────────────────

/** sfc32: small, fast, well-distributed; four 32-bit words of state. */
function sfc32(a: number, b: number, c: number, d: number) {
  return () => {
    a |= 0; b |= 0; c |= 0; d |= 0;
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
}

type Rng = () => number;

/** `n` distinct picks (partial Fisher–Yates on a copy). */
function sample<T>(rng: Rng, items: T[], n: number): T[] {
  const a = [...items];
  const k = Math.min(n, a.length);
  for (let i = 0; i < k; i++) {
    const j = i + Math.floor(rng() * (a.length - i));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, k);
}

/** `n` picks, preferring `fresh` items and topping up from `stale` ones. */
function samplePreferring<T>(rng: Rng, fresh: T[], stale: T[], n: number): T[] {
  const picks = sample(rng, fresh, n);
  return picks.length >= n ? picks : [...picks, ...sample(rng, stale, n - picks.length)];
}

/**
 * The 128-bit seed for a competition: HMAC-SHA256(secret, "bounty:v1:<id>:<seed>").
 * Needs DISCORD_SYNC_SECRET (a runtime worker secret — always present where
 * this runs). Pass `secret` explicitly in tests.
 */
export async function bountySeed(c: Competition, secret = process.env.DISCORD_SYNC_SECRET) {
  if (!secret) throw new Error("DISCORD_SYNC_SECRET is not set (needed for the bounty schedule)");
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  const mac = await crypto.subtle.sign("HMAC", key, enc.encode(`bounty:v1:${c.id}:${c.bounty?.seed ?? ""}`));
  const w = new Uint32Array(mac.slice(0, 16));
  return [w[0], w[1], w[2], w[3]] as const;
}

// ── Schedule ─────────────────────────────────────────────────────────────────

const slotMs = (c: Competition) => (c.bounty?.everyMinutes ?? 0) * 60_000;

/** Bosses per bounty for the slot starting at `from` (epoch ms): the latest phase at or before it, else `bosses`. */
export function bossesAt(c: Competition, from: number): number {
  let n = c.bounty?.bosses ?? DEFAULT_BOUNTY_BOSSES;
  for (const p of c.bounty?.phases ?? []) if (Date.parse(p.from) <= from) n = p.bosses;
  return n;
}

/** Number of slots in the competition (the last may be cut short by `end`). */
export function slotCount(c: Competition): number {
  if (!c.bounty) return 0;
  return Math.ceil((Date.parse(c.end) - Date.parse(c.start)) / slotMs(c));
}

/** The slot number containing `at`, or -1 outside the window. */
export function slotIndex(c: Competition, at: number): number {
  const start = Date.parse(c.start);
  if (!c.bounty || at < start || at >= Date.parse(c.end)) return -1;
  return Math.floor((at - start) / slotMs(c));
}

/**
 * Every slot of the competition, in order. Cheap: a 2-week event at 5-minute
 * slots is ~4,000 small draws. Deterministic for a given config + secret.
 */
export function bountySchedule(c: Competition, seed: readonly [number, number, number, number]): BountySlot[] {
  if (!c.bounty) return [];
  const rng = sfc32(...seed);
  // Warm up: sfc32's first outputs are correlated with the seed words.
  for (let i = 0; i < 12; i++) rng();

  const pools = bountyPools(c);
  const start = Date.parse(c.start);
  const end = Date.parse(c.end);
  const every = slotMs(c);
  const out: BountySlot[] = [];
  let prev: BountySlot | undefined;
  for (let n = 0, count = slotCount(c); n < count; n++) {
    const bossCount = bossesAt(c, start + n * every);
    const prevKeys = new Set([prev?.raid?.key, ...(prev?.bosses ?? []).map((b) => b.key)]);
    const fresh = (t: BountyTarget) => !prevKeys.has(t.key);
    const [raid] = samplePreferring(
      rng,
      pools.raids.filter(fresh),
      pools.raids.filter((t) => !fresh(t)),
      1,
    );
    const bosses = samplePreferring(
      rng,
      pools.bosses.filter(fresh),
      pools.bosses.filter((t) => !fresh(t)),
      bossCount,
    );
    const slot: BountySlot = {
      n,
      from: start + n * every,
      to: Math.min(start + (n + 1) * every, end),
      ...(raid ? { raid } : {}),
      bosses,
    };
    out.push(slot);
    prev = slot;
  }
  return out;
}

/** The schedule for a competition, keyed with the server secret. */
export async function scheduleFor(c: Competition): Promise<BountySlot[]> {
  return c.bounty ? bountySchedule(c, await bountySeed(c)) : [];
}

/** The slot active at `at`, if any. */
export function bountyAt(c: Competition, schedule: BountySlot[], at: number): BountySlot | undefined {
  const n = slotIndex(c, at);
  return n >= 0 ? schedule[n] : undefined;
}

/** The entry keys a slot names (its raid + bosses). */
export const bountyKeys = (b: Pick<BountySlot, "raid" | "bosses">) => [
  ...(b.raid ? [b.raid.key] : []),
  ...b.bosses.map((x) => x.key),
];

/** One-line description, e.g. "Chambers of Xeric, Zulrah, Vorkath, Nex". */
export const describeBounty = (b: Pick<BountySlot, "raid" | "bosses">) =>
  [b.raid?.name, ...b.bosses.map((x) => x.name)].filter(Boolean).join(", ");
