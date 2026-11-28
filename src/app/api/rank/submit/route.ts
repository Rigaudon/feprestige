import { type NextRequest, NextResponse } from "next/server";

import { discordFetch } from "@/discord/client";
import { APPLICATIONS_CATEGORY_ID, SITE_URL } from "@/discord/applications/config";
import { verifyLink } from "@/discord/applications/token";
import { encodeClaims } from "@/ranking/claims";
import { rankingConfig as config, templeCategories } from "@/ranking/config";
import { score } from "@/ranking/engine";
import { lookupPlayer, normalizeRsn, TempleError } from "@/ranking/temple";

// POST /api/rank/submit  { token, rsn, claimed: string[] }
//
// Posts a rank-calculator result to the applicant's Discord channel. The token
// (minted when the application channel was created) names the channel and is
// HMAC-signed, so it can't be pointed anywhere else. The browser's score is
// NOT trusted: we re-fetch Temple and re-score here, and the post separates
// what Temple verified from what the applicant ticked themselves.

/** Keep the self-claimed list to a few lines; the breakdown link has the rest. */
const SELF_CLAIMED_MAX = 300;

export async function POST(req: NextRequest) {
  let body: { token?: unknown; rsn?: unknown; claimed?: unknown };
  try {
    body = await req.json();
  } catch {
    return fail("Bad request.", 400);
  }

  const link =
    typeof body.token === "string" ? await verifyLink(body.token) : null;
  if (!link?.ok) {
    return fail(
      link?.reason === "expired"
        ? "This application link has expired. Re-apply in Discord to get a new one."
        : "This application link isn't valid. Use the link from your application channel.",
      403,
    );
  }
  const { c: channelId, u: applicantId, r: formRsn } = link.payload;

  const rsn = normalizeRsn(typeof body.rsn === "string" ? body.rsn : "");
  if (!rsn) return fail("Enter a valid RuneScape name first.", 400);

  // Only keys the config knows about; anything else is ignored.
  const known = new Set([
    ...config.achievements.map((a) => a.key),
    ...(config.requirements ?? []).map((r) => r.key),
  ]);
  const claimed = new Set(
    Array.isArray(body.claimed)
      ? body.claimed.filter((k): k is string => typeof k === "string" && known.has(k))
      : [],
  );

  // Refuse once the application's been closed (moved out of the category).
  try {
    const channel = await discordFetch<{ parent_id?: string | null }>(
      `/channels/${channelId}`,
    );
    if (channel.parent_id !== APPLICATIONS_CATEGORY_ID) {
      return fail("This application has been closed.", 410);
    }
  } catch (err) {
    console.error("[rank submit] channel check", err);
    return fail("Couldn't find your application channel. It may have been closed.", 410);
  }

  let player;
  try {
    player = await lookupPlayer(rsn, templeCategories(config));
  } catch (err) {
    if (err instanceof TempleError && err.notFound) {
      return fail(`${rsn} isn't on TempleOSRS yet.`, 404);
    }
    console.error("[rank submit] temple", err);
    return fail("Couldn't reach TempleOSRS. Try again in a minute.", 502);
  }

  const result = score(config, player, claimed);
  const abbr = config.points_abbr ?? "points";
  const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });

  // Tiers in an exclusive group ("Elite") need their category to make sense.
  const categoryName = new Map(config.categories.map((c) => [c.key, c.name]));
  const verifiedCount = result.achievements.filter(
    (a) => a.counted && a.detected === true,
  ).length;
  // Highest points first, so the items that matter most for the rank lead;
  // requirements (no points) go last.
  const selfClaimed = [
    ...result.achievements
      .filter((a) => a.counted && a.detected !== true)
      .sort((a, b) => b.def.points - a.def.points)
      .map((a) => ({
        key: a.def.key,
        name: a.def.exclusive_group
          ? `${categoryName.get(a.def.category) ?? ""}: ${a.def.name}`
          : a.def.name,
      })),
    ...result.requirements
      .filter((r) => r.met && r.detected !== true)
      .map((r) => ({ key: r.def.key, name: r.def.name })),
  ];
  const missingReqs = result.requirements.filter((r) => !r.met).map((r) => r.def.name);

  // The full itemised breakdown (with icons) lives on the site: this link
  // re-opens the calculator with the same self-claimed ticks. Temple-verified
  // items don't need to be in it — the page re-detects them on load.
  const breakdownUrl =
    `${SITE_URL}/rank-calculator?rsn=${encodeURIComponent(player.rsn)}` +
    (selfClaimed.length
      ? `&c=${encodeClaims(selfClaimed.map((c) => c.key))}`
      : "");

  const lines = [
    `**${fmt(result.total)} ${abbr}** · ` +
      (result.next
        ? result.pointsToNext > 0
          ? `${fmt(result.pointsToNext)} to ${result.next.name}`
          : `enough for ${result.next.name}` +
            (result.missingRequirement
              ? ` (needs ${result.missingRequirement.map((a) => a.name).join(" or ")})`
              : "")
        : "top rank"),
    result.requirements.length === 0
      ? null
      : result.requirementsMet
        ? "✅ Meets the minimum requirements"
        : `⚠️ Minimum requirements ${result.requirements.length - missingReqs.length}/${result.requirements.length} — missing ${clip(missingReqs.join(", "), 300)}`,
  ];
  const sameRsn = (a: string, b: string) =>
    a.toLowerCase().replace(/[\s_-]+/g, " ") === b.toLowerCase().replace(/[\s_-]+/g, " ");
  if (formRsn && !sameRsn(formRsn, player.rsn)) {
    lines.push(`⚠️ RSN differs from the application form (**${formRsn}**)`);
  }

  const rankIcon =
    result.rank.icon_url ??
    (result.rank.icon_item_id
      ? `https://static.runelite.net/cache/item/icon/${result.rank.icon_item_id}.png`
      : undefined);
  const date = (iso: string | null) => (iso ? iso.slice(0, 10) : "unknown");
  const embed = {
    title: `${player.rsn} — ${result.rank.name}`,
    url: breakdownUrl,
    color: 0xc9a34e,
    ...(rankIcon ? { thumbnail: { url: rankIcon } } : {}),
    description: lines.filter(Boolean).join("\n"),
    fields: [
      ...result.sources.map((s) => ({
        name: s.def.name,
        value: `${fmt(s.points)} ${abbr}${s.value !== null ? ` (${fmt(s.value)})` : ""}`,
        inline: true,
      })),
      { name: "Achievements", value: `${fmt(result.achievementPoints)} ${abbr}`, inline: true },
      ...(selfClaimed.length
        ? [
            {
              name: `Self-claimed — needs proof (${selfClaimed.length})`,
              value: joinClipped(selfClaimed.map((c) => c.name), SELF_CLAIMED_MAX),
            },
          ]
        : []),
    ],
    footer: {
      text: `${verifiedCount} verified by TempleOSRS · stats ${date(player.statsAsOf)} · clog ${
        player.clog ? date(player.clog.asOf) : "unavailable"
      }`,
    },
    timestamp: new Date().toISOString(),
  };

  try {
    await discordFetch(`/channels/${channelId}/messages`, {
      body: {
        content: `<@${applicantId}> submitted their rank calculator result.`,
        allowed_mentions: { parse: [] },
        embeds: [embed],
        // Link buttons cap urls at 512 chars (the compact ?c= encoding keeps us
        // well under); the title links there regardless.
        ...(breakdownUrl.length <= 512
          ? {
              components: [
                {
                  type: 1,
                  components: [
                    { type: 2, style: 5, label: "Review rank calculator input", url: breakdownUrl },
                  ],
                },
              ],
            }
          : {}),
      },
    });
  } catch (err) {
    console.error("[rank submit] post", err);
    return fail("Couldn't post to your application channel. Try again in a minute.", 502);
  }

  return NextResponse.json({ ok: true, rank: result.rank.name, total: result.total });
}

function fail(message: string, status: number) {
  return NextResponse.json({ message }, { status });
}

/** "a · b · c … +N more", keeping whole names and staying within `max` chars. */
function joinClipped(names: string[], max: number): string {
  let out = "";
  for (let i = 0; i < names.length; i++) {
    const next = out ? `${out} · ${names[i]}` : names[i];
    const rest = names.length - i - 1;
    const suffix = rest > 0 ? ` … +${rest} more` : "";
    if (next.length + suffix.length > max) {
      return `${out || clip(names[i], max - 12)} … +${names.length - i - (out ? 0 : 1)} more`;
    }
    out = next;
  }
  return out;
}

/** Truncates to `max` chars with an ellipsis. */
function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}
