// What the public website shows of a competition: its /events/<slug> page
// (static, built at deploy) and GET /api/competition/live (polled by that page).
// Only competitions with `page` set get one.
//
// Split along the build/runtime line:
//   - competitionInfo() is config only (dates, rules, the drop list), so the
//     page can prerender it.
//   - liveBoard() needs the bounty schedule, which is keyed with the runtime
//     secret DISCORD_SYNC_SECRET (absent at build), plus the R2 state and the
//     Discord role names, so it only runs in the API route at request time.
//
// It never reveals a future bounty: liveBoard() returns only the slot active
// now (already public on the Discord board). Team totals only, no member names.

import { COMPETITIONS } from "../registry";
import { bountyAt, scheduleFor } from "./bounty";
import { withRoleNames } from "./common";
import { bossIconFile, itemIconFile, wikiImageUrl } from "./icons";
import { bountyMultiplier, groupBonus, pointsFor, scoreboard } from "./score";
import { readState } from "./state";
import type { Boss, Competition } from "./types";

/** Competitions with a public page (`page` set), soonest first. */
export const competitionsWithPages = () =>
  COMPETITIONS.filter((c) => c.page).sort((a, b) => Date.parse(a.start) - Date.parse(b.start));

export const competitionBySlug = (slug: string) => COMPETITIONS.find((c) => c.page?.slug === slug);

/** The sidebar's Events links. */
export const eventNav = () =>
  competitionsWithPages().map((c) => ({ title: c.page!.navTitle ?? c.title, href: `/events/${c.page!.slug}` }));

export interface PublicEntry {
  key: string;
  name: string;
  kind: "raid" | "boss";
  /** OSRS Wiki image URL (see icons.ts). */
  icon: string;
  /** `bountyPoints` = the item's value while its entry is in the bounty. */
  items: { key: string; name: string; icon: string; points: number; bountyPoints: number }[];
}

export interface CompetitionInfo {
  id: string;
  title: string;
  /** Epoch ms. */
  start: number;
  end: number;
  /** null when the competition has no rotating bounty. */
  bounty: { everyMinutes: number; multiplier: number } | null;
  /** Fraction (0.25 = +25%); 0 = no group bonus. */
  groupBonus: number;
  /** Raids first, then bosses A–Z (ignoring a leading "The"). */
  entries: PublicEntry[];
}

const sortName = (b: Boss) => b.name.replace(/^the\s+/i, "");

/** Config-only view of a competition (no secret, no I/O): safe to prerender. */
export function competitionInfo(c: Competition): CompetitionInfo {
  const byName = (a: Boss, b: Boss) => sortName(a).localeCompare(sortName(b));
  const raids = c.bosses.filter((b) => b.kind === "raid").sort(byName);
  const bosses = c.bosses.filter((b) => b.kind !== "raid").sort(byName);
  return {
    id: c.id,
    title: c.title,
    start: Date.parse(c.start),
    end: Date.parse(c.end),
    bounty: c.bounty ? { everyMinutes: c.bounty.everyMinutes, multiplier: bountyMultiplier(c) } : null,
    groupBonus: groupBonus(c),
    entries: [...raids, ...bosses].map((b) => ({
      key: b.key,
      name: b.name,
      kind: b.kind === "raid" ? "raid" : "boss",
      icon: wikiImageUrl(bossIconFile(b)),
      items: b.items.map((i) => ({
        key: i.key,
        name: i.name,
        icon: wikiImageUrl(itemIconFile(i)),
        points: i.points,
        bountyPoints: pointsFor(c, i.points, true, false),
      })),
    })),
  };
}

export interface LiveBoard {
  id: string;
  /** Epoch ms this was computed. */
  at: number;
  /** Highest first. Points include bonuses and manual adjustments. */
  teams: { key: string; name: string; points: number; drops: number }[];
  /** Submissions waiting for review (not counted yet). */
  pending: number;
  /** The bounty active now; null before the start, after the end, or with no bounty. */
  bounty: {
    from: number;
    to: number;
    raid?: { key: string; name: string };
    bosses: { key: string; name: string }[];
  } | null;
}

/** Scores + the current bounty. Runtime only (needs the secret, R2 and Discord). */
export async function liveBoard(c: Competition): Promise<LiveBoard> {
  const [named, state, schedule] = await Promise.all([withRoleNames(c), readState(c.id), scheduleFor(c)]);
  const now = Date.now();
  const { teams, pending } = scoreboard(named, state, schedule);
  const slot = bountyAt(c, schedule, now);
  return {
    id: c.id,
    at: now,
    teams: teams.map((t) => ({ key: t.key, name: t.name, points: t.points, drops: t.drops })),
    pending,
    bounty: slot
      ? { from: slot.from, to: slot.to, ...(slot.raid ? { raid: slot.raid } : {}), bosses: slot.bosses }
      : null,
  };
}
