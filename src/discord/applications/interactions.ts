// Interaction handlers for clan applications. Discord POSTs each button click /
// modal submit to /api/discord/interactions; we must answer within 3 seconds,
// so anything slower (creating channels, moving them) answers with a
// "deferred" response and finishes in `background`, which the route runs via
// `after()` and then reports back by editing the original response.
//
// Flow:
//   [Apply] (panel)          -> modal with QUESTIONS (or "you already have one")
//   modal submit             -> deferred; create application-<user> under the
//                               applications category (copying its permissions
//                               + the applicant), ping the roles it grants
//                               View Channel, post answers + calculator link,
//                               and set their server nickname to the RSN answer
//   [Close application]      -> staff-only ephemeral confirm
//   [Yes, close]             -> move to the newest application archive (synced
//                               to its permissions, so the applicant loses access)
//   /application add|remove|close  (staff, inside an application channel)
//
// "Staff" = Administrator, or a role the channel grants View Channel (i.e.
// whoever the applications category lets see applications — @applications).
//
// No state is stored anywhere: the channel is the record, custom_ids carry the
// applicant id, and the calculator link is a signed token.

import { discordFetch } from "../client";
import {
  APPLICATIONS_CATEGORY_ID,
  APPLY_CHANNEL_ID,
  ARCHIVE_CATEGORY_LIMIT,
  ARCHIVE_CATEGORY_PATTERN,
  CLAN_MEMBER_ROLE_NAME,
  GUILD_ID,
  QUESTIONS,
  RANK_REQUEST_ROLE_IDS,
  RANKING_CHANNEL_ID,
  SITE_URL,
  questionText,
} from "./config";
import { rankingConfig } from "../../ranking/config";
import { normalizeRsn } from "../../ranking/temple";
import { signLink } from "./token";
import { competitionCommands } from "../events/competition/commands";

// ── Discord shapes (minimal, local — same convention as src/discord/types.ts) ─

export interface Interaction {
  type: number;
  id: string;
  token: string;
  application_id: string;
  guild_id?: string;
  channel_id?: string;
  member?: {
    user: DiscordUser;
    /** Server nickname (members often set it to their RSN). */
    nick?: string | null;
    roles: string[];
    /** The member's computed permissions in this channel (decimal string). */
    permissions: string;
  };
  user?: DiscordUser;
  data?: {
    custom_id?: string;
    components?: unknown[];
    /** Slash commands. */
    name?: string;
    options?: CommandOption[];
  };
}

interface CommandOption {
  name: string;
  type: number;
  value?: string | number | boolean;
  options?: CommandOption[];
}

interface DiscordUser {
  id: string;
  username: string;
  global_name?: string | null;
}

interface Overwrite {
  id: string;
  type: 0 | 1; // 0 = role, 1 = member
  allow: string;
  deny: string;
}

interface Channel {
  id: string;
  type: number;
  name: string;
  parent_id?: string | null;
  topic?: string | null;
  permission_overwrites?: Overwrite[];
}

export const InteractionType = {
  PING: 1,
  COMMAND: 2,
  COMPONENT: 3,
  MODAL_SUBMIT: 5,
} as const;

const Response = {
  PONG: 1,
  MESSAGE: 4,
  DEFERRED_MESSAGE: 5,
  UPDATE_MESSAGE: 7,
  MODAL: 9,
} as const;

const EPHEMERAL = 1 << 6;
const CATEGORY = 4;

const Perm = {
  ADMINISTRATOR: BigInt(1 << 3),
  ADD_REACTIONS: BigInt(1 << 6),
  VIEW_CHANNEL: BigInt(1 << 10),
  SEND_MESSAGES: BigInt(1 << 11),
  EMBED_LINKS: BigInt(1 << 14),
  ATTACH_FILES: BigInt(1 << 15),
  READ_MESSAGE_HISTORY: BigInt(1 << 16),
};

const APPLICANT_ALLOW =
  Perm.VIEW_CHANNEL |
  Perm.SEND_MESSAGES |
  Perm.READ_MESSAGE_HISTORY |
  Perm.ATTACH_FILES |
  Perm.EMBED_LINKS |
  Perm.ADD_REACTIONS;

/** What Tickets v2 granted staff roles in its channels (view, send, manage messages…). */
const STAFF_ALLOW = BigInt("70508331129920");

const GOLD = 0xc9a34e;

const ID = {
  start: "apply:start",
  rank: "rank:start",
  submit: "apply:submit",
  close: "apply:close:", // + applicant id
  closeConfirm: "apply:close-confirm:", // + applicant id
} as const;

export interface Handled {
  /** Sent to Discord as the HTTP response (within 3s). */
  response: object;
  /** Slow follow-up work, run after the response is sent. */
  background?: () => Promise<void>;
}

const ephemeral = (content: string, extra: object = {}): Handled => ({
  response: {
    type: Response.MESSAGE,
    data: { content, flags: EPHEMERAL, allowed_mentions: { parse: [] }, ...extra },
  },
});

// ── Entry point ──────────────────────────────────────────────────────────────

export async function handleInteraction(i: Interaction): Promise<Handled> {
  if (i.type === InteractionType.PING) return { response: { type: Response.PONG } };
  if (i.guild_id !== GUILD_ID || !i.member) {
    return ephemeral("Applications only work inside the Fe Prestige server.");
  }

  if (i.type === InteractionType.COMMAND && i.data?.name === COMMAND_NAME) {
    return handleCommand(i);
  }

  const id = i.data?.custom_id ?? "";
  if (i.type === InteractionType.COMPONENT) {
    if (id === ID.start) return startApplication(i);
    if (id === ID.rank) return startRankRequest(i);
    // The ids carry the applicant id (unused now; kept so posted buttons match).
    if (id.startsWith(ID.closeConfirm)) return confirmClose(i);
    if (id.startsWith(ID.close)) return askToClose(i);
  }
  if (i.type === InteractionType.MODAL_SUBMIT && id === ID.submit) {
    return submitApplication(i);
  }
  return ephemeral("That button isn't recognised any more.");
}

// ── Requests: applications + rank requests ──────────────────────────────────
//
// Both open a private channel under the applications category with the same
// permissions, ping and calculator link; an application also carries the
// form answers. The channel topic records the kind and the member.

type Kind = "application" | "rank";

const KIND = {
  application: {
    channel: "application",
    topic: "Application from <@",
    noun: "application",
    ping: "New application from",
    /** null = ping (and rely on) the roles the category grants View Channel. */
    roles: null,
  },
  rank: {
    channel: "rank",
    topic: "Rank request from <@",
    noun: "rank request",
    ping: "New rank request from",
    roles: RANK_REQUEST_ROLE_IDS,
  },
} as const;

async function startApplication(i: Interaction): Promise<Handled> {
  // Best-effort early check so people don't fill the form for nothing; the
  // submit path checks again (authoritatively) before creating anything.
  try {
    const existing = openRequestFor(await guildChannels(), i.member!.user.id, "application");
    if (existing) {
      return ephemeral(`You already have an open application: <#${existing.id}>`);
    }
  } catch (err) {
    console.error("[applications] pre-check failed", err);
  }

  return {
    response: {
      type: Response.MODAL,
      data: {
        custom_id: ID.submit,
        title: "Apply to Prestige",
        // Label components (type 18) hold the short heading + full question;
        // the classic text-input `label` is capped at 45 chars.
        components: QUESTIONS.map((q) => ({
          type: 18,
          label: q.label,
          ...(q.description ? { description: q.description } : {}),
          component: {
            type: 4,
            custom_id: q.id,
            style: q.style === "short" ? 1 : 2,
            required: q.required,
            max_length: q.maxLength,
          },
        })),
      },
    },
  };
}

function submitApplication(i: Interaction): Handled {
  const user = i.member!.user;
  const answers = modalValues(i.data?.components ?? []);
  return {
    response: { type: Response.DEFERRED_MESSAGE, data: { flags: EPHEMERAL } },
    background: () =>
      openRequest(i, "application", {
        rsn: (answers.rsn ?? "").trim(),
        setNick: true,
        embeds: answerEmbeds(answers, user.global_name || user.username),
        onFailure: async () => {
          // Hand their answers back so a failure doesn't cost them the typing.
          const [firstChunk, ...rest] = chunkEmbeds(answerEmbeds(answers));
          await editOriginal(i, {
            content:
              "Sorry, something went wrong opening your application. Please try " +
              "again in a minute, or message a staff member. Your answers are below " +
              "so you can copy them.",
            embeds: firstChunk,
          });
          for (const embeds of rest) {
            await discordFetch(`/webhooks/${i.application_id}/${i.token}`, {
              body: { flags: EPHEMERAL, embeds, allowed_mentions: { parse: [] } },
            });
          }
        },
      }),
  };
}

/** Existing members asking to be re-ranked: no questions, straight to a channel. */
function startRankRequest(i: Interaction): Handled {
  const member = i.member!;
  return {
    response: { type: Response.DEFERRED_MESSAGE, data: { flags: EPHEMERAL } },
    background: () =>
      openRequest(i, "rank", {
        // Server nicknames are usually the RSN; it's only a pre-fill hint.
        rsn: normalizeRsn(member.nick ?? member.user.global_name ?? "") ?? "",
        embeds: [
          {
            title: "Rank request",
            color: GOLD,
            author: { name: member.user.global_name || member.user.username },
          },
        ],
        onFailure: () =>
          editOriginal(i, {
            content:
              "Sorry, something went wrong opening your rank request. Please try " +
              "again in a minute, or message a staff member.",
          }),
      }),
  };
}

/**
 * Creates the private channel (copying the applications category's
 * permissions + the member), pings the roles the category grants View
 * Channel, posts `embeds` + the calculator step + buttons, and reports back on
 * the deferred ephemeral response.
 */
async function openRequest(
  i: Interaction,
  kind: Kind,
  opts: {
    rsn: string;
    embeds: Embed[];
    onFailure: () => Promise<unknown>;
    /** Rename the member to `rsn` once the channel is open (applications). */
    setNick?: boolean;
  },
) {
  const user = i.member!.user;
  const k = KIND[kind];
  try {
    const channels = await guildChannels();
    const existing = openRequestFor(channels, user.id, kind);
    if (existing) {
      await editOriginal(i, { content: `You already have an open ${k.noun}: <#${existing.id}>` });
      return;
    }
    const category = channels.find((c) => c.id === APPLICATIONS_CATEGORY_ID);
    if (!category) throw new Error("applications category not found");

    // Kinds with their own roles (rank requests) add them on top of the
    // category's permissions and ping only them.
    const extraRoles: readonly string[] = k.roles ?? [];
    const categoryOverwrites = [
      ...(category.permission_overwrites ?? []).filter((o) => !extraRoles.includes(o.id)),
      ...extraRoles.map((id) => ({
        id,
        type: 0 as const,
        allow: STAFF_ALLOW.toString(),
        deny: "0",
      })),
    ];
    const pingRoles = k.roles
      ? [...k.roles]
      : categoryOverwrites
          .filter(
            (o) =>
              o.type === 0 &&
              o.id !== GUILD_ID &&
              (BigInt(o.allow) & Perm.VIEW_CHANNEL) !== BigInt(0),
          )
          .map((o) => o.id);

    const channel = await discordFetch<Channel>(`/guilds/${GUILD_ID}/channels`, {
      body: {
        name: `${k.channel}-${user.username}`,
        type: 0,
        parent_id: APPLICATIONS_CATEGORY_ID,
        topic: `${k.topic}${user.id}>${opts.rsn ? ` (RSN: ${opts.rsn})` : ""}`,
        permission_overwrites: [
          ...categoryOverwrites.filter((o) => o.id !== user.id),
          { id: user.id, type: 1, allow: APPLICANT_ALLOW.toString(), deny: "0" },
        ],
      },
    });

    const token = await signLink({
      c: channel.id,
      u: user.id,
      r: opts.rsn,
      ...(kind === "rank" ? { k: "rank" as const } : {}),
    });
    const url = `${SITE_URL}/rank-calculator?app=${encodeURIComponent(token)}`;

    // Long answers can exceed one message's 6000-char embed budget, so this
    // may be several messages: ping on the first, buttons on the last.
    const chunks = chunkEmbeds([
      ...opts.embeds,
      {
        title: kind === "rank" ? "Use the rank calculator" : "Next step: rank calculator",
        color: GOLD,
        description:
          "**First, refresh your profile on [TempleOSRS](https://templeosrs.com) " +
          "and wait about 5 minutes for it to sync** — the calculator reads " +
          "Temple, so this gets you the most up-to-date rank.\n\n" +
          `<@${user.id}>, then open the rank calculator below. Check your stats pulled ` +
          "through, tick anything it can't verify (CA tier, pets, etc.), then press " +
          `**Send to my ${k.noun}**. Your result is posted here for staff to ` +
          "review — be ready to show screenshots of anything you ticked.",
      },
    ]);
    for (const [n, embeds] of chunks.entries()) {
      const first = n === 0;
      const last = n === chunks.length - 1;
      await discordFetch(`/channels/${channel.id}/messages`, {
        body: {
          ...(first
            ? {
                content: `${pingRoles.map((r) => `<@&${r}>`).join(" ")} ${k.ping} <@${user.id}>`.trim(),
                allowed_mentions: { roles: pingRoles, users: [user.id] },
              }
            : { allowed_mentions: { parse: [] } }),
          embeds,
          ...(last ? { components: requestButtons(url, user.id) } : {}),
        },
      });
    }

    if (opts.setNick) await setNickname(i, opts.rsn, channel.id);

    await editOriginal(i, {
      content: `Your ${k.noun} is open: <#${channel.id}> — head there for the next step.`,
    });
  } catch (err) {
    console.error(`[applications] create ${kind} failed`, err);
    await opts.onFailure().catch((e) => console.error("[applications] report failed", e));
  }
}

/**
 * Sets the applicant's server nickname to the RSN they gave, so staff and the
 * rank tools see their in-game name. Best effort: Discord refuses for the
 * server owner and for anyone whose top role is above the bot's, so a failure
 * only leaves a note in the channel and never fails the application.
 */
async function setNickname(i: Interaction, rsn: string, channelId: string) {
  // Same cleanup as the calculator (underscores -> spaces, valid RSN chars),
  // falling back to the raw answer so an odd name still gets applied.
  const nick = (normalizeRsn(rsn) ?? rsn.trim()).slice(0, 32);
  const member = i.member!;
  if (!nick || member.nick === nick) return;
  try {
    await discordFetch(`/guilds/${GUILD_ID}/members/${member.user.id}`, {
      method: "PATCH",
      body: { nick },
    });
  } catch (err) {
    console.error("[applications] set nickname failed", err);
    await discordFetch(`/channels/${channelId}/messages`, {
      body: {
        content: `-# Couldn't change <@${member.user.id}>'s nickname to **${nick}** — please set it by hand.`,
        allowed_mentions: { parse: [] },
      },
    }).catch(() => {});
  }
}

// ── Close ────────────────────────────────────────────────────────────────────

const NOT_STAFF = "Only the applications team can do that.";

async function askToClose(i: Interaction): Promise<Handled> {
  if (!isStaff(i, await channelOf(i))) return ephemeral(NOT_STAFF);
  return ephemeral("Close this channel? It'll be moved to the archive and the member will lose access.", {
    components: [
      {
        type: 1,
        components: [
          { type: 2, style: 4, label: "Yes, close it", custom_id: ID.closeConfirm },
        ],
      },
    ],
  });
}

async function confirmClose(i: Interaction): Promise<Handled> {
  if (!isStaff(i, await channelOf(i))) return ephemeral(NOT_STAFF);
  return {
    // Replace the ephemeral confirm in place.
    response: {
      type: Response.UPDATE_MESSAGE,
      data: { content: "Closing…", components: [] },
    },
    background: () => closeInBackground(i, { publicResponse: false }),
  };
}

/**
 * Moves the channel to the archive and announces it. A slash command's
 * deferred response is public, so it becomes the announcement; the button's
 * is an ephemeral confirm, so we post to the channel and just update that.
 */
async function closeInBackground(i: Interaction, { publicResponse }: { publicResponse: boolean }) {
  const channelId = i.channel_id!;
  try {
    const archive = await archiveCategory(await guildChannels());
    await discordFetch(`/channels/${channelId}`, {
      method: "PATCH",
      // Copy the archive's permissions explicitly: Modify Channel ignores
      // `lock_permissions` (it only works on the channel-positions endpoint),
      // which left some closed channels visible to the member/@applications.
      body: { parent_id: archive.id, permission_overwrites: archive.permission_overwrites ?? [] },
    });
    const notice = `Closed by <@${i.member!.user.id}> and moved to **${archive.name}**.`;
    if (publicResponse) {
      await editOriginal(i, { content: notice });
    } else {
      await discordFetch(`/channels/${channelId}/messages`, {
        body: { content: notice, allowed_mentions: { parse: [] } },
      });
      await editOriginal(i, { content: `Closed — moved to **${archive.name}**.` });
    }
  } catch (err) {
    console.error("[applications] close failed", err);
    await editOriginal(i, {
      content: "Couldn't close this application. Try again, or move the channel by hand.",
    }).catch((e) => console.error("[applications] report failed", e));
  }
}

// ── Slash commands ───────────────────────────────────────────────────────────

export const COMMAND_NAME = "application";

/** Registered (guild-scoped) via POST /api/discord/applications?action=commands. */
// /application rank: grouped here (not /rank) because another bot already owns /rank.
const RANK_SUBCOMMAND = {
        type: 1,
        name: "rank",
        description: "Give a member a clan rank role (creates the role if it doesn't exist)",
        options: [
          {
            type: 3,
            name: "rank",
            description: "The rank to give",
            required: true,
            // Discord allows up to 25 choices; the config has far fewer ranks.
            choices: rankingConfig.ranks.slice(0, 25).map((r) => ({ name: r.name, value: r.key })),
          },
          {
            type: 6,
            name: "user",
            description: "Who to rank (defaults to whoever opened this channel)",
          },
        ],
};

export const COMMANDS = [
  {
    name: COMMAND_NAME,
    description: "Applications and rank requests",
    type: 1,
    options: [
      {
        type: 1,
        name: "add",
        description: "Give someone access to this application",
        options: [{ type: 6, name: "user", description: "Who to add", required: true }],
      },
      {
        type: 1,
        name: "remove",
        description: "Remove someone's access to this application",
        options: [{ type: 6, name: "user", description: "Who to remove", required: true }],
      },
      {
        type: 1,
        name: "close",
        description: "Close this application and move it to the archive",
      },
      RANK_SUBCOMMAND,
    ],
  },
];

async function handleCommand(i: Interaction): Promise<Handled> {
  const sub = i.data?.options?.[0];
  // Has its own permission check and works outside request channels.
  if (sub?.name === "rank") return handleRankCommand(i);
  const channel = await channelOf(i);
  if (channel.parent_id !== APPLICATIONS_CATEGORY_ID) {
    return ephemeral("Use this inside an open application channel.");
  }
  if (!isStaff(i, channel)) return ephemeral(NOT_STAFF);

  if (sub?.name === "close") {
    // Deliberate command, so no confirm step; the result is posted publicly.
    return {
      response: { type: Response.DEFERRED_MESSAGE },
      background: () => closeInBackground(i, { publicResponse: true }),
    };
  }

  const userId = String(sub?.options?.find((o) => o.name === "user")?.value ?? "");
  if (!userId) return ephemeral("Pick a user.");
  const staff = i.member!.user.id;

  if (sub?.name === "add") {
    await discordFetch(`/channels/${channel.id}/permissions/${userId}`, {
      method: "PUT",
      body: { type: 1, allow: APPLICANT_ALLOW.toString(), deny: "0" },
    });
    return {
      response: {
        type: Response.MESSAGE,
        data: {
          content: `<@${staff}> added <@${userId}> to this application.`,
          allowed_mentions: { users: [userId] },
        },
      },
    };
  }

  if (sub?.name === "remove") {
    if (userId === applicantOf(channel)) {
      return ephemeral("That's the applicant — use `/application close` instead.");
    }
    if (!channel.permission_overwrites?.some((o) => o.type === 1 && o.id === userId)) {
      return ephemeral(`<@${userId}> hasn't been added to this application.`);
    }
    await discordFetch(`/channels/${channel.id}/permissions/${userId}`, {
      method: "DELETE",
    });
    return {
      response: {
        type: Response.MESSAGE,
        data: {
          content: `<@${staff}> removed <@${userId}> from this application.`,
          allowed_mentions: { parse: [] },
        },
      },
    };
  }

  return ephemeral("Unknown command.");
}

// ── /application rank ────────────────────────────────────────────────────────

/** Administrator, or one of the rank-request roles (Moderator, Co-Owner, Staff). */
function canAssignRanks(i: Interaction): boolean {
  const member = i.member!;
  if ((BigInt(member.permissions) & Perm.ADMINISTRATOR) !== BigInt(0)) return true;
  return member.roles.some((r) => RANK_REQUEST_ROLE_IDS.includes(r));
}

interface Role {
  id: string;
  name: string;
  managed?: boolean;
}

/** Finds a role by name (case-insensitive, ignoring bot-managed roles). */
const roleNamed = (roles: Role[], name: string) =>
  roles.find((r) => !r.managed && r.name.toLowerCase() === name.toLowerCase());

/** The role with this name, creating it (no permissions) if it doesn't exist. */
async function ensureRole(roles: Role[], name: string): Promise<{ role: Role; created: boolean }> {
  const existing = roleNamed(roles, name);
  if (existing) return { role: existing, created: false };
  const role = await discordFetch<Role>(`/guilds/${GUILD_ID}/roles`, {
    body: { name, permissions: "0", mentionable: false, hoist: false },
  });
  roles.push(role);
  return { role, created: true };
}

/**
 * Sets a member's clan rank role: the Discord role named like the config rank
 * (matched case-insensitively, created if missing), removing any other rank
 * role they hold so ranks stay exclusive. Also gives the Clan Member role
 * (created if missing), which every ranked member holds.
 */
async function handleRankCommand(i: Interaction): Promise<Handled> {
  const sub = i.data!.options![0];
  if (!canAssignRanks(i)) {
    return ephemeral("Only Moderators, Co-Owners and Staff can assign ranks.");
  }

  const rankKey = String(sub.options?.find((o) => o.name === "rank")?.value ?? "");
  const rank = rankingConfig.ranks.find((r) => r.key === rankKey);
  if (!rank) return ephemeral("Unknown rank.");

  let userId = String(sub.options?.find((o) => o.name === "user")?.value ?? "");
  if (!userId) {
    const channel = await channelOf(i);
    userId = applicantOf(channel) ?? "";
    if (!userId) {
      return ephemeral("Pick a user (this isn't a rank request or application channel).");
    }
  }

  return {
    response: { type: Response.DEFERRED_MESSAGE },
    background: async () => {
      try {
        const roles = await discordFetch<Role[]>(`/guilds/${GUILD_ID}/roles`);
        const { role, created } = await ensureRole(roles, rank.name);
        const clan = await ensureRole(roles, CLAN_MEMBER_ROLE_NAME);

        const member = await discordFetch<{ roles: string[] }>(
          `/guilds/${GUILD_ID}/members/${userId}`,
        );
        const otherRankRoles = rankingConfig.ranks
          .filter((r) => r.key !== rank.key)
          .map((r) => roleNamed(roles, r.name))
          .filter((r): r is Role => Boolean(r) && member.roles.includes(r!.id));

        for (const old of otherRankRoles) {
          await discordFetch(`/guilds/${GUILD_ID}/members/${userId}/roles/${old.id}`, {
            method: "DELETE",
          });
        }
        for (const add of [role, clan.role]) {
          if (!member.roles.includes(add.id)) {
            await discordFetch(`/guilds/${GUILD_ID}/members/${userId}/roles/${add.id}`, {
              method: "PUT",
            });
          }
        }

        const removed = otherRankRoles.length
          ? ` (removed ${otherRankRoles.map((r) => `**${r.name}**`).join(", ")})`
          : "";
        const createdNames = [created && rank.name, clan.created && clan.role.name].filter(Boolean);
        await editOriginal(i, {
          content:
            `<@${i.member!.user.id}> ranked <@${userId}> as **${rank.name}**${removed}.` +
            (createdNames.length
              ? `\nCreated the ${createdNames.map((n) => `**${n}**`).join(" and ")} role` +
                `${createdNames.length > 1 ? "s" : ""} — staff can recolour or move ` +
                `${createdNames.length > 1 ? "them" : "it"}.`
              : ""),
          allowed_mentions: { users: [userId] },
        });
      } catch (err) {
        console.error("[rank accept] failed", err);
        await editOriginal(i, {
          content: `Couldn't assign **${rank.name}**. Check the member is still in the server and try again.`,
        }).catch((e) => console.error("[rank accept] report failed", e));
      }
    },
  };
}

/**
 * Gives the Clan Member role (created if missing) to every member holding a
 * rank role but not it yet. Batched — the free tier caps a request at 50
 * subrequests — so re-run until `remaining` is 0. Never removes the role.
 * Listing members needs the bot's Server Members privileged intent.
 */
export async function syncClanMemberRole(dryRun: boolean, limit = 40) {
  const roles = await discordFetch<Role[]>(`/guilds/${GUILD_ID}/roles`);
  const rankRoleIds = new Set(
    rankingConfig.ranks.map((r) => roleNamed(roles, r.name)?.id).filter(Boolean),
  );
  const existing = roleNamed(roles, CLAN_MEMBER_ROLE_NAME);

  type Member = { user: { id: string; username: string }; roles: string[] };
  const members: Member[] = [];
  for (let after = "0"; ; ) {
    const page = await discordFetch<Member[]>(
      `/guilds/${GUILD_ID}/members?limit=1000&after=${after}`,
    );
    members.push(...page);
    if (page.length < 1000) break;
    after = page[page.length - 1].user.id;
  }

  const missing = members.filter(
    (m) => m.roles.some((r) => rankRoleIds.has(r)) && !(existing && m.roles.includes(existing.id)),
  );
  const batch = missing.slice(0, limit);
  let created = false;
  if (!dryRun && batch.length > 0) {
    const clan = await ensureRole(roles, CLAN_MEMBER_ROLE_NAME);
    created = clan.created;
    for (const m of batch) {
      await discordFetch(`/guilds/${GUILD_ID}/members/${m.user.id}/roles/${clan.role.id}`, {
        method: "PUT",
      });
    }
  }
  return {
    dryRun,
    roleExists: Boolean(existing) || created,
    created,
    ranked: members.filter((m) => m.roles.some((r) => rankRoleIds.has(r))).length,
    [dryRun ? "wouldAdd" : "added"]: batch.map((m) => m.user.username),
    remaining: missing.length - (dryRun ? 0 : batch.length),
  };
}

/**
 * Staff = Administrator, or holds a role this channel's overwrites grant View
 * Channel to (whoever the category lets see applications — @applications).
 * Applicants only ever get a member overwrite, so they never pass; staff can
 * close their own (test) application.
 */
function isStaff(i: Interaction, channel: Channel): boolean {
  const member = i.member!;
  if ((BigInt(member.permissions) & Perm.ADMINISTRATOR) !== BigInt(0)) return true;
  const roles = new Set(member.roles);
  return (channel.permission_overwrites ?? []).some(
    (o) =>
      o.type === 0 &&
      o.id !== GUILD_ID &&
      roles.has(o.id) &&
      (BigInt(o.allow) & Perm.VIEW_CHANNEL) !== BigInt(0),
  );
}

const channelOf = (i: Interaction) => discordFetch<Channel>(`/channels/${i.channel_id}`);

/** Member id from our channel topic (null for older Tickets v2 channels). */
function applicantOf(channel: Channel): string | null {
  return channel.topic?.match(/^(?:Application|Rank request) from <@([^>]+)>/)?.[1] ?? null;
}

/**
 * Re-syncs every channel in an archive category to that category's
 * permissions (so only the archive's roles — Moderator/Staff — can see it).
 * Fixes channels closed before the close fix, or dragged in by hand (Discord
 * keeps a moved channel's permissions). `dryRun` only reports.
 */
export async function resyncArchives(dryRun: boolean) {
  const channels = await guildChannels();
  const key = (o: Overwrite[] = []) =>
    JSON.stringify(
      o.map((x) => [x.id, x.type, x.allow, x.deny]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    );
  const fixed: { channel: string; category: string }[] = [];
  for (const cat of channels.filter(
    (c) => c.type === CATEGORY && ARCHIVE_CATEGORY_PATTERN.test(c.name),
  )) {
    for (const ch of channels.filter((c) => c.parent_id === cat.id)) {
      if (key(ch.permission_overwrites) === key(cat.permission_overwrites)) continue;
      fixed.push({ channel: ch.name, category: cat.name });
      if (!dryRun) {
        await discordFetch(`/channels/${ch.id}`, {
          method: "PATCH",
          body: { permission_overwrites: cat.permission_overwrites ?? [] },
        });
      }
    }
  }
  return { dryRun, count: fixed.length, channels: fixed };
}

/**
 * The newest archive category with room, or a new "application archive N+1"
 * (copying the newest archive's permissions) when it's full or none exist.
 */
async function archiveCategory(channels: Channel[]): Promise<Channel> {
  const archives = channels
    .filter((c) => c.type === CATEGORY && ARCHIVE_CATEGORY_PATTERN.test(c.name))
    .map((c) => ({ c, n: Number(c.name.match(ARCHIVE_CATEGORY_PATTERN)![1]) }))
    .sort((a, b) => b.n - a.n);
  const newest = archives[0];
  if (
    newest &&
    channels.filter((c) => c.parent_id === newest.c.id).length < ARCHIVE_CATEGORY_LIMIT
  ) {
    return newest.c;
  }
  return discordFetch<Channel>(`/guilds/${GUILD_ID}/channels`, {
    body: {
      name: `application archive ${(newest?.n ?? 0) + 1}`,
      type: CATEGORY,
      permission_overwrites: newest?.c.permission_overwrites ?? [
        // No archive to copy: hide from everyone (admins still see it).
        { id: GUILD_ID, type: 0, allow: "0", deny: Perm.VIEW_CHANNEL.toString() },
      ],
    },
  });
}

// ── Helpers ──────────────────────────────────────────────────────────────────

const guildChannels = () => discordFetch<Channel[]>(`/guilds/${GUILD_ID}/channels`);

/**
 * The member's open request of this kind, if any: a channel in the category
 * whose topic names them. Older Tickets v2 application channels have no such
 * topic, so for applications a member overwrite counts too. Staff adding
 * someone to a channel doesn't make it theirs.
 */
function openRequestFor(channels: Channel[], userId: string, kind: Kind): Channel | undefined {
  const ours = (c: Channel) =>
    Object.values(KIND).some((k) => c.topic?.startsWith(k.topic));
  return channels.find((c) => {
    if (c.parent_id !== APPLICATIONS_CATEGORY_ID) return false;
    if (ours(c)) return c.topic!.startsWith(`${KIND[kind].topic}${userId}>`);
    return (
      kind === "application" &&
      c.permission_overwrites?.some((o) => o.type === 1 && o.id === userId)
    );
  });
}

function editOriginal(i: Interaction, body: object) {
  return discordFetch(`/webhooks/${i.application_id}/${i.token}/messages/@original`, {
    method: "PATCH",
    body: { allowed_mentions: { parse: [] }, ...body },
  });
}

/**
 * custom_id -> value from a modal submit. Walks the tree, so it reads both
 * Label-wrapped inputs ({type:18, component}) and classic action rows
 * ({type:1, components:[...]}).
 */
export function modalValues(components: unknown[]): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    const n = node as { custom_id?: unknown; value?: unknown; component?: unknown; components?: unknown };
    if (typeof n.custom_id === "string" && typeof n.value === "string") {
      out[n.custom_id] = n.value;
    }
    if (n.component) walk(n.component);
    if (Array.isArray(n.components)) n.components.forEach(walk);
  };
  components.forEach(walk);
  return out;
}

interface Embed {
  title?: string;
  description?: string;
  color?: number;
  author?: { name: string };
  fields?: { name: string; value: string }[];
}

/**
 * The answers as embeds: short questions (max length fits an embed field,
 * 1024) as fields of a header embed, and each long one as its own embed
 * (description holds up to 4096).
 */
function answerEmbeds(answers: Record<string, string>, applicant?: string): Embed[] {
  const answer = (id: string, max: number) => (answers[id] ?? "").trim().slice(0, max) || "—";
  const short = QUESTIONS.filter((q) => q.maxLength <= 1024);
  const long = QUESTIONS.filter((q) => q.maxLength > 1024);
  return [
    {
      title: "Prestige Application",
      color: GOLD,
      ...(applicant ? { author: { name: applicant } } : {}),
      fields: short.map((q) => ({
        name: questionText(q).slice(0, 256),
        value: answer(q.id, 1024),
      })),
    },
    ...long.map((q) => ({
      title: questionText(q).slice(0, 256),
      color: GOLD,
      description: answer(q.id, 4096),
    })),
  ];
}

const embedSize = (e: Embed) =>
  (e.title?.length ?? 0) +
  (e.description?.length ?? 0) +
  (e.author?.name.length ?? 0) +
  (e.fields ?? []).reduce((n, f) => n + f.name.length + f.value.length, 0);

/** Groups embeds into messages within Discord's 6000-char / 10-embed per-message limits. */
export function chunkEmbeds(embeds: Embed[], budget = 6000, maxPerMessage = 10): Embed[][] {
  const out: Embed[][] = [];
  let current: Embed[] = [];
  let size = 0;
  for (const e of embeds) {
    const n = embedSize(e);
    if (current.length && (size + n > budget || current.length === maxPerMessage)) {
      out.push(current);
      current = [];
      size = 0;
    }
    current.push(e);
    size += n;
  }
  if (current.length) out.push(current);
  return out;
}

function requestButtons(url: string, applicantId: string) {
  return [
    {
      type: 1,
      components: [
        { type: 2, style: 5, label: "Open rank calculator", url },
        {
          type: 2,
          style: 4,
          label: "Close",
          custom_id: `${ID.close}${applicantId}`,
        },
      ],
    },
  ];
}

// ── Panel ────────────────────────────────────────────────────────────────────

/** The public apply-channel panel (posted/edited via the applications route). */
export function panelMessage() {
  return {
    embeds: [
      {
        title: "PRESTIGE APPLICATIONS",
        color: GOLD,
        description:
          "Interested in joining? Press **Apply to Prestige** and answer a few quick " +
          "questions. We'll open a private channel for you and the applications team, " +
          "where you'll use our rank calculator to show where you'd start.\n" +
          "Requirements can be found here: <#1257031301429592107>\n\n" +
          "Already in the clan and eligible for a new rank? Press **Request rank**.",
      },
    ],
    components: [
      {
        type: 1,
        components: [
          {
            type: 2,
            style: 4,
            label: "Apply to Prestige",
            emoji: { name: "📩" },
            custom_id: ID.start,
          },
          rankButton(),
        ],
      },
    ],
  };
}

/** The ranking-system channel's panel: just "Request rank". */
export function rankPanelMessage() {
  return {
    embeds: [
      {
        title: "REQUEST A NEW RANK",
        color: GOLD,
        description:
          "Already in the clan and eligible for a new rank? Press **Request rank**. " +
          "We'll open a private channel for you and staff, where you'll use our rank " +
          "calculator to show where you stand.",
      },
    ],
    components: [{ type: 1, components: [rankButton()] }],
  };
}

export type PanelKind = "apply" | "ranking";

export async function postOrEditPanel(messageId?: string, kind: PanelKind = "apply") {
  const channel = kind === "ranking" ? RANKING_CHANNEL_ID : APPLY_CHANNEL_ID;
  const path = messageId
    ? `/channels/${channel}/messages/${messageId}`
    : `/channels/${channel}/messages`;
  return discordFetch<{ id: string; channel_id: string }>(path, {
    method: messageId ? "PATCH" : "POST",
    body: kind === "ranking" ? rankPanelMessage() : panelMessage(),
  });
}

/**
 * Overwrites the bot's guild commands (guild-scoped: instant). This PUT
 * replaces *every* guild command, so all of them go in one list: /application
 * plus the team competitions' /competition.
 */
export async function registerCommands() {
  const app = await discordFetch<{ id: string }>("/applications/@me");
  return discordFetch<{ name: string }[]>(
    `/applications/${app.id}/guilds/${GUILD_ID}/commands`,
    { method: "PUT", body: [...COMMANDS, ...(await competitionCommands())] },
  );
}

function rankButton() {
  return {
    type: 2,
    style: 3,
    label: "Request rank",
    // The server's Imp clan icon (what Tickets v2's button used).
    emoji: { id: "1395455832598253610", name: "Clan_icon__Imp" },
    custom_id: ID.rank,
  };
}
