// Discord helpers shared by the competition buttons (interactions.ts) and slash
// commands (commands.ts).

import { discordFetch } from "../../client";
import { GUILD_ID } from "../../applications/config";
import type { Handled, Interaction } from "../../applications/interactions";
import type { Boss, Competition, RoleRef } from "./types";

export const COMPETITION_PREFIX = "comp:";

export interface Attachment {
  id: string;
  filename: string;
  content_type?: string;
  size: number;
  url: string;
}

export type CompInteraction = Interaction & {
  data?: Interaction["data"] & {
    values?: string[];
    resolved?: { attachments?: Record<string, Attachment> };
  };
};

export interface Role {
  id: string;
  name: string;
  color: number;
  managed?: boolean;
}

export const Response = {
  MESSAGE: 4,
  DEFERRED_MESSAGE: 5,
  DEFERRED_UPDATE: 6,
  UPDATE_MESSAGE: 7,
  MODAL: 9,
} as const;

export const EPHEMERAL = 1 << 6;
export const GOLD = 0xc9a34e;
const ADMINISTRATOR = BigInt(1 << 3);

export const ephemeral = (content: string, extra: object = {}): Handled => ({
  response: {
    type: Response.MESSAGE,
    data: { content, flags: EPHEMERAL, allowed_mentions: { parse: [] }, ...extra },
  },
});

/** A competition custom id: comp:<action>:<competition>[:...]. */
export const cid = (...parts: string[]) => `${COMPETITION_PREFIX}${parts.join(":")}`;

export const isAdministrator = (i: CompInteraction) =>
  (BigInt(i.member!.permissions) & ADMINISTRATOR) !== BigInt(0);

export const isRoleId = (ref: RoleRef) => /^\d{17,20}$/.test(ref);

// The guild's roles, cached per worker isolate for a minute: role lookups sit on
// the hot path of button clicks (before the 3s reply), and roles rarely change.
// Config that uses role IDs skips this fetch entirely (see roleIdOf).
const ROLES_TTL_MS = 60_000;
let rolesCache: { at: number; roles: Promise<Role[]> } | null = null;

export function guildRoles(): Promise<Role[]> {
  if (!rolesCache || Date.now() - rolesCache.at > ROLES_TTL_MS) {
    const roles = discordFetch<Role[]>(`/guilds/${GUILD_ID}/roles`);
    rolesCache = { at: Date.now(), roles };
    // Don't cache a failure.
    roles.catch(() => {
      if (rolesCache?.roles === roles) rolesCache = null;
    });
  }
  return rolesCache.roles;
}

export function resolveRole(roles: Role[], ref: RoleRef): Role | undefined {
  if (isRoleId(ref)) return roles.find((r) => r.id === ref);
  return roles.find((r) => !r.managed && r.name.toLowerCase() === ref.toLowerCase());
}

/** A role ref's id: free for ids, a (cached) role-list lookup for names. */
export async function roleIdOf(ref: RoleRef): Promise<string | undefined> {
  return isRoleId(ref) ? ref : resolveRole(await guildRoles(), ref)?.id;
}

/**
 * The competition with each team's `name` replaced by its Discord role's
 * current name, so renaming a team role in Discord renames the team everywhere
 * (board, submissions, /competition) on the next render — no code change or
 * deploy. Falls back to the config name if roles can't be read (or the role is
 * gone). Costs one cached role-list fetch, so it's only used where a name is
 * shown and a fetch is affordable (board renders, background work, commands).
 */
export async function withRoleNames(c: Competition): Promise<Competition> {
  let roles: Role[];
  try {
    roles = await guildRoles();
  } catch (err) {
    console.error("[competitions] role names unavailable, using config names", err);
    return c;
  }
  return {
    ...c,
    teams: c.teams.map((t) => ({ ...t, name: resolveRole(roles, t.role)?.name ?? t.name })),
  };
}

/** Administrator, or holds one of `refs`. No Discord call when every ref is an id. */
export async function hasAnyRole(i: CompInteraction, refs: RoleRef[]): Promise<boolean> {
  if (isAdministrator(i)) return true;
  const ids = new Set(await Promise.all(refs.map(roleIdOf)));
  return i.member!.roles.some((r) => ids.has(r));
}

export function editOriginal(i: CompInteraction, body: object) {
  return discordFetch(`/webhooks/${i.application_id}/${i.token}/messages/@original`, {
    method: "PATCH",
    body: { allowed_mentions: { parse: [] }, ...body },
  });
}

export function followUp(i: CompInteraction, content: string) {
  return discordFetch(`/webhooks/${i.application_id}/${i.token}`, {
    body: { content, flags: EPHEMERAL, allowed_mentions: { parse: [] } },
  });
}

/** Sort/label name: "The Hueycoatl" files under H. */
const sortName = (b: Boss) => b.name.replace(/^the\s+/i, "");

/**
 * The boss picker as up to 5 dropdowns (Discord's limits: 25 options per
 * dropdown, 5 rows per message): one list if everything fits, otherwise a
 * "Raids" dropdown plus the bosses A–Z split into chunks of 25, each labelled
 * with its letter range. validate.ts guarantees it fits.
 */
export function bossMenus(c: Competition): { placeholder: string; bosses: Boss[] }[] {
  const byName = (a: Boss, b: Boss) => sortName(a).localeCompare(sortName(b));
  const raids = c.bosses.filter((b) => b.kind === "raid").sort(byName);
  const bosses = c.bosses.filter((b) => b.kind !== "raid").sort(byName);
  if (c.bosses.length <= 25) return [{ placeholder: "Pick a boss", bosses: [...raids, ...bosses] }];
  const menus = raids.length ? [{ placeholder: "Raids", bosses: raids }] : [];
  for (let n = 0; n < bosses.length; n += 25) {
    const chunk = bosses.slice(n, n + 25);
    const letter = (b: Boss) => sortName(b)[0].toUpperCase();
    const range = `${letter(chunk[0])}–${letter(chunk[chunk.length - 1])}`;
    menus.push({ placeholder: `Bosses ${range}`, bosses: chunk });
  }
  return menus;
}
