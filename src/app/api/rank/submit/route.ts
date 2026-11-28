import { type NextRequest, NextResponse } from "next/server";

import { discordFetch } from "@/discord/client";
import { APPLICATIONS_CATEGORY_ID, SITE_URL } from "@/discord/applications/config";
import { verifyLink } from "@/discord/applications/token";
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

const MAX_FIELD = 1024;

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
  const label = (a: (typeof result.achievements)[number]) =>
    `${a.def.exclusive_group ? `${categoryName.get(a.def.category) ?? ""}: ` : ""}${a.def.name} (+${fmt(a.def.points)})`;
  const verified = result.achievements
    .filter((a) => a.counted && a.detected === true)
    .map(label);
  const selfClaimed = [
    ...result.requirements
      .filter((r) => r.met && r.detected !== true)
      .map((r) => `${r.def.name} (requirement)`),
    ...result.achievements
      .filter((a) => a.counted && a.detected !== true)
      .map(label),
  ];
  const missingReqs = result.requirements.filter((r) => !r.met).map((r) => r.def.name);

  const lines = [
    `**Starting rank: ${result.rank.name}** — ${fmt(result.total)} ${abbr}`,
    result.next
      ? result.pointsToNext > 0
        ? `${fmt(result.pointsToNext)} ${abbr} to ${result.next.name}`
        : `Enough ${abbr} for ${result.next.name}` +
          (result.missingRequirement
            ? ` (needs ${result.missingRequirement.map((a) => a.name).join(" or ")})`
            : "")
      : "Top rank",
    result.requirements.length === 0
      ? null
      : result.requirementsMet
        ? "✅ Meets all minimum requirements"
        : `⚠️ Minimum requirements: ${result.requirements.length - missingReqs.length}/${result.requirements.length} — missing ${missingReqs.join(", ")}`,
  ];
  const sameRsn = (a: string, b: string) =>
    a.toLowerCase().replace(/[\s_-]+/g, " ") === b.toLowerCase().replace(/[\s_-]+/g, " ");
  if (formRsn && !sameRsn(formRsn, player.rsn)) {
    lines.push(`⚠️ RSN differs from the application form (**${formRsn}**)`);
  }

  const date = (iso: string | null) => (iso ? iso.slice(0, 10) : "unknown");
  const embed = {
    title: `Rank calculator — ${player.rsn}`,
    url: `${SITE_URL}/rank-calculator?rsn=${encodeURIComponent(player.rsn)}`,
    color: 0xc9a34e,
    description: lines.filter(Boolean).join("\n"),
    fields: [
      {
        name: "Points",
        value: list([
          ...result.sources.map(
            (s) =>
              `${s.def.name}${s.value !== null ? ` (${fmt(s.value)})` : ""}: ${fmt(s.points)}`,
          ),
          `Achievements: ${fmt(result.achievementPoints)}`,
        ]),
      },
      { name: `Verified by TempleOSRS (${verified.length})`, value: list(verified) },
      {
        name: `Self-claimed — needs proof (${selfClaimed.length})`,
        value: list(selfClaimed),
      },
    ],
    footer: {
      text: `Temple stats as of ${date(player.statsAsOf)} · collection log ${
        player.clog ? `as of ${date(player.clog.asOf)}` : "unavailable"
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

/** One item per line, truncated to fit an embed field. */
function list(items: string[]): string {
  if (items.length === 0) return "—";
  let out = "";
  for (let i = 0; i < items.length; i++) {
    const line = `• ${items[i]}\n`;
    const more = `…and ${items.length - i} more`;
    if (out.length + line.length + more.length > MAX_FIELD) return out + more;
    out += line;
  }
  return out.trimEnd();
}
