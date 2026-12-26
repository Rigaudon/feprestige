// A competition's secret code: one word + two digits (e.g. "Walrus47") that
// players type in their in-game chat so it shows in their drop screenshots,
// proving each drop came after the start. The bot posts it once, with @here, in
// the board channel when the competition starts.
//
// Never written down anywhere public. The repo and R2 state are both public, so
// the code is derived when needed: HMAC(DISCORD_SYNC_SECRET, "code:v1:<id>")
// picks the word and the number, the same way the bounty schedule is seeded.
// Before the start only the secret-gated admin route
// (?action=code) can show it. To use a code you've picked instead, set the worker
// secret named by codeOverrideVar (COMPETITION_CODE_<ID>, e.g.
// COMPETITION_CODE_PRESTIGE_HUNT_2026) before the start.

import { discordFetch } from "../../client";
import { updateState } from "./state";
import type { Competition } from "./types";

// Easy to read, spell and type in the chatbox. Changing this list changes every
// competition's code, so leave it alone once a code has been posted.
const WORDS = [
  "Acorn", "Anchor", "Avocado", "Badger", "Banjo", "Biscuit", "Blizzard", "Bonfire",
  "Cactus", "Candle", "Caramel", "Cobweb", "Comet", "Cricket", "Crumpet", "Dolphin",
  "Donut", "Falcon", "Ferret", "Fiddle", "Gecko", "Glacier", "Gumdrop", "Hamster",
  "Hedgehog", "Iceberg", "Igloo", "Jellybean", "Kazoo", "Koala", "Lantern", "Lemur",
  "Llama", "Mango", "Marble", "Meadow", "Meteor", "Muffin", "Narwhal", "Noodle",
  "Otter", "Pancake", "Parsnip", "Pebble", "Pelican", "Penguin", "Pickle", "Pinecone",
  "Popcorn", "Pretzel", "Pudding", "Puffin", "Quokka", "Raccoon", "Snowman", "Sprout",
  "Teapot", "Thimble", "Toucan", "Tulip", "Turnip", "Waffle", "Walrus", "Yeti",
];

/** The worker secret that overrides a competition's generated code. */
export const codeOverrideVar = (c: Competition) =>
  `COMPETITION_CODE_${c.id.toUpperCase().replace(/-/g, "_")}`;

/** The competition's secret code (the override secret if set, else derived). */
export async function secretCode(c: Competition, env: Record<string, string | undefined> = process.env) {
  const override = env[codeOverrideVar(c)]?.trim();
  if (override) return override;
  const secret = env.DISCORD_SYNC_SECRET;
  if (!secret) throw new Error("DISCORD_SYNC_SECRET is not set (needed for the secret code)");
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  const w = new Uint32Array(await crypto.subtle.sign("HMAC", key, enc.encode(`code:v1:${c.id}`)));
  return `${WORDS[w[0] % WORDS.length]}${10 + (w[1] % 90)}`;
}

/** The start announcement. @here is the only ping it allows. */
export function codeMessage(c: Competition, code: string) {
  return {
    content: [
      `@here **${c.title} has started!**`,
      `🔑 The secret code is **\`${code}\`**`,
      "-# Type it in your in-game chat so it shows in every drop screenshot you submit.",
    ].join("\n"),
    allowed_mentions: { parse: ["everyone"] },
  };
}

/**
 * Posts the secret code (with @here) to the board channel, exactly once per
 * competition, on the first scheduled tick at or after its start, if it's
 * launched and has `secretCode` on. Called every tick, so a missed start minute
 * or a late launch still gets it posted. The post is claimed in state first,
 * because the pre-armed tick and the start minute's own tick can overlap. If the
 * post fails, the claim is released so the next tick retries.
 */
export async function announceCode(c: Competition, at: number): Promise<"posted" | "skipped"> {
  if (!c.secretCode || at < Date.parse(c.start) || at >= Date.parse(c.end)) return "skipped";
  const code = await secretCode(c);
  const claimed = await updateState(c.id, (s) => {
    if (!s.board || s.codeAnnouncedAt) return { save: false, result: false };
    s.codeAnnouncedAt = Date.now();
    return { save: true, result: true };
  });
  if (!claimed) return "skipped";
  try {
    await discordFetch(`/channels/${c.channels.board}/messages`, { body: codeMessage(c, code) });
  } catch (err) {
    await updateState(c.id, (s) => {
      delete s.codeAnnouncedAt;
      return { save: true, result: null };
    }).catch(() => {});
    throw err;
  }
  return "posted";
}
