// Post-event recap: one Discord message of stats (final standings, top
// scorers, highlights, and how often each raid/boss was rolled as a bounty).
// Like the board, it's computed from config + state + the bounty schedule and
// never stored, so it always matches the board's scoring.
//
// Admin-triggered, not automatic: reviewing carries on after the end, so the
// organisers post it once the review queue is empty. POST
// /api/discord/competitions?event=<id>&action=recap previews it (nothing
// posted); add &post=1 to post it in the board channel. Re-posting edits the
// saved recap message instead of posting a second one.
//
// Before the end it only counts bounty slots that have started, so a preview
// can never reveal a future bounty.

import { discordFetch } from "../../client";
import { type BountySlot, bountyAt, bountyKeys, describeBounty, scheduleFor } from "./bounty";
import { GOLD, withRoleNames } from "./common";
import { bountyMultiplier, itemOf, pointsFor, scoreOf, scoreboard, type TeamScore } from "./score";
import { readState, updateState } from "./state";
import type { Competition, CompetitionState } from "./types";

export interface PlayerStat {
  userId: string;
  userName: string;
  /** Team of their latest approved drop. */
  team: string;
  points: number;
  drops: number;
  /** Extra points from the bounty alone (the group bonus is counted separately). */
  bountyBonus: number;
  bountyDrops: number;
  groupDrops: number;
}

export interface EntryStat {
  key: string;
  name: string;
  kind: "raid" | "boss";
  /** Bounties (started slots) that named this entry. */
  rolls: number;
  /** Approved drops from this entry, and how many of them were bounty drops. */
  drops: number;
  bountyDrops: number;
}

export interface RecapStats {
  /** Epoch ms computed at. */
  at: number;
  ended: boolean;
  totals: {
    /** Approved drops and their points (bonuses included, adjustments not). */
    drops: number;
    dropPoints: number;
    bountyBonus: number;
    groupBonus: number;
    bountyDrops: number;
    groupDrops: number;
    /** Net manual adjustments across all teams. */
    adjustments: number;
    /** Members with at least one approved drop. */
    players: number;
    pending: number;
    denied: number;
    /** Bounty slots that have started. */
    slots: number;
  };
  teams: TeamScore[];
  /** By points, highest first. */
  players: PlayerStat[];
  biggestDrop: {
    userId: string;
    userName: string;
    team: string;
    entry: string;
    item: string;
    points: number;
    bounty: boolean;
    group: boolean;
  } | null;
  /** Most-dropped items (approved), top 5. */
  topItems: { entry: string; item: string; count: number }[];
  /** Every drop-list entry, most-rolled first. */
  entries: EntryStat[];
  /** The slot whose targets paid out the most bounty drops. */
  bestSlot: { n: number; from: number; to: number; targets: string; bountyDrops: number } | null;
}

/** Pure: everything the recap shows. `c` should carry the teams' role names (withRoleNames). */
export function recapStats(
  c: Competition,
  state: CompetitionState,
  schedule: BountySlot[],
  now = Date.now(),
): RecapStats {
  const { teams, pending } = scoreboard(c, state, schedule);
  const teamName = new Map(c.teams.map((t) => [t.key, t.name]));
  const entryName = new Map(c.bosses.map((b) => [b.key, b.name]));

  const entries = new Map<string, EntryStat>(
    c.bosses.map((b) => [
      b.key,
      { key: b.key, name: b.name, kind: b.kind === "raid" ? "raid" : "boss", rolls: 0, drops: 0, bountyDrops: 0 },
    ]),
  );
  const started = schedule.filter((s) => s.from <= now);
  for (const slot of started) {
    for (const key of bountyKeys(slot)) {
      const e = entries.get(key);
      if (e) e.rolls++;
    }
  }

  const players = new Map<string, PlayerStat>();
  const items = new Map<string, { entry: string; item: string; count: number }>();
  const slotBountyDrops = new Map<number, number>();
  let biggest: RecapStats["biggestDrop"] = null;
  let biggestAt = Infinity;
  const totals = {
    drops: 0,
    dropPoints: 0,
    bountyBonus: 0,
    groupBonus: 0,
    bountyDrops: 0,
    groupDrops: 0,
    adjustments: 0,
    players: 0,
    pending,
    denied: 0,
    slots: started.length,
  };

  const approved = Object.values(state.submissions)
    .filter((s) => {
      if (s.status === "denied") totals.denied++;
      return s.status === "approved" && teamName.has(s.team);
    })
    .sort((a, b) => a.at - b.at);
  for (const s of approved) {
    const { base, bounty, group, points } = scoreOf(c, schedule, s);
    const bountyBonus = points - pointsFor(c, base, false, group);
    const groupBonus = points - base - bountyBonus;
    totals.drops++;
    totals.dropPoints += points;
    totals.bountyBonus += bountyBonus;
    totals.groupBonus += groupBonus;
    if (bounty) totals.bountyDrops++;
    if (group) totals.groupDrops++;

    let p = players.get(s.userId);
    if (!p) {
      p = { userId: s.userId, userName: s.userName, team: s.team, points: 0, drops: 0, bountyBonus: 0, bountyDrops: 0, groupDrops: 0 };
      players.set(s.userId, p);
    }
    p.userName = s.userName;
    p.team = s.team;
    p.points += points;
    p.drops++;
    p.bountyBonus += bountyBonus;
    if (bounty) p.bountyDrops++;
    if (group) p.groupDrops++;

    const e = entries.get(s.boss);
    if (e) {
      e.drops++;
      if (bounty) e.bountyDrops++;
    }
    if (bounty) {
      const n = bountyAt(c, schedule, s.at)!.n;
      slotBountyDrops.set(n, (slotBountyDrops.get(n) ?? 0) + 1);
    }

    const itemName = itemOf(c, s.boss, s.item)?.name ?? s.item;
    const ik = `${s.boss}/${s.item}`;
    const it = items.get(ik) ?? { entry: entryName.get(s.boss) ?? s.boss, item: itemName, count: 0 };
    it.count++;
    items.set(ik, it);

    // Ties go to whoever got there first (submissions are sorted by time).
    if (!biggest || points > biggest.points || (points === biggest.points && s.at < biggestAt)) {
      biggest = {
        userId: s.userId,
        userName: s.userName,
        team: teamName.get(s.team) ?? s.team,
        entry: entryName.get(s.boss) ?? s.boss,
        item: itemName,
        points,
        bounty,
        group,
      };
      biggestAt = s.at;
    }
  }
  for (const a of Object.values(state.adjustments ?? {})) {
    if (!a.removedAt && teamName.has(a.team)) totals.adjustments += a.points;
  }
  totals.players = players.size;

  let bestSlot: RecapStats["bestSlot"] = null;
  for (const [n, count] of slotBountyDrops) {
    if (!bestSlot || count > bestSlot.bountyDrops || (count === bestSlot.bountyDrops && n < bestSlot.n)) {
      const slot = schedule[n];
      bestSlot = { n, from: slot.from, to: slot.to, targets: describeBounty(slot), bountyDrops: count };
    }
  }

  return {
    at: now,
    ended: now >= Date.parse(c.end),
    totals,
    teams,
    players: [...players.values()]
      .map((p) => ({ ...p, team: teamName.get(p.team) ?? p.team }))
      .sort((a, b) => b.points - a.points || b.drops - a.drops || a.userName.localeCompare(b.userName)),
    biggestDrop: biggest,
    topItems: [...items.values()].sort((a, b) => b.count - a.count || a.item.localeCompare(b.item)).slice(0, 5),
    entries: [...entries.values()].sort((a, b) => b.rolls - a.rolls || a.name.localeCompare(b.name)),
    bestSlot,
  };
}

// ── Rendering ────────────────────────────────────────────────────────────────

const MEDALS = ["🥇", "🥈", "🥉"];
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const ts = (ms: number) => Math.floor(ms / 1000);
const field = (name: string, lines: string[], inline = false) => ({
  name,
  value: (lines.filter(Boolean).join("\n") || "—").slice(0, 1024),
  inline,
});

/** The leader(s) by `score`, ties included (up to 3), or [] if nobody scored. */
function leaders<T>(list: T[], score: (x: T) => number): T[] {
  const best = Math.max(0, ...list.map(score));
  return best > 0 ? list.filter((x) => score(x) === best).slice(0, 3) : [];
}

/** The recap as a Discord message: two embeds (results, bounty rolls), never pings. */
export function recapMessage(c: Competition, r: RecapStats) {
  const t = r.totals;
  const mention = (p: { userId: string }) => `<@${p.userId}>`;
  const who = (list: PlayerStat[]) => list.map(mention).join(" & ");

  const standings = r.teams.map((team, n) => {
    const mvp = team.members[0];
    return (
      `${team.points > 0 ? (MEDALS[n] ?? `#${n + 1}`) : "▫️"} **${team.name}**: ${team.points} pts · ${plural(team.drops, "drop")}` +
      (mvp ? ` · MVP ${mention(mvp)} (${mvp.points})` : "")
    );
  });
  const scorers = r.players
    .slice(0, 10)
    .map((p, n) => `${n + 1}. ${mention(p)}: **${p.points}** pts (${plural(p.drops, "drop")}) · ${p.team}`);

  const mostDrops = leaders(r.players, (p) => p.drops);
  const hunter = leaders(r.players, (p) => p.bountyBonus);
  const grouper = leaders(r.players, (p) => p.groupDrops);
  const topItem = r.topItems[0];
  const topEntry = leaders(r.entries, (e) => e.drops);
  const big = r.biggestDrop;
  const highlights = [
    big
      ? `💎 **Biggest drop:** ${big.item} (${big.entry}), ${big.points} pts by <@${big.userId}>` +
        (big.bounty ? " 🎯" : "") +
        (big.group ? " 👥" : "")
      : "",
    mostDrops.length ? `📦 **Most drops:** ${who(mostDrops)} (${mostDrops[0].drops})` : "",
    hunter.length
      ? `🎯 **Bounty hunter:** ${who(hunter)} (+${hunter[0].bountyBonus} bonus pts from ${plural(hunter[0].bountyDrops, "bounty drop")})`
      : "",
    grouper.length ? `👥 **Team player:** ${who(grouper)} (${plural(grouper[0].groupDrops, "group drop")})` : "",
    topItem && topItem.count > 1 ? `🔁 **Most common drop:** ${topItem.item} ×${topItem.count}` : "",
    topEntry.length ? `🐉 **Most hunted:** ${topEntry.map((e) => e.name).join(" & ")} (${plural(topEntry[0].drops, "drop")})` : "",
  ];

  const results = {
    title: `🏁 ${c.title}: ${r.ended ? "final recap" : "recap so far"}`,
    color: GOLD,
    description: [
      `**${t.drops}** drops · **${t.dropPoints}** points · **${t.players}** players`,
      t.adjustments ? `-# Team totals include ${t.adjustments > 0 ? "+" : ""}${t.adjustments} pts of manual adjustments.` : "",
      t.pending ? `-# ⚠️ ${plural(t.pending, "submission")} still pending review, not counted.` : "",
    ]
      .filter(Boolean)
      .join("\n"),
    fields: [
      field(r.ended ? "🏆 Final standings" : "🏆 Standings", standings),
      field("⭐ Top scorers", scorers),
      field("🎖️ Highlights", highlights),
    ],
  };

  if (!c.bounty) return { embeds: [{ ...results, footer: { text: c.title } }], allowed_mentions: { parse: [] } };

  const raids = r.entries.filter((e) => e.kind === "raid");
  const bosses = r.entries.filter((e) => e.kind === "boss");
  const rollLine = (e: EntryStat) => `${e.name} ×${e.rolls}`;
  const leastRolled = [...bosses].sort((a, b) => a.rolls - b.rolls || a.name.localeCompare(b.name)).slice(0, 5);
  const paidOut = bosses.concat(raids).filter((e) => e.bountyDrops > 0)
    .sort((a, b) => b.bountyDrops - a.bountyDrops || a.rolls - b.rolls || a.name.localeCompare(b.name))
    .slice(0, 3);
  const neverPaid = bosses.concat(raids).filter((e) => e.rolls > 0 && e.bountyDrops === 0)
    .sort((a, b) => b.rolls - a.rolls || a.name.localeCompare(b.name))
    .slice(0, 3);

  const rolls = {
    title: "🎯 Bounty rolls",
    color: GOLD,
    description: [
      `**${t.slots}** bounties rolled. **${t.bountyDrops}** drops landed on a bounty target, worth +${t.bountyBonus} bonus pts (×${bountyMultiplier(c)}).`,
      t.groupDrops ? `👥 ${plural(t.groupDrops, "group drop")} added +${t.groupBonus} pts.` : "",
    ]
      .filter(Boolean)
      .join("\n"),
    fields: [
      field("🏰 Raids", raids.map(rollLine), true),
      field("🔥 Most rolled", bosses.slice(0, 5).map(rollLine), true),
      field("🧊 Least rolled", leastRolled.map((e) => (e.rolls ? rollLine(e) : `${e.name} (never)`)), true),
      field("💰 Paid out most", paidOut.map((e) => `${e.name}: ${plural(e.bountyDrops, "bounty drop")} from ${plural(e.rolls, "roll")}`), true),
      field("🪦 Never paid out", neverPaid.map((e) => `${e.name} (rolled ${e.rolls}×)`), true),
      ...(r.bestSlot
        ? [
            field("⚡ Best bounty", [
              `<t:${ts(r.bestSlot.from)}:f>: ${r.bestSlot.targets}`,
              `${plural(r.bestSlot.bountyDrops, "bounty drop")}`,
            ]),
          ]
        : []),
    ],
    footer: { text: c.title },
  };

  return { embeds: [results, rolls], allowed_mentions: { parse: [] } };
}

// ── I/O ──────────────────────────────────────────────────────────────────────

/** The recap as of now: stats + the message it would post. */
export async function buildRecap(config: Competition) {
  const c = await withRoleNames(config);
  const [state, schedule] = await Promise.all([readState(c.id), scheduleFor(c)]);
  const stats = recapStats(c, state, schedule);
  return { c, state, stats, message: recapMessage(c, stats) };
}

const isNotFound = (err: unknown) => /Discord API 404/.test(String(err));

/**
 * Posts the recap in the board channel, or edits the one posted before (its
 * id is saved in state). Reposts if that message was deleted.
 */
export async function postRecap(config: Competition) {
  const { c, state, stats, message } = await buildRecap(config);
  let target = state.recap;
  if (target) {
    try {
      await discordFetch(`/channels/${target.channelId}/messages/${target.messageId}`, {
        method: "PATCH",
        body: message,
      });
    } catch (err) {
      if (!isNotFound(err)) throw err;
      target = undefined;
    }
  }
  const created = !target;
  if (!target) {
    const msg = await discordFetch<{ id: string; channel_id: string }>(`/channels/${c.channels.board}/messages`, {
      body: message,
    });
    const posted = { channelId: msg.channel_id, messageId: msg.id };
    await updateState(c.id, (s) => {
      s.recap = posted;
      return { save: true, result: null };
    });
    target = posted;
  }
  return { ...target, created, stats };
}
