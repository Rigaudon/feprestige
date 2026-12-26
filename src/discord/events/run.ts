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
// Pre-armed: Cloudflare fires a cron somewhere in its minute (often 10–30s
// late), so the tick for the minute BEFORE a boundary sleeps until the exact
// boundary and does that work then — the rotation lands within ~1s of :00. The
// boundary minute's own tick still runs as a fallback (the board re-render is
// idempotent and announcements are deduped per slot), so a missed or failed
// pre-arm costs only the old delay. Sleeping is wall time, not CPU time.
//
// Competitions with `secretCode` get their code posted (with @here) in the board
// channel at the start, exactly once (competition/code.ts). It rides the start
// boundary's board work, so it's pre-armed too, and every other tick retries it
// until it's posted (a missed start tick or a late launch). Reported as
// "code:<competition id>".
//
// It also keeps each not-yet-ended competition's channels locked (only the bot
// and admins can post — competition/channels.ts): on the first tick after a
// deploy that adds a competition or changes its channels, and hourly after that
// to undo hand edits. So a deploy alone sets up the channel permissions; no
// launch needed for that part. Reported as "lock:<competition id>".
//
// Outbound-only — no Gateway, nothing always-on — so it fits the free Workers
// tier. Events are isolated: a bad crontab or a failing post in one event is
// reported in the result and doesn't stop the others.

import { discordFetch } from "../client";
import { announceBounty, refreshBoard } from "./competition/board";
import { lockChannels, lockKey } from "./competition/channels";
import { announceCode } from "./competition/code";
import { readState } from "./competition/state";
import type { Competition } from "./competition/types";
import { cronMatches } from "./cron";
import { COMPETITIONS, EVENTS } from "./registry";
import type { ScheduledEvent, ScheduledPost } from "./types";

export type EventResult =
  | { id: string; status: "posted"; messageId: string }
  | { id: string; status: "refreshed" }
  | { id: string; status: "announced" }
  | { id: string; status: "locked"; changed: string[] }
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

/** How far ahead a tick may sleep for a pre-armed boundary (a bit over one minute). */
const PREARM_MAX_WAIT_MS = 65_000;
/** Land just after the boundary, so "now" is unambiguously in the new slot. */
const PREARM_BUFFER_MS = 250;

/** Board re-render + (on scheduled ticks) the secret code and bounty announcements for `minute`. */
async function boardWork(c: Competition, minute: number, opts: { dryRun: boolean; announce: boolean }) {
  const results: EventResult[] = [await refreshOne(c, opts.dryRun)];
  if (!opts.announce || opts.dryRun) return results;
  const code = await codeWork(c, minute);
  if (code) results.push(code);
  try {
    if ((await announceBounty(c, minute)) === "posted") {
      results.push({ id: `bounty:${c.id}`, status: "announced" });
    }
  } catch (err) {
    results.push({ id: `bounty:${c.id}`, status: "error", error: String(err) });
  }
  return results;
}

/** Posts the competition's secret code if it's due and not posted yet; null when there's nothing to report. */
async function codeWork(c: Competition, minute: number): Promise<EventResult | null> {
  try {
    return (await announceCode(c, minute)) === "posted" ? { id: `code:${c.id}`, status: "announced" } : null;
  } catch (err) {
    return { id: `code:${c.id}`, status: "error", error: String(err) };
  }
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
 * Locks a competition's channels if they aren't known to be locked (new
 * competition or changed channel ids — i.e. right after a deploy), and once an
 * hour regardless (cheap no-op if nothing drifted). Ended competitions are left
 * alone. One R2 read per tick otherwise.
 */
async function ensureLocked(c: Competition, minute: number): Promise<EventResult | null> {
  if (minute >= Date.parse(c.end)) return null;
  const id = `lock:${c.id}`;
  try {
    const hourly = minute % 3_600_000 === 0;
    if (!hourly && (await readState(c.id)).lockedChannels === lockKey(c)) return null;
    const out = await lockChannels(c);
    return { id, status: "locked", changed: out.filter((o) => o.changed).map((o) => o.channelId) };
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
  // Scheduled ticks only announce — a manual refresh or dry run never does.
  const work = { dryRun: Boolean(opts.dryRun), announce: !opts.only };
  for (const c of boards) results.push(...(await boardWork(c, minute.getTime(), work)));
  // Channel locks + secret code retries: scheduled ticks only (not manual runs
  // or dry runs). Boards due this minute already tried the code in boardWork.
  if (!opts.only && !opts.dryRun) {
    for (const c of COMPETITIONS) {
      const r = await ensureLocked(c, minute.getTime());
      if (r) results.push(r);
      const code = boards.includes(c) ? null : await codeWork(c, minute.getTime());
      if (code) results.push(code);
    }
  }

  // Pre-arm the next minute's boundaries (scheduled ticks only).
  if (!opts.only) {
    const next = minute.getTime() + 60_000;
    const upcoming = COMPETITIONS.filter((c) => boardDue(c, next));
    if (upcoming.length && opts.dryRun) {
      for (const c of upcoming) {
        results.push({ id: `board:${c.id}`, status: "dry-run", content: `pre-armed for ${new Date(next).toISOString()}` });
      }
    } else if (upcoming.length) {
      const wait = next + PREARM_BUFFER_MS - Date.now();
      // A tick so late that the boundary has passed just runs now; skip a
      // wildly early one (manual ?at= in the future) or a long-gone boundary
      // (manual ?at= in the past) — the boundary's own tick covers those.
      if (wait > PREARM_MAX_WAIT_MS || wait < -60_000) return results;
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      for (const c of upcoming) results.push(...(await boardWork(c, next, { dryRun: false, announce: true })));
    }
  }
  return results;
}
