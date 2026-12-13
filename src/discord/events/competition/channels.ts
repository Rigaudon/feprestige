// Locks a competition's channels so only the bot and server admins can post:
// the board and submissions channels are bot-written (players interact through
// buttons and dropdowns, which need no posting permission). Run at launch;
// idempotent.
//
// How: deny the posting permissions to @everyone, and strip them from every
// role/member overwrite that grants them (a role-level allow would otherwise
// beat the @everyone deny); then explicitly allow the bot. Administrators
// bypass channel overwrites entirely, so they can always post. Who can VIEW the
// channel is left untouched. Writing overwrites unsyncs the channel from its
// category's permissions.

import { discordFetch } from "../../client";
import { GUILD_ID } from "../../applications/config";
import { updateState } from "./state";
import type { Competition } from "./types";

const bit = (n: number) => BigInt(1) << BigInt(n);

/** Everything that lets someone post into the channel or its threads. */
const POSTING =
  bit(11) | // Send Messages
  bit(35) | // Create Public Threads
  bit(36) | // Create Private Threads
  bit(38); // Send Messages in Threads

/** What the bot needs to post submissions (with screenshots) and edit the board. */
const BOT_ALLOW =
  POSTING |
  bit(10) | // View Channel
  bit(14) | // Embed Links
  bit(15) | // Attach Files
  bit(16); // Read Message History

interface Overwrite {
  id: string;
  type: 0 | 1; // role | member
  allow: string;
  deny: string;
}

/** The new overwrite list, or null if the channel is already locked. Pure. */
export function lockedOverwrites(current: Overwrite[], botId: string): Overwrite[] | null {
  const out: Overwrite[] = [];
  let changed = false;
  let sawEveryone = false;
  let sawBot = false;
  for (const o of current) {
    let allow = BigInt(o.allow);
    let deny = BigInt(o.deny);
    if (o.type === 1 && o.id === botId) {
      sawBot = true;
      allow |= BOT_ALLOW;
      deny &= ~BOT_ALLOW;
    } else {
      // Nobody else may post — not via @everyone, a role, or a member override.
      allow &= ~POSTING;
      if (o.id === GUILD_ID) {
        sawEveryone = true;
        deny |= POSTING;
      }
    }
    if (allow !== BigInt(o.allow) || deny !== BigInt(o.deny)) changed = true;
    out.push({ ...o, allow: allow.toString(), deny: deny.toString() });
  }
  if (!sawEveryone) {
    out.push({ id: GUILD_ID, type: 0, allow: "0", deny: POSTING.toString() });
    changed = true;
  }
  if (!sawBot) {
    out.push({ id: botId, type: 1, allow: BOT_ALLOW.toString(), deny: "0" });
    changed = true;
  }
  return changed ? out : null;
}

/** Identifies the channel set a lock was applied to (stored as state.lockedChannels). */
export const lockKey = (c: Competition) =>
  [...new Set([c.channels.board, c.channels.submissions])].sort().join(",");

/** Locks the board + submissions channels; reports which ones changed. */
export async function lockChannels(c: Competition) {
  const bot = await discordFetch<{ id: string }>("/users/@me");
  const ids = [...new Set([c.channels.board, c.channels.submissions])];
  const result: { channelId: string; changed: boolean }[] = [];
  for (const id of ids) {
    const channel = await discordFetch<{ permission_overwrites?: Overwrite[] }>(`/channels/${id}`);
    const next = lockedOverwrites(channel.permission_overwrites ?? [], bot.id);
    if (next) {
      await discordFetch(`/channels/${id}`, { method: "PATCH", body: { permission_overwrites: next } });
    }
    result.push({ channelId: id, changed: Boolean(next) });
  }
  const key = lockKey(c);
  await updateState(c.id, (s) => {
    if (s.lockedChannels === key) return { save: false, result: null };
    s.lockedChannels = key;
    return { save: true, result: null };
  });
  return result;
}
