// Scores are a fold over the state using the *current* config, so fixing an
// item's points or the multiplier re-scores everything:
//
//   team points = Σ approved drops (× bounty.multiplier if the drop's entry was
//                 in the bounty slot active when it was submitted) + Σ adjustments
//
// Pure — no I/O. The bounty schedule is passed in (bounty.ts derives it).

import { type BountySlot, bountyAt, bountyKeys } from "./bounty";
import type { Competition, CompetitionState, Item, Submission } from "./types";

export const DEFAULT_BOUNTY_MULTIPLIER = 1.5;

export const bountyMultiplier = (c: Competition) => c.bounty?.multiplier ?? DEFAULT_BOUNTY_MULTIPLIER;

export function itemOf(c: Competition, bossKey: string, itemKey: string): Item | undefined {
  return c.bosses.find((b) => b.key === bossKey)?.items.find((i) => i.key === itemKey);
}

/** Whether this drop list entry is a target of `bounty` (raid variants count: they're the same entry). */
export function isBountyTarget(c: Competition, bounty: BountySlot | undefined, bossKey: string) {
  if (!bounty || !c.bounty) return false;
  return bountyKeys(bounty).includes(bossKey);
}

/**
 * A submission's points: base, or base × multiplier (rounded) if it was a
 * target of the bounty slot active when it was submitted.
 */
export function scoreOf(c: Competition, schedule: BountySlot[], s: Submission) {
  const base = itemOf(c, s.boss, s.item)?.points ?? 0;
  const bounty = isBountyTarget(c, bountyAt(c, schedule, s.at), s.boss);
  return { base, bounty, points: bounty ? Math.round(base * bountyMultiplier(c)) : base };
}

export interface TeamScore {
  key: string;
  name: string;
  /** Drop points (incl. bounty bonus) + adjustments. */
  points: number;
  drops: number;
  /** Extra points from bounty multipliers (already included in `points`). */
  bonus: number;
  /** Net manual adjustments (already included in `points`). */
  adjusted: number;
  /** Members by points, highest first. */
  members: { userId: string; userName: string; points: number }[];
}

export function scoreboard(c: Competition, state: CompetitionState, schedule: BountySlot[]) {
  const teams = new Map<string, TeamScore>(
    c.teams.map((t) => [
      t.key,
      { key: t.key, name: t.name, points: 0, drops: 0, bonus: 0, adjusted: 0, members: [] },
    ]),
  );
  let pending = 0;
  for (const s of Object.values(state.submissions)) {
    if (s.status === "pending") pending++;
    if (s.status !== "approved") continue;
    const team = teams.get(s.team);
    if (!team) continue; // team removed from config
    const { base, points } = scoreOf(c, schedule, s);
    team.points += points;
    team.bonus += points - base;
    team.drops++;
    let m = team.members.find((x) => x.userId === s.userId);
    if (!m) team.members.push((m = { userId: s.userId, userName: s.userName, points: 0 }));
    m.userName = s.userName;
    m.points += points;
  }
  for (const a of Object.values(state.adjustments ?? {})) {
    if (a.removedAt) continue;
    const team = teams.get(a.team);
    if (!team) continue;
    team.points += a.points;
    team.adjusted += a.points;
  }
  const ranked = [...teams.values()].sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
  for (const t of ranked) t.members.sort((a, b) => b.points - a.points);
  return { teams: ranked, pending };
}
