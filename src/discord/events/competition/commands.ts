// /competition — manual points control for moderators/admins.
//
//   /competition adjust team points reason [event]   add (or, negative, subtract) team points
//   /competition adjustments [event]                 list adjustments (ephemeral)
//   /competition remove id [event]                   cancel an adjustment by its #
//   /competition refresh [event]                     re-render the board message
//
// Allowed: Administrator or the competition's adminRoles. Adjustments are kept
// in state (removed ones are marked, not deleted) and added on top of drop
// points by score.ts. `event` defaults to the competition running now.
//
// Registered alongside /application (Discord's bulk register replaces every
// guild command, so both must go in one call): POST
// /api/discord/applications?action=commands. Re-run it after changing teams or
// competitions in registry.ts, since their dropdown choices are baked in.

import type { Handled } from "../../applications/interactions";
import {
  type CompInteraction,
  EPHEMERAL,
  Response,
  cid,
  editOriginal,
  ephemeral,
  followUp,
  hasAnyRole,
  withRoleNames,
} from "./common";
import { COMPETITIONS, competitionById } from "../registry";
import { refreshBoard } from "./board";
import { readState, updateState } from "./state";
import type { Adjustment, Competition } from "./types";

export const COMPETITION_COMMAND = "competition";

const MAX_POINTS = 100000;

// ── Registration ─────────────────────────────────────────────────────────────

const eventOption = {
  type: 3,
  name: "event",
  description: "Which competition (defaults to the one running now)",
  choices: COMPETITIONS.slice(-25).map((c) => ({
    name: `${c.title} (${c.id})`.slice(0, 100),
    value: c.id,
  })),
};

/**
 * Every team key across competitions (validated against the chosen one on use),
 * labelled with the team role's current name. Baked in at registration, so
 * re-register after renaming team roles to refresh the labels.
 */
async function teamChoices() {
  const live = await Promise.all(COMPETITIONS.map(withRoleNames));
  return [...new Map(live.flatMap((c) => c.teams).map((t) => [t.key, t.name])).entries()]
    .slice(0, 25)
    .map(([value, name]) => ({ name, value }));
}

/** The /competition command definition (async: team choice labels come from role names). */
export const competitionCommands = async () => buildCommands(await teamChoices());

const buildCommands = (teamChoices: { name: string; value: string }[]) => [
  {
    name: COMPETITION_COMMAND,
    description: "Team competition admin (moderators)",
    type: 1,
    options: [
      {
        type: 1,
        name: "adjust",
        description: "Add or subtract points for a team",
        options: [
          { type: 3, name: "team", description: "Which team", required: true, choices: teamChoices },
          {
            type: 4,
            name: "points",
            description: "Points to add (negative to subtract)",
            required: true,
            min_value: -MAX_POINTS,
            max_value: MAX_POINTS,
          },
          {
            type: 3,
            name: "reason",
            description: "Why (shown publicly and kept on record)",
            required: true,
            max_length: 200,
          },
          eventOption,
        ],
      },
      {
        type: 1,
        name: "adjustments",
        description: "List manual point adjustments",
        options: [eventOption],
      },
      {
        type: 1,
        name: "remove",
        description: "Cancel a manual adjustment",
        options: [
          { type: 4, name: "id", description: "The adjustment # (see /competition adjustments)", required: true, min_value: 1 },
          eventOption,
        ],
      },
      {
        type: 1,
        name: "refresh",
        description: "Re-render the competition board message",
        options: [eventOption],
      },
    ],
  },
];

// ── Handling ─────────────────────────────────────────────────────────────────

/**
 * The chosen competition, else the one running now, else the next one to start
 * (so the board can be managed before kick-off, rather than silently hitting an
 * old finished one), else the one that ended most recently.
 */
function pickCompetition(eventId: string | undefined): Competition | string {
  if (eventId) return competitionById(eventId) ?? "That competition no longer exists.";
  const now = Date.now();
  const running = COMPETITIONS.filter((c) => Date.parse(c.start) <= now && now < Date.parse(c.end));
  if (running.length === 1) return running[0];
  if (running.length > 1) return "More than one competition is running — pick one with `event`.";
  const upcoming = COMPETITIONS.filter((c) => now < Date.parse(c.start)).sort(
    (a, b) => Date.parse(a.start) - Date.parse(b.start),
  );
  if (upcoming.length) return upcoming[0];
  const ended = [...COMPETITIONS].sort((a, b) => Date.parse(b.end) - Date.parse(a.end));
  return ended[0] ?? "There are no competitions — pick one with `event`.";
}

const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
const teamName = (c: Competition, key: string) => c.teams.find((t) => t.key === key)?.name ?? key;

export async function handleCompetitionCommand(i: CompInteraction): Promise<Handled> {
  const sub = i.data?.options?.[0];
  const opt = (name: string) => sub?.options?.find((o) => o.name === name)?.value;

  const picked = pickCompetition(opt("event") as string | undefined);
  if (typeof picked === "string") return ephemeral(picked);
  // Team names = current role names (renamed in Discord, no deploy).
  const c = await withRoleNames(picked);
  if (!(await hasAnyRole(i, c.adminRoles))) {
    return ephemeral("Only moderators and admins can use /competition.");
  }
  const by = i.member!.user.id;

  if (sub?.name === "adjust") {
    const team = c.teams.find((t) => t.key === opt("team"));
    if (!team) return ephemeral(`That team isn't part of **${c.title}**.`);
    const points = Number(opt("points"));
    if (!Number.isInteger(points) || points === 0) return ephemeral("Points must be a non-zero whole number.");
    const reason = String(opt("reason") ?? "").trim();
    if (!reason) return ephemeral("Give a reason.");

    return {
      // Public, so the change is visible where it was made.
      response: { type: Response.DEFERRED_MESSAGE },
      background: async () => {
        try {
          const adj = await updateState(c.id, (s) => {
            s.adjustments ??= {};
            const id = Math.max(0, ...Object.values(s.adjustments).map((a) => a.id)) + 1;
            const a: Adjustment = { id, team: team.key, points, reason, by, at: Date.now() };
            s.adjustments[String(id)] = a;
            return { save: true, result: a };
          });
          await refreshBoard(c).catch((e) => console.error("[competitions] board refresh failed", e));
          await editOriginal(i, {
            content:
              `🛠️ <@${by}> adjusted **${team.name}** by **${signed(points)} pts** — ${reason}\n` +
              `-# ${c.title} · adjustment #${adj.id}`,
            components: [
              {
                type: 1,
                components: [
                  { type: 2, style: 2, label: "Undo", custom_id: cid("adjundo", c.id, String(adj.id)) },
                ],
              },
            ],
          });
        } catch (err) {
          console.error("[competitions] adjust failed", err);
          await editOriginal(i, { content: "Couldn't save that adjustment. Please try again." }).catch(() => {});
        }
      },
    };
  }

  if (sub?.name === "adjustments") {
    const all = Object.values((await readState(c.id)).adjustments ?? {}).sort((a, b) => b.id - a.id);
    if (all.length === 0) return ephemeral(`No adjustments in **${c.title}** yet.`);
    const line = (a: Adjustment) => {
      const text =
        `#${a.id} · **${teamName(c, a.team)}** ${signed(a.points)} — ${a.reason} · ` +
        `<@${a.by}> <t:${Math.floor(a.at / 1000)}:R>`;
      return a.removedAt ? `~~${text}~~ (removed by <@${a.removedBy}>)` : text;
    };
    const net = new Map<string, number>();
    for (const a of all) if (!a.removedAt) net.set(a.team, (net.get(a.team) ?? 0) + a.points);
    const totals = c.teams.map((t) => `**${t.name}** ${signed(net.get(t.key) ?? 0)}`).join(" · ");
    // Stay well inside the 2000-char message limit.
    const lines: string[] = [];
    let size = 0;
    for (const a of all) {
      const l = line(a);
      if (size + l.length > 1600) break;
      lines.push(l);
      size += l.length + 1;
    }
    const more = all.length - lines.length;
    return ephemeral(
      `**${c.title} — adjustments** (net: ${totals})\n${lines.join("\n")}` +
        (more ? `\n…and ${more} older` : ""),
    );
  }

  if (sub?.name === "remove") {
    const id = Number(opt("id"));
    return {
      response: { type: Response.DEFERRED_MESSAGE },
      background: async () => {
        try {
          const out = await removeAdjustment(c, id, by);
          await editOriginal(i, {
            content:
              out.status === "removed"
                ? `🛠️ <@${by}> removed adjustment #${id} (**${teamName(c, out.adj.team)}** ` +
                  `${signed(out.adj.points)} — ${out.adj.reason}).`
                : out.status === "missing"
                  ? `There's no adjustment #${id} in **${c.title}**.`
                  : `Adjustment #${id} was already removed by <@${out.adj.removedBy}>.`,
          });
        } catch (err) {
          console.error("[competitions] remove failed", err);
          await editOriginal(i, { content: "Couldn't remove that adjustment. Please try again." }).catch(() => {});
        }
      },
    };
  }

  if (sub?.name === "refresh") {
    return {
      response: { type: Response.DEFERRED_MESSAGE, data: { flags: EPHEMERAL } },
      background: async () => {
        try {
          const out = await refreshBoard(c);
          await editOriginal(i, {
            content: out.refreshed
              ? `Refreshed the **${c.title}** board.`
              : `**${c.title}** hasn't been launched yet (no board message).`,
          });
        } catch (err) {
          console.error("[competitions] refresh failed", err);
          await editOriginal(i, { content: "Couldn't refresh the board." }).catch(() => {});
        }
      },
    };
  }

  return ephemeral("Unknown command.");
}

type RemoveResult = { status: "missing" } | { status: "already" | "removed"; adj: Adjustment };

async function removeAdjustment(c: Competition, id: number, by: string): Promise<RemoveResult> {
  const out = await updateState<RemoveResult>(c.id, (s) => {
    const adj = s.adjustments?.[String(id)];
    if (!adj) return { save: false, result: { status: "missing" } };
    if (adj.removedAt) return { save: false, result: { status: "already", adj } };
    adj.removedBy = by;
    adj.removedAt = Date.now();
    return { save: true, result: { status: "removed", adj } };
  });
  if (out.status === "removed") {
    await refreshBoard(c).catch((e) => console.error("[competitions] board refresh failed", e));
  }
  return out;
}

/** The Undo button on an adjustment's announcement. */
export async function undoAdjustment(i: CompInteraction, c: Competition, id: number): Promise<Handled> {
  if (!(await hasAnyRole(i, c.adminRoles))) {
    return ephemeral("Only moderators and admins can undo adjustments.");
  }
  const by = i.member!.user.id;
  return {
    response: { type: Response.DEFERRED_UPDATE },
    background: async () => {
      c = await withRoleNames(c);
      try {
        const out = await removeAdjustment(c, id, by);
        if (out.status === "missing") {
          await followUp(i, `There's no adjustment #${id} any more.`);
          return;
        }
        // Strike through the announcement (the message the button is on).
        await editOriginal(i, {
          content:
            `~~🛠️ <@${out.adj.by}> adjusted **${teamName(c, out.adj.team)}** by ` +
            `**${signed(out.adj.points)} pts** — ${out.adj.reason}~~\n` +
            `-# ${c.title} · adjustment #${id} · removed by <@${out.adj.removedBy}>`,
          components: [],
        });
      } catch (err) {
        console.error("[competitions] undo adjustment failed", err);
        await followUp(i, "Couldn't undo that adjustment. Please try again.").catch(() => {});
      }
    },
  };
}
