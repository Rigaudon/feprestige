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

// Clan bot-test channel.
const TEST_CHANNEL = "1572689016845766656";
// Private dry-run channels (🧪 category: admins + bot only).
const TEST_BOARD_CHANNEL = "1577449733696258138";
const TEST_SUBMISSIONS_CHANNEL = "1577449840382582824";

// ── Competitions ─────────────────────────────────────────────────────────────

// TEST: the dry run, in private test channels. Before going live, make a new
// competition (new id, so this test's state never mixes in) with the real
// channels, window and team names (and scoring — still to be designed).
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
  // The real drop list (from the organisers' sheet), so the dry run exercises it.
  bosses: PRESTIGE_HUNT_BOSSES,
};

export const COMPETITIONS: Competition[] = [DROP_RACE_TEST];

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
