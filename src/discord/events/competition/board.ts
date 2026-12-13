// The competition board: ONE bot message holding everything public — the
// event's time range + countdown, the current bounty, team scores and the
// "Submit a drop" button.
// Posted once at launch, then edited in place on every change (submission,
// decision, adjustment) and at each bounty rotation / the end (the events tick
// calls refreshBoard on those minutes). Nothing else is posted publicly except
// submissions (in the submissions channel) and adjustment notices.

import { discordFetch } from "../../client";
import { type BountySlot, bountyAt, scheduleFor, slotIndex } from "./bounty";
import { lockChannels } from "./channels";
import { GOLD, cid, withRoleNames } from "./common";
import { bountyMultiplier, scoreboard } from "./score";
import { readState, updateState } from "./state";
import type { Competition, CompetitionState } from "./types";

const MEDALS = ["🥇", "🥈", "🥉"];

export function boardMessage(c: Competition, state: CompetitionState, schedule: BountySlot[]) {
  const { teams, pending } = scoreboard(c, state, schedule);
  const now = Date.now();
  const startMs = Date.parse(c.start);
  const endMs = Date.parse(c.end);
  const start = Math.floor(startMs / 1000);
  const end = Math.floor(endMs / 1000);
  const ended = now >= endMs;
  // Discord renders <t:…> in each viewer's time zone, and the :R (relative)
  // ones count down live in the client — no re-edits needed to keep them fresh.
  const range = `📅 <t:${start}:f> → <t:${end}:f>`;
  const status =
    now < startMs
      ? `⏳ Starts <t:${start}:R>`
      : !ended
        ? `⏳ Ends <t:${end}:R>`
        : "🏁 Ended — submissions are closed.";

  const bounty = bountyAt(c, schedule, now);
  const ts = (ms: number) => Math.floor(ms / 1000);
  const bountyField = c.bounty
    ? {
        name: `🎯 Current bounty — ×${bountyMultiplier(c)} points`,
        value: bounty
          ? [
              bounty.raid ? `**Raid:** ${bounty.raid.name}` : "",
              bounty.bosses.length ? `**Bosses:** ${bounty.bosses.map((b) => b.name).join(", ")}` : "",
              `-# Drops from these score ×${bountyMultiplier(c)} · ` +
                (bounty.to < endMs ? `next bounty <t:${ts(bounty.to)}:R>` : `until the end <t:${ts(bounty.to)}:R>`),
            ]
              .filter(Boolean)
              .join("\n")
          : ended
            ? "—"
            : `The first bounty starts <t:${start}:R>.`,
      }
    : null;

  return {
    embeds: [
      {
        title: `🏆 ${c.title}`,
        color: GOLD,
        description: `${range}\n${status}`,
        fields: [
          ...(bountyField ? [bountyField] : []),
          ...teams.map((t, n) => ({
            // No medals for a 0-0 start.
            name: `${t.points > 0 ? (MEDALS[n] ?? `#${n + 1}`) : "▫️"} ${t.name} — ${t.points} pts`,
            value: [
              t.drops === 0
                ? "No drops yet"
                : `${t.drops} drop${t.drops === 1 ? "" : "s"} · top: ` +
                  t.members
                    .slice(0, 3)
                    .map((m) => `<@${m.userId}> ${m.points}`)
                    .join(", "),
              t.bonus ? `Bonus points (🎯 bounty / 👥 group): +${t.bonus}` : "",
              t.adjusted ? `Adjustments: ${t.adjusted > 0 ? "+" : ""}${t.adjusted}` : "",
            ]
              .filter(Boolean)
              .join("\n"),
          })),
        ],
        footer: { text: `${pending} pending review · updated` },
        timestamp: new Date(now).toISOString(),
      },
    ],
    components: [
      {
        type: 1,
        components: [
          {
            type: 2,
            style: 1,
            label: ended ? "Submissions closed" : "Submit a drop",
            emoji: { name: "📸" },
            custom_id: cid("start", c.id),
            disabled: ended,
          },
          {
            type: 2,
            style: 2,
            label: "See point values",
            emoji: { name: "📋" },
            custom_id: cid("points", c.id),
          },
        ],
      },
    ],
    allowed_mentions: { parse: [] },
  };
}

/** Re-renders the board message, if the competition has been launched. */
export async function refreshBoard(config: Competition) {
  const c = await withRoleNames(config);
  const [state, schedule] = await Promise.all([readState(c.id), scheduleFor(c)]);
  if (!state.board) return { refreshed: false, ...scoreboard(c, state, schedule) };
  const { channelId, messageId } = state.board;
  await discordFetch(`/channels/${channelId}/messages/${messageId}`, {
    method: "PATCH",
    body: boardMessage(c, state, schedule),
  });
  return { refreshed: true, ...scoreboard(c, state, schedule) };
}

/**
 * Posts the bounty starting at `at` to the submissions channel, so reviewers
 * see each rotation. Only for launched competitions, only on a slot boundary,
 * and at most once per slot: the slot is claimed in state *before* posting, so
 * a late or repeated tick can't double-post (a failed post is just skipped).
 */
export async function announceBounty(c: Competition, at: number): Promise<"posted" | "skipped"> {
  if (!c.bounty) return "skipped";
  const n = slotIndex(c, at);
  const slotStart = Date.parse(c.start) + n * c.bounty.everyMinutes * 60_000;
  if (n < 0 || at !== slotStart) return "skipped";
  // Keyed by the slot's start time, not its number, so changing everyMinutes
  // mid-way (numbers restart lower) can't silence announcements.
  const claimed = await updateState(c.id, (s) => {
    if (!s.board || (s.announcedFrom ?? 0) >= slotStart) return { save: false, result: false };
    s.announcedFrom = slotStart;
    return { save: true, result: true };
  });
  if (!claimed) return "skipped";
  const slot = (await scheduleFor(c))[n];
  const ts = (ms: number) => Math.floor(ms / 1000);
  await discordFetch(`/channels/${c.channels.submissions}/messages`, {
    body: {
      embeds: [
        {
          title: `🎯 New bounty — ×${bountyMultiplier(c)} points`,
          color: GOLD,
          description: [
            slot.raid ? `**Raid:** ${slot.raid.name}` : "",
            slot.bosses.length ? `**Bosses:** ${slot.bosses.map((b) => b.name).join(", ")}` : "",
            `-# <t:${ts(slot.from)}:t> → <t:${ts(slot.to)}:t> (ends <t:${ts(slot.to)}:R>)`,
          ]
            .filter(Boolean)
            .join("\n"),
          footer: { text: c.title },
        },
      ],
      allowed_mentions: { parse: [] },
    },
  });
  return "posted";
}

const isNotFound = (err: unknown) => /Discord API 404/.test(String(err));

/**
 * Launches (or re-launches) the board. First locks the board + submissions
 * channels so only the bot and admins can post (channels.ts). Safe to re-run:
 * it edits the existing board instead of posting a second one. (Nothing to roll — the bounty is a
 * fixed schedule, shown from the competition start.) Which message:
 *   - `messageId` given: adopt that message (must be the bot's, in the board
 *     channel) — e.g. to reuse a message after state was lost;
 *   - else the saved board, if it still exists;
 *   - else a new post in the board channel.
 */
export async function launchBoard(config: Competition, opts: { messageId?: string } = {}) {
  const c = await withRoleNames(config);
  const locked = await lockChannels(c);
  const [state, schedule] = await Promise.all([readState(c.id), scheduleFor(c)]);
  const body = boardMessage(c, state, schedule);

  let target = opts.messageId
    ? { channelId: c.channels.board, messageId: opts.messageId }
    : state.board;
  let created = false;
  if (target) {
    try {
      await discordFetch(`/channels/${target.channelId}/messages/${target.messageId}`, {
        method: "PATCH",
        body,
      });
    } catch (err) {
      // A hand-picked message must exist; a saved one may have been deleted.
      if (opts.messageId || !isNotFound(err)) throw err;
      target = undefined;
    }
  }
  if (!target) {
    const msg = await discordFetch<{ id: string; channel_id: string }>(
      `/channels/${c.channels.board}/messages`,
      { body },
    );
    target = { channelId: msg.channel_id, messageId: msg.id };
    created = true;
  }
  if (state.board?.messageId !== target.messageId || state.board?.channelId !== target.channelId) {
    const board = target;
    await updateState(c.id, (s) => {
      s.board = board;
      return { save: true, result: null };
    });
  }
  return { ...target, created, locked, bounty: bountyAt(c, schedule, Date.now()) ?? null };
}
