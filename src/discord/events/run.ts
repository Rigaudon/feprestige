// Runs scheduled Discord events (see registry.ts). Called once a minute by the
// Cloudflare cron (custom-worker.ts → /api/discord/events) with the tick's
// scheduled time; posts for every event whose window contains that minute and
// whose crontab matches it.
//
// The same tick keeps competition boards current: at each bounty slot boundary
// (and at the start/end) it re-renders the board, so the bounty rotates and the
// Submit button closes on time without anyone touching it, and announces each
// new bounty in the submissions channel. Results for those are reported as
// "board:<competition id>" (+ "bounty:<competition id>" when one is posted).
//
// Outbound-only — no Gateway, nothing always-on — so it fits the free Workers
// tier. Events are isolated: a bad crontab or a failing post in one event is
// reported in the result and doesn't stop the others.

import { discordFetch } from "../client";
import { announceBounty, refreshBoard } from "./competition/board";
import type { Competition } from "./competition/types";
import { cronMatches } from "./cron";
import { COMPETITIONS, EVENTS } from "./registry";
import type { ScheduledEvent, ScheduledPost } from "./types";

export type EventResult =
  | { id: string; status: "posted"; messageId: string }
  | { id: string; status: "refreshed" }
  | { id: string; status: "announced" }
  | { id: string; status: "dry-run"; content: string }
  | { id: string; status: "skipped"; reason: string }
  | { id: string; status: "error"; error: string };

function inWindow(e: ScheduledEvent, at: Date): boolean {
  const start = Date.parse(e.start);
  const end = Date.parse(e.end);
  if (Number.isNaN(start) || Number.isNaN(end)) {
    throw new Error(`Invalid start/end ("${e.start}", "${e.end}")`);
  }
  return start <= at.getTime() && at.getTime() < end;
}

async function send(channelId: string, post: ScheduledPost): Promise<string> {
  const msg = await discordFetch<{ id: string }>(
    `/channels/${channelId}/messages`,
    {
      body: {
        content: post.content,
        // Never ping anyone from an automated post, whatever the content says.
        allowed_mentions: { parse: [] },
      },
    },
  );
  return msg.id;
}

async function runOne(
  e: ScheduledEvent,
  at: Date,
  opts: { dryRun: boolean; force: boolean },
): Promise<EventResult> {
  try {
    if (!opts.force) {
      if (!inWindow(e, at)) return { id: e.id, status: "skipped", reason: "outside window" };
      if (!cronMatches(e.cron, at, e.timeZone)) {
        return { id: e.id, status: "skipped", reason: "not scheduled this minute" };
      }
    }
    const post = await e.post({ now: at, event: e });
    if (!post) return { id: e.id, status: "skipped", reason: "nothing to post" };
    if (opts.dryRun) return { id: e.id, status: "dry-run", content: post.content };
    return { id: e.id, status: "posted", messageId: await send(e.channelId, post) };
  } catch (err) {
    return { id: e.id, status: "error", error: String(err) };
  }
}

/**
 * Whether a competition's board needs re-rendering at this minute: its start,
 * its end, and every bounty slot boundary in between.
 */
function boardDue(c: Competition, minute: number): boolean {
  const start = Date.parse(c.start);
  const end = Date.parse(c.end);
  if (minute === start || minute === end) return true;
  if (!c.bounty || minute < start || minute > end) return false;
  return (minute - start) % (c.bounty.everyMinutes * 60_000) === 0;
}

async function refreshOne(c: Competition, dryRun: boolean): Promise<EventResult> {
  const id = `board:${c.id}`;
  if (dryRun) return { id, status: "dry-run", content: "re-render the competition board" };
  try {
    const out = await refreshBoard(c);
    return out.refreshed ? { id, status: "refreshed" } : { id, status: "skipped", reason: "not launched" };
  } catch (err) {
    return { id, status: "error", error: String(err) };
  }
}

/**
 * Run every due event (and competition board refresh) for the minute containing `at`.
 * - `only`: restrict to one event id (or "board:<competition id>").
 * - `force`: ignore window + crontab (requires `only`) — for manual testing.
 * - `dryRun`: build posts but don't send.
 */
export async function runDueEvents(
  at: Date,
  opts: { dryRun?: boolean; only?: string; force?: boolean } = {},
): Promise<EventResult[]> {
  // Match on the whole minute: cron ticks can land a few ms/s past the boundary.
  const minute = new Date(Math.floor(at.getTime() / 60_000) * 60_000);
  const force = Boolean(opts.force && opts.only);
  const events = opts.only ? EVENTS.filter((e) => e.id === opts.only) : EVENTS;
  const boards = COMPETITIONS.filter((c) =>
    opts.only ? `board:${c.id}` === opts.only : boardDue(c, minute.getTime()),
  );
  if (opts.only && events.length === 0 && boards.length === 0) {
    return [{ id: opts.only, status: "error", error: "no such event" }];
  }
  // Sequential: a handful of events at most, and it keeps Discord rate limits simple.
  const results: EventResult[] = [];
  for (const e of events) {
    results.push(await runOne(e, minute, { dryRun: Boolean(opts.dryRun), force }));
  }
  // `only` + board: refresh regardless of the minute (that's the point of asking).
  for (const c of boards) {
    results.push(await refreshOne(c, Boolean(opts.dryRun)));
    // Scheduled ticks only — a manual refresh or dry run never announces.
    if (opts.only || opts.dryRun) continue;
    try {
      if ((await announceBounty(c, minute.getTime())) === "posted") {
        results.push({ id: `bounty:${c.id}`, status: "announced" });
      }
    } catch (err) {
      results.push({ id: `bounty:${c.id}`, status: "error", error: String(err) });
    }
  }
  return results;
}
