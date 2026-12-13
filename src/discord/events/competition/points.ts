// "See point values": an ephemeral (only-you) view of the whole drop list.
// All ~200 drops don't fit one message (Discord caps a message's embeds at 6000
// chars), so it shows one section at a time — the same Raids / Bosses A–K /
// Bosses L–Z groups as the submit picker — with buttons to switch in place.
// Current bounty entries are marked 🎯 with their boosted value. No I/O beyond
// the (computed) bounty schedule, so it answers instantly.

import type { Handled } from "../../applications/interactions";
import { type BountySlot, bountyAt, scheduleFor } from "./bounty";
import { EPHEMERAL, GOLD, Response, bossMenus, cid } from "./common";
import { bountyMultiplier, groupBonus, groupBonusLabel, isBountyTarget } from "./score";
import type { Boss, Competition } from "./types";

const EMBED_BUDGET = 5800; // under Discord's 6000-char per-message embed limit

function sectionEmbed(c: Competition, section: { placeholder: string; bosses: Boss[] }, bounty?: BountySlot) {
  const mult = bountyMultiplier(c);
  const field = (b: Boss, compact: boolean) => {
    const target = isBountyTarget(c, bounty, b.key);
    const pts = (p: number) => (target ? `**${p}** (🎯 ${Math.round(p * mult)})` : `**${p}**`);
    const items = b.items.map((i) => `${i.name} ${pts(i.points)}`);
    return {
      name: `${target ? "🎯 " : ""}${b.name}`.slice(0, 256),
      value: (compact ? items.join(" · ") : items.join("\n")).slice(0, 1024),
      inline: !compact && b.items.length <= 4,
    };
  };
  const build = (compact: boolean) => ({
    title: `📋 Point values — ${section.placeholder === "Pick a boss" ? "all" : section.placeholder}`,
    color: GOLD,
    description:
      [
        bounty
          ? `🎯 = in the current bounty: drops from it score ×${mult} (shown in brackets) until the next rotation.`
          : "",
        groupBonus(c) > 0
          ? `👥 Group bonus: ${groupBonusLabel(c)} of the base points if at least one other clan member was in your group (adds to the bounty).`
          : "",
      ]
        .filter(Boolean)
        .join("\n") || undefined,
    fields: section.bosses.slice(0, 25).map((b) => field(b, compact)),
    footer: { text: c.title },
  });
  const size = (e: ReturnType<typeof build>) =>
    e.title.length +
    (e.description?.length ?? 0) +
    e.footer.text.length +
    e.fields.reduce((n, f) => n + f.name.length + f.value.length, 0);
  // One item per line reads best; fall back to "a · b · c" if a section is big.
  const roomy = build(false);
  return size(roomy) <= EMBED_BUDGET ? roomy : build(true);
}

/** The view for section `n` (clamped), with a button per section. */
function pointsMessage(c: Competition, n: number, bounty?: BountySlot) {
  const sections = bossMenus(c);
  const k = Math.min(Math.max(0, n), sections.length - 1);
  return {
    embeds: [sectionEmbed(c, sections[k], bounty)],
    components:
      sections.length > 1
        ? [
            {
              type: 1,
              components: sections.map((s, i) => ({
                type: 2,
                style: i === k ? 1 : 2,
                label: s.placeholder,
                custom_id: cid("pointsec", c.id, String(i)),
                disabled: i === k,
              })),
            },
          ]
        : [],
    allowed_mentions: { parse: [] },
  };
}

async function currentBounty(c: Competition) {
  try {
    return bountyAt(c, await scheduleFor(c), Date.now());
  } catch {
    return undefined; // the 🎯 is a hint; never block the list on it
  }
}

/** Board button: open the view (only the clicker sees it). */
export async function showPoints(c: Competition): Promise<Handled> {
  return {
    response: {
      type: Response.MESSAGE,
      data: { ...pointsMessage(c, 0, await currentBounty(c)), flags: EPHEMERAL },
    },
  };
}

/** Section button inside the view: replace it in place. */
export async function showPointsSection(c: Competition, n: number): Promise<Handled> {
  return {
    response: { type: Response.UPDATE_MESSAGE, data: pointsMessage(c, n, await currentBounty(c)) },
  };
}
