// Interaction handlers for team drop competitions (custom ids start "comp:").
// Same endpoint and 3-second rule as applications: slow work answers
// "deferred" and finishes in `background` (run via after()).
//
// Flow:
//   [Submit a drop] (panel)  -> must be in the window and hold exactly one team
//                               role; ephemeral boss dropdown (skipped if 1 boss)
//   boss picked              -> modal: item dropdown, 1 screenshot, note
//   modal submit             -> deferred; re-upload the screenshot (modal upload
//                               urls expire) to the submissions channel with
//                               [Approve] [Deny], record it as pending in R2
//   [Approve]                -> approver-only; mark approved, update the message,
//                               refresh the board message
//   [Deny]                   -> approver-only modal for an optional reason, then
//                               the same as approve
//   [Undo]                   -> back to pending (approve/deny buttons return)
//   (each decision also pings the submitter in a reply to their submission)
//
// Approvers = Administrator or any of the competition's approverRoles, and
// can't decide their own submission (Administrators can, for testing).
//
// Custom ids: comp:<action>:<competition>[:<arg>[:<submitter id>]]. The
// submitter id rides along so permission checks need no state read.

import { discordFetch, type DiscordFile } from "../../client";
import { GUILD_ID } from "../../applications/config";
import type { Handled } from "../../applications/interactions";
import { undoAdjustment } from "./commands";
import {
  type Attachment,
  type CompInteraction,
  COMPETITION_PREFIX,
  EPHEMERAL,
  GOLD,
  Response,
  cid,
  editOriginal,
  bossMenus,
  ephemeral,
  followUp,
  guildRoles,
  hasAnyRole,
  roleIdOf,
  isAdministrator,
  withRoleNames,
} from "./common";
import { competitionById } from "../registry";
import { showPoints, showPointsSection } from "./points";
import { type BountySlot, bountyAt, scheduleFor } from "./bounty";
import { bountyMultiplier, groupBonus, groupBonusLabel, isBountyTarget, itemOf, scoreOf } from "./score";
import { refreshBoard } from "./board";
import { updateState } from "./state";
import type { Boss, Competition, Submission, SubmissionStatus, Team } from "./types";

/** Bots can upload 10 MiB per message; leave headroom for the JSON part. */
const MAX_UPLOAD_BYTES = 9.5 * 1024 * 1024;

// ── Entry point ──────────────────────────────────────────────────────────────

export async function handleCompetitionInteraction(i: CompInteraction): Promise<Handled> {
  if (i.guild_id !== GUILD_ID || !i.member) {
    return ephemeral("Competitions only work inside the Fe Prestige server.");
  }
  const [action, compId, arg = "", submitter = ""] = (i.data?.custom_id ?? "")
    .slice(COMPETITION_PREFIX.length)
    .split(":");
  const c = competitionById(compId);
  if (!c) return ephemeral("This competition no longer exists.");

  switch (action) {
    case "start":
      return start(i, c);
    case "boss":
      return pickBoss(i, c, i.data?.values?.[0] ?? "");
    case "submit":
      return submit(i, c, arg);
    case "approve":
      return decide(i, c, arg, submitter, "approved");
    case "deny":
      return askDenyReason(i, c, arg, submitter);
    case "denied":
      return decide(i, c, arg, submitter, "denied", modalFields(i).reason?.value?.trim());
    case "undo":
      return decide(i, c, arg, submitter, "pending");
    case "points":
      return showPoints(c);
    case "pointsec":
      return showPointsSection(c, Number(arg));
    case "adjundo":
      return undoAdjustment(i, c, Number(arg));
  }
  return ephemeral("That button isn't recognised any more.");
}

// ── Submitting ───────────────────────────────────────────────────────────────

function windowProblem(c: Competition, now = Date.now()): string | null {
  const start = Date.parse(c.start);
  const end = Date.parse(c.end);
  if (now < start) return `**${c.title}** starts <t:${Math.floor(start / 1000)}:R>.`;
  if (now >= end) return `**${c.title}** has ended — submissions are closed.`;
  return null;
}

async function start(i: CompInteraction, c: Competition): Promise<Handled> {
  const closed = windowProblem(c);
  if (closed) return ephemeral(closed);
  const [team, bounty] = await Promise.all([teamOf(i, c), activeBounty(c)]);
  if (typeof team === "string") return ephemeral(team);

  // One boss: straight to the form.
  if (c.bosses.length === 1) return pickBoss(i, c, c.bosses[0].key, bounty);

  const option = (b: Boss) => ({
    label: b.name.slice(0, 100),
    value: b.key,
    description:
      `${b.items.length} item${b.items.length === 1 ? "" : "s"}` +
      (isBountyTarget(c, bounty, b.key)
        ? ` · 🎯 bounty ×${bountyMultiplier(c)}`
        : ""),
  });
  // A role mention renders the role's live name with no fetch on the click path.
  return ephemeral(`You're submitting for <@&${team.roleId}>. Which boss was the drop from?`, {
    components: bossMenus(c).map((menu, n) => ({
      type: 1,
      components: [
        {
          type: 3,
          // Distinct ids per menu; the handler only reads the picked value.
          custom_id: cid("boss", c.id, String(n)),
          placeholder: menu.placeholder,
          options: menu.bosses.map(option),
        },
      ],
    })),
  });
}


/** The bounty in effect now (only a hint in the dropdowns, so failures just hide the 🎯). */
async function activeBounty(c: Competition): Promise<BountySlot | undefined> {
  try {
    return bountyAt(c, await scheduleFor(c), Date.now());
  } catch (err) {
    console.error("[competitions] bounty schedule failed", err);
    return undefined;
  }
}

async function pickBoss(
  i: CompInteraction,
  c: Competition,
  bossKey: string,
  bounty?: BountySlot,
): Promise<Handled> {
  bounty ??= await activeBounty(c);
  const boss = c.bosses.find((b) => b.key === bossKey);
  if (!boss) return ephemeral("That boss isn't part of this competition any more.");
  return {
    response: {
      type: Response.MODAL,
      data: {
        custom_id: cid("submit", c.id, boss.key),
        title: `Submit a drop: ${boss.name}`.slice(0, 45),
        components: [
          {
            type: 18,
            label: "Item",
            component: {
              type: 3,
              custom_id: "item",
              placeholder: "What did you get?",
              options: boss.items.map((it) => ({
                label: it.name.slice(0, 100),
                value: it.key,
                description: isBountyTarget(c, bounty, boss.key)
                  ? `🎯 bounty: ${Math.round(it.points * bountyMultiplier(c))} points (${it.points} ×${bountyMultiplier(c)})`
                  : `${it.points} point${it.points === 1 ? "" : "s"}`,
              })),
            },
          },
          {
            type: 18,
            label: "Screenshot",
            description: "One image showing the drop (loot or chat message).",
            component: {
              type: 19,
              custom_id: "shots",
              min_values: 1,
              max_values: 1,
              file_types: ["image"],
            },
          },
          {
            type: 18,
            label: "Note (optional)",
            description: "Anything reviewers should know, e.g. who was in the raid.",
            component: { type: 4, custom_id: "note", style: 1, required: false, max_length: 200 },
          },
          // Modals allow 5 top-level components; this is the 5th.
          ...(groupBonus(c) > 0
            ? [
                {
                  type: 18,
                  label: `Group bonus (${groupBonusLabel(c)} points)`,
                  description: "Tick if at least one other clan member was in your group. Name them in the note.",
                  component: { type: 23, custom_id: "group" },
                },
              ]
            : []),
        ],
      },
    },
  };
}

function submit(i: CompInteraction, c: Competition, bossKey: string): Handled {
  const closed = windowProblem(c);
  if (closed) return ephemeral(closed);
  const fields = modalFields(i);
  const boss = c.bosses.find((b) => b.key === bossKey);
  const item = itemOf(c, bossKey, fields.item?.values?.[0] ?? "");
  if (!boss || !item) return ephemeral("That item isn't part of this competition any more.");
  const shotId = fields.shots?.values?.[0];
  const shot = shotId ? i.data?.resolved?.attachments?.[shotId] : undefined;
  if (!shot) return ephemeral("Please attach a screenshot of the drop.");
  if (!shot.content_type?.startsWith("image/")) return ephemeral("The screenshot must be an image.");
  if (shot.size > MAX_UPLOAD_BYTES) {
    return ephemeral("That screenshot is too big (max ~9 MB). Try a smaller one.");
  }
  const note = fields.note?.value?.trim() || undefined;
  const group = groupBonus(c) > 0 && fields.group?.checked === true;
  const member = i.member!;
  const userName = member.nick || member.user.global_name || member.user.username;

  return {
    response: { type: Response.DEFERRED_MESSAGE, data: { flags: EPHEMERAL } },
    background: async () => {
      let posted: { id: string; channel_id: string } | null = null;
      try {
        c = await withRoleNames(c);
        const team = await teamOf(i, c);
        if (typeof team === "string") {
          await editOriginal(i, { content: team });
          return;
        }

        const res = await fetch(shot.url);
        if (!res.ok) throw new Error(`screenshot download ${res.status}`);
        const file: DiscordFile = { name: `drop.${extOf(shot)}`, data: await res.blob() };

        const sub: Submission = {
          id: i.id,
          userId: member.user.id,
          userName,
          team: team.team.key,
          boss: boss.key,
          item: item.key,
          ...(note ? { note } : {}),
          ...(group ? { group: true } : {}),
          at: Date.now(),
          channelId: c.channels.submissions,
          messageId: "",
          status: "pending",
        };
        // Same rule the board uses (bounty active at sub.at), shown to reviewers.
        const score = scoreOf(c, await scheduleFor(c), sub);
        posted = await discordFetch<{ id: string; channel_id: string }>(
          `/channels/${c.channels.submissions}/messages`,
          {
            body: {
              ...statusParts(c, sub),
              embeds: [submissionEmbed(c, sub, score, await teamColor(team.roleId), file)],
              allowed_mentions: { parse: [] },
            },
            files: [file],
          },
        );
        sub.messageId = posted.id;
        await updateState(c.id, (s) => {
          s.submissions[sub.id] = sub;
          return { save: true, result: null };
        });

        await editOriginal(i, {
          content:
            `Submitted **${item.name}** (${score.points} pts${bonusText(score)}) ` +
            `for **${team.team.name}**. ` +
            "A reviewer will check it; once approved it counts on the board.",
        });
        await refreshBoard(c).catch((e) => console.error("[competitions] board refresh failed", e));
      } catch (err) {
        console.error("[competitions] submit failed", err);
        // Don't leave an approvable message behind with no record.
        if (posted) {
          await discordFetch(`/channels/${posted.channel_id}/messages/${posted.id}`, {
            method: "DELETE",
          }).catch(() => {});
        }
        await editOriginal(i, {
          content: "Sorry, something went wrong submitting that. Please try again in a minute.",
        }).catch((e) => console.error("[competitions] report failed", e));
      }
    },
  };
}

// ── Reviewing ────────────────────────────────────────────────────────────────

/** Why this member can't review this submission, or null if they can. */
async function reviewProblem(i: CompInteraction, c: Competition, submitterId: string) {
  if (isAdministrator(i)) return null;
  if (!(await hasAnyRole(i, c.approverRoles))) {
    return "Only moderators and team captains can review submissions.";
  }
  if (submitterId === i.member!.user.id) return "You can't review your own submission.";
  return null;
}

async function askDenyReason(
  i: CompInteraction,
  c: Competition,
  subId: string,
  submitter: string,
): Promise<Handled> {
  const problem = await reviewProblem(i, c, submitter);
  if (problem) return ephemeral(problem);
  return {
    response: {
      type: Response.MODAL,
      data: {
        custom_id: cid("denied", c.id, subId, submitter),
        title: "Deny submission",
        components: [
          {
            type: 18,
            label: "Reason (optional)",
            description: "Shown on the submission and sent to the player.",
            component: { type: 4, custom_id: "reason", style: 2, required: false, max_length: 300 },
          },
        ],
      },
    },
  };
}

const VERB: Record<SubmissionStatus, string> = {
  approved: "approved",
  denied: "denied",
  pending: "reopened",
};

async function decide(
  i: CompInteraction,
  c: Competition,
  subId: string,
  submitter: string,
  status: SubmissionStatus,
  reason?: string,
): Promise<Handled> {
  const problem = await reviewProblem(i, c, submitter);
  if (problem) return ephemeral(problem);
  const by = i.member!.user.id;

  return {
    response: { type: Response.DEFERRED_UPDATE },
    background: async () => {
      try {
        const out = await updateState(c.id, (s) => {
          const sub: Submission | undefined = s.submissions[subId];
          // Approve/deny only apply to pending ones and undo only to decided
          // ones, so double clicks / two reviewers at once are no-ops.
          if (!sub || (status === "pending") === (sub.status === "pending")) {
            return { save: false, result: { sub, changed: false } };
          }
          sub.status = status;
          sub.by = by;
          sub.decidedAt = Date.now();
          if (reason) sub.reason = reason;
          else delete sub.reason;
          return { save: true, result: { sub, changed: true } };
        });

        if (!out.sub) {
          await followUp(i, "I can't find that submission any more.");
          return;
        }
        // Always re-render, so a message that missed an earlier edit catches up.
        await discordFetch(`/channels/${out.sub.channelId}/messages/${out.sub.messageId}`, {
          method: "PATCH",
          body: { ...statusParts(c, out.sub), allowed_mentions: { parse: [] } },
        });
        if (!out.changed) {
          await followUp(
            i,
            `That submission is already ${out.sub.status}` +
              (out.sub.by ? ` (by <@${out.sub.by}>).` : "."),
          );
          return;
        }
        await refreshBoard(c);
        await notifySubmitter(c, out.sub);
      } catch (err) {
        console.error(`[competitions] ${VERB[status]} failed`, err);
        await followUp(i, "Something went wrong saving that. Please try again.").catch(() => {});
      }
    },
  };
}

/**
 * Pings the submitter about a decision with a reply to their submission
 * (message edits never notify, so the status line alone wouldn't reach them).
 * Only the submitter is pinged — not the reviewer, not via the reply. Discord
 * only delivers a mention to someone who can view the channel, so submitters
 * need View Channel on the submissions channel for this to reach them.
 * Best effort: a failed ping never fails the decision.
 */
async function notifySubmitter(c: Competition, sub: Submission) {
  const item = itemOf(c, sub.boss, sub.item);
  const what = `**${item?.name ?? sub.item}**`;
  const content =
    sub.status === "approved"
      ? `<@${sub.userId}> your ${what} was ✅ **approved** by <@${sub.by}>.`
      : sub.status === "denied"
        ? `<@${sub.userId}> your ${what} was ❌ **denied** by <@${sub.by}>` +
          (sub.reason ? `: ${sub.reason}` : ".")
        : `<@${sub.userId}> the decision on your ${what} was ↩️ **undone** by <@${sub.by}> — it's back in review.`;
  try {
    await discordFetch(`/channels/${sub.channelId}/messages`, {
      body: {
        content,
        message_reference: { message_id: sub.messageId, fail_if_not_exists: false },
        allowed_mentions: { users: [sub.userId], replied_user: false },
      },
    });
  } catch (err) {
    console.error("[competitions] submitter ping failed", err);
  }
}

// ── Messages ─────────────────────────────────────────────────────────────────

/** The parts of a submission message that change with its status (content + buttons). */
function statusParts(c: Competition, sub: Submission) {
  const id = (action: string) => cid(action, c.id, sub.id, sub.userId);
  const status =
    sub.status === "pending"
      ? "🟡 **Pending review**"
      : sub.status === "approved"
        ? `✅ **Approved** by <@${sub.by}>`
        : `❌ **Denied** by <@${sub.by}>${sub.reason ? ` — ${sub.reason}` : ""}`;
  const buttons =
    sub.status === "pending"
      ? [
          { type: 2, style: 3, label: "Approve", custom_id: id("approve") },
          { type: 2, style: 4, label: "Deny", custom_id: id("deny") },
        ]
      : [{ type: 2, style: 2, label: "Undo", custom_id: id("undo") }];
  return { content: status, components: [{ type: 1, components: buttons }] };
}

/** The static part of a submission message (its status lives in `content`). */
function submissionEmbed(
  c: Competition,
  sub: Submission,
  score: ReturnType<typeof scoreOf>,
  color: number | undefined,
  file: DiscordFile,
) {
  const boss = c.bosses.find((b) => b.key === sub.boss);
  const item = itemOf(c, sub.boss, sub.item);
  const team = c.teams.find((t) => t.key === sub.team);
  return {
    title:
      `${item?.name ?? sub.item} — ${score.points} pts` +
      (score.bounty || score.group
        ? ` (${score.base} base` +
          (score.bounty ? ` · 🎯 ×${bountyMultiplier(c)} bounty` : "") +
          (score.group ? ` · 👥 ${groupBonusLabel(c)} group` : "") +
          ")"
        : ""),
    color: color || GOLD,
    author: { name: `${sub.userName} · ${team?.name ?? sub.team}` },
    description:
      `**${boss?.name ?? sub.boss}** · submitted by <@${sub.userId}>` +
      (sub.note ? `\n> ${sub.note.replace(/\n/g, " ")}` : ""),
    image: { url: `attachment://${file.name}` },
    footer: { text: c.title },
    timestamp: new Date(sub.at).toISOString(),
  };
}

// ── Helpers ──────────────────────────────────────────────────────────────────

/** " with the 🎯 bounty and 👥 group bonus" etc., for the submitter's confirmation. */
function bonusText(score: { bounty: boolean; group: boolean }) {
  const parts = [score.bounty && "🎯 bounty", score.group && "👥 group bonus"].filter(Boolean);
  return parts.length ? ` with the ${parts.join(" and ")}` : "";
}

/** The team role's colour for the submission embed (best effort; cached roles). */
async function teamColor(roleId: string): Promise<number | undefined> {
  try {
    return (await guildRoles()).find((r) => r.id === roleId)?.color || undefined;
  } catch {
    return undefined;
  }
}

/**
 * The member's team (by role), or a message explaining why they have none.
 * Reads the member's roles from the interaction, so with role ids in the config
 * this makes no Discord call.
 */
async function teamOf(i: CompInteraction, c: Competition): Promise<{ team: Team; roleId: string } | string> {
  const held = new Set(i.member!.roles);
  const resolved = await Promise.all(
    c.teams.map(async (team) => ({ team, roleId: (await roleIdOf(team.role)) ?? "" })),
  );
  const mine = resolved.filter((t) => t.roleId && held.has(t.roleId));
  if (mine.length === 1) return mine[0];
  if (mine.length === 0) {
    return `You're not on a team for **${c.title}** yet — ask staff to give you a team role.`;
  }
  return `You have more than one team role (${mine.map((t) => `<@&${t.roleId}>`).join(", ")}). Ask staff to fix that first.`;
}

interface ModalField {
  value?: string;
  values?: string[];
  /** A Checkbox (type 23) — its `value` is a boolean. */
  checked?: boolean;
}

/** custom_id -> {value | values | checked} from a modal submit (Label-wrapped or action rows). */
function modalFields(i: CompInteraction): Record<string, ModalField> {
  const out: Record<string, ModalField> = {};
  const walk = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    const n = node as {
      custom_id?: unknown;
      value?: unknown;
      values?: unknown;
      component?: unknown;
      components?: unknown;
    };
    if (typeof n.custom_id === "string") {
      out[n.custom_id] = {
        ...(typeof n.value === "string" ? { value: n.value } : {}),
        ...(typeof n.value === "boolean" ? { checked: n.value } : {}),
        ...(Array.isArray(n.values) ? { values: n.values.map(String) } : {}),
      };
    }
    if (n.component) walk(n.component);
    if (Array.isArray(n.components)) n.components.forEach(walk);
  };
  (i.data?.components ?? []).forEach(walk);
  return out;
}

function extOf(a: Attachment): string {
  const fromName = a.filename.match(/\.([a-z0-9]{1,5})$/i)?.[1]?.toLowerCase();
  if (fromName) return fromName;
  return a.content_type?.split("/")[1]?.replace(/[^a-z0-9]/gi, "") || "png";
}
