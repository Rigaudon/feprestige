// Discord helpers shared by the competition buttons (interactions.ts) and slash
// commands (commands.ts).

import { discordFetch } from "../../client";
import { GUILD_ID } from "../../applications/config";
import type { Handled, Interaction } from "../../applications/interactions";
import type { RoleRef } from "./types";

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

export const guildRoles = () => discordFetch<Role[]>(`/guilds/${GUILD_ID}/roles`);

export function resolveRole(roles: Role[], ref: RoleRef): Role | undefined {
  if (/^\d{17,20}$/.test(ref)) return roles.find((r) => r.id === ref);
  return roles.find((r) => !r.managed && r.name.toLowerCase() === ref.toLowerCase());
}

/** Administrator, or holds one of `refs`. */
export async function hasAnyRole(i: CompInteraction, refs: RoleRef[]): Promise<boolean> {
  if (isAdministrator(i)) return true;
  const roles = await guildRoles();
  const ids = new Set(refs.map((r) => resolveRole(roles, r)?.id).filter(Boolean));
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
