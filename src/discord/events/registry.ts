// Everything the clan's Discord events run on. Changing this file = commit + deploy.
//
// Two lists:
//   - EVENTS: scheduled posts. Each pairs a reusable KIND (kinds/*.ts) with this
//     run's channel, window and crontab; it only posts inside its [start, end)
//     window, so finished entries are inert and can be deleted whenever convenient.
//   - COMPETITIONS: team drop competitions (competition/). Players submit drops
//     from a Discord button, reviewers approve them, one board message tracks bounty + points.
//
// A competition's rotating bounty is part of the competition (`bounty` block):
// a seeded schedule of fixed slots (competition/bounty.ts). The same per-minute
// events tick that runs EVENTS re-renders each competition's board at every
// slot boundary and at its start/end — no separate entry needed.
//
// Setting up a competition, after deploying:
//   1. Create the team roles (and captain role, if used) in Discord and hand them
//      out. Teams are matched by role name or id — see RoleRef.
//      The board + submissions channels get locked (only the bot and admins can
//      post) automatically by the first events tick after the deploy.
//   2. POST /api/discord/competitions?event=<id>&action=launch  — posts the board
//      (time range + countdown, current bounty, scores, Submit button). Every
//      later change edits that one message.
//   3. POST /api/discord/applications?action=commands  — /competition choices
//      (re-run whenever teams or competitions change here)
//
// Team/boss/item keys are stored with each submission, so don't rename them
// mid-event. Names, points and the multiplier can change freely (scores are
// recomputed from config). The bounty schedule is derived from the bounty block
// + womKeys + start, so changing those mid-event reshuffles past bounties too.

import { RANK_REQUEST_ROLE_IDS } from "../applications/config";
import { PRESTIGE_HUNT_BOSSES } from "./competition/droplists/prestige-hunt";
import type { Competition } from "./competition/types";
import { validateCompetitions } from "./competition/validate";
import { bounty } from "./kinds/bounty";
import type { ScheduledEvent } from "./types";

// The real Fe Prestige Hunt channels.
const HUNT_BOARD_CHANNEL = "1581740288106561636";
const HUNT_SUBMISSIONS_CHANNEL = "1581740032262279360";
// Clan bot-test channel.
const TEST_CHANNEL = "1572689016845766656";
// Private dry-run channels (🧪 category: admins + bot only).
const TEST_BOARD_CHANNEL = "1577449733696258138";
const TEST_SUBMISSIONS_CHANNEL = "1577449840382582824";

// ── Competitions ─────────────────────────────────────────────────────────────

// TEST: the dry run, in private test channels (ended). The real event is
// PRESTIGE_HUNT below — separate id, so this test's state never mixes in.
const DROP_RACE_TEST: Competition = {
  id: "drop-race-test",
  title: "Fe Prestige Hunt (test)",
  // Dry-run window. To stop early, move `end` to a past minute and deploy (the
  // next tick then renders the board as ended and closes the Submit button).
  start: "2026-12-01T00:00:00Z",
  end: "2026-12-03T00:00:00Z",
  channels: {
    board: TEST_BOARD_CHANNEL,
    submissions: TEST_SUBMISSIONS_CHANNEL,
  },
  // Role IDs, not names: a click can then check roles straight from the
  // interaction with no Discord call (faster buttons). List them with
  //   node --env-file=.env.local scripts/swap-discord-role.mjs roles <guild id>
  teams: [
    { key: "a", name: "Team A", role: "1577449164269162658" },
    { key: "b", name: "Team B", role: "1577449135622066317" },
    { key: "c", name: "Team C", role: "1577448975756304496" },
  ],
  // Moderator, Co-Owner, Staff + Team Captain.
  approverRoles: [...RANK_REQUEST_ROLE_IDS, "1577449196464635994"],
  // Moderator, Co-Owner, Staff may adjust points with /competition.
  adminRoles: [...RANK_REQUEST_ROLE_IDS],
  // Rotating bounty: a new raid + 3 bosses every 30 minutes for testing (the
  // real competition will likely use 180 = every 3 hours); their drops score
  // ×1.5. Seeded schedule — freeze this block and the drop list once launched.
  bounty: { everyMinutes: 30, multiplier: 1.5, bosses: 3 },
  // "Group bonus" checkbox: +25% of base points for a drop got with at least
  // one other clan member. Adds to the bounty (🎯 + group = ×1.75), not ×.
  groupBonus: 0.25,
  // The real drop list (from the organisers' sheet), so the dry run exercises it.
  bosses: PRESTIGE_HUNT_BOSSES,
};

// LIVE: the real event. Same teams, roles and scoring as the dry run.
// Once launched, freeze `start`, the bounty block and the drop list's entries
// (see AGENTS.md) — changing them reshuffles the bounty schedule.
const PRESTIGE_HUNT: Competition = {
  ...DROP_RACE_TEST,
  id: "prestige-hunt-2026",
  title: "Fe Prestige 2026 Winter Bingo",
  // Dec 26 2026 8:00 AM EST → Jan 3 2027 11:59 PM EST.
  start: "2026-12-26T08:00:00-05:00",
  end: "2027-01-03T23:59:00-05:00",
  channels: {
    board: HUNT_BOARD_CHANNEL,
    submissions: HUNT_SUBMISSIONS_CHANNEL,
  },
  // A new raid + 3 bosses every 3 hours; their drops score ×1.5.
  // Final stretch: 6 bosses per bounty from the Jan 1 11 PM EST slot (the one
  // containing "48 hours before the end", so the whole last 48h gets 6). Added
  // mid-event before that slot, so every earlier bounty is unchanged (bounty.ts).
  bounty: {
    everyMinutes: 180,
    multiplier: 1.5,
    bosses: 3,
    phases: [{ from: "2027-01-01T23:00:00-05:00", bosses: 6 }],
  },
  // Public page: feprestige.com/events/winter-bingo-2026 (sidebar → Events).
  page: { slug: "winter-bingo-2026", navTitle: "Winter Bingo" },
  // At the start, post the secret code with @here in the board channel (once).
  // The code is the worker secret COMPETITION_CODE_PRESTIGE_HUNT_2026 (not here:
  // the repo is public). Check it: POST /api/discord/competitions?event=prestige-hunt-2026&action=code
  secretCode: true,
};

export const COMPETITIONS: Competition[] = [DROP_RACE_TEST, PRESTIGE_HUNT];

export const competitionById = (id: string) => COMPETITIONS.find((c) => c.id === id);

validateCompetitions(COMPETITIONS);

// ── Scheduled posts ──────────────────────────────────────────────────────────

export const EVENTS: ScheduledEvent[] = [
  // OFF: window ended 2026-11-18 after testing (every minute, test channel).
  // To re-enable, move `end` into the future. Before going live, set the real
  // channel, window and cadence (e.g. weekly: "0 0 * * 1").
  {
    id: "bounty-test",
    channelId: TEST_CHANNEL,
    start: "2026-11-18T00:00:00Z",
    end: "2026-11-18T19:45:00Z",
    cron: "* * * * *",
    timeZone: "UTC",
    post: bounty(),
  },
];
