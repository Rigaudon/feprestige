// A competition's secret code, posted once with @here in the
// board channel when the competition starts.
//
// The organisers pick it, and it lives in a worker secret named by codeVar
// (COMPETITION_CODE_<ID>, dashes → underscores, e.g.
// COMPETITION_CODE_PRESTIGE_HUNT_2026), never in config: the repo and the R2
// state are both public, and the code must stay unknown until the start. Set it
// with `npx wrangler secret put COMPETITION_CODE_PRESTIGE_HUNT_2026` (it prompts
// for the value) and check it with the secret-gated admin route (?action=code). If it's unset
// when the competition starts, every tick reports an error and nothing is
// posted until it's set (better than posting a wrong code).

import { discordFetch } from "../../client";
import { updateState } from "./state";
import type { Competition } from "./types";

/** The worker secret holding a competition's code. */
export const codeVar = (c: Competition) => `COMPETITION_CODE_${c.id.toUpperCase().replace(/-/g, "_")}`;

/** The competition's secret code, or undefined if its worker secret isn't set. */
export function secretCode(c: Competition, env: Record<string, string | undefined> = process.env) {
  return env[codeVar(c)]?.trim() || undefined;
}

/** The start announcement. @here is the only ping it allows. */
export function codeMessage(c: Competition, code: string) {
  return {
    content: `@here **${c.title} has started!**\n🔑 The secret code is **\`${code}\`**`,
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
  const code = secretCode(c);
  if (!code) throw new Error(`${codeVar(c)} is not set (wrangler secret put ${codeVar(c)})`);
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
